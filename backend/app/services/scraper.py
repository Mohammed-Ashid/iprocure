"""Website scraper: fetch the root page and crawl same-domain sub-pages.

Breadth-first crawl bounded by `max_pages` and `max_depth` (abuse protection).
Only same-registrable-domain HTTP(S) links are followed; binary/asset URLs are
skipped. Pages are fetched concurrently with a thread pool for speed.
"""

from concurrent.futures import ThreadPoolExecutor, as_completed
from dataclasses import dataclass
from urllib.parse import urldefrag, urljoin, urlparse

import httpx
from bs4 import BeautifulSoup

from app.config import settings
from app.logging_config import get_logger
from app.services.cleaner import clean_html
from app.services.renderer import renderer

logger = get_logger(__name__)

_HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (compatible; iProcureBot/1.0; +https://iprocure.local/bot)"
    )
}
_SKIP_EXT = (
    ".pdf", ".jpg", ".jpeg", ".png", ".gif", ".svg", ".webp", ".ico",
    ".zip", ".gz", ".mp4", ".mp3", ".css", ".js", ".woff", ".woff2", ".ttf",
)


@dataclass
class ScrapedPage:
    url: str
    html: str


def _domain(url: str) -> str:
    return urlparse(url).netloc.lower().removeprefix("www.")


def _normalize(url: str) -> str:
    return urldefrag(url)[0].rstrip("/")


def _extract_links(html: str, base_url: str, root_domain: str) -> set[str]:
    soup = BeautifulSoup(html, "lxml")
    links: set[str] = set()
    for a in soup.find_all("a", href=True):
        href = a["href"].strip()
        if not href or href.startswith(("mailto:", "tel:", "javascript:", "#")):
            continue
        absolute = _normalize(urljoin(base_url, href))
        parsed = urlparse(absolute)
        if parsed.scheme not in ("http", "https"):
            continue
        if _domain(absolute) != root_domain:
            continue
        if absolute.lower().endswith(_SKIP_EXT):
            continue
        links.add(absolute)
    return links


def _fetch(client: httpx.Client, url: str) -> ScrapedPage | None:
    try:
        resp = client.get(url, follow_redirects=True)
        resp.raise_for_status()
        ctype = resp.headers.get("content-type", "")
        if "html" not in ctype:
            return None
        return ScrapedPage(url=str(resp.url), html=resp.text)
    except Exception as exc:  # noqa: BLE001 - tolerate per-page failures
        logger.warning("Failed to fetch %s: %s", url, exc)
        return None


def scrape_site(
    root_url: str,
    max_pages: int | None = None,
    max_depth: int | None = None,
) -> list[ScrapedPage]:
    """Crawl `root_url` and same-domain sub-pages, returning fetched HTML pages."""
    max_pages = max_pages or settings.max_pages
    max_depth = max_depth if max_depth is not None else settings.max_depth
    root_url = _normalize(root_url)
    root_domain = _domain(root_url)

    visited: set[str] = set()
    pages: list[ScrapedPage] = []
    frontier: list[str] = [root_url]

    with httpx.Client(
        headers=_HEADERS, timeout=settings.scrape_timeout, http2=False
    ) as client, renderer() as render:
        rendered_count = 0
        for depth in range(max_depth + 1):
            if not frontier or len(pages) >= max_pages:
                break
            batch = [u for u in frontier if u not in visited][: max_pages - len(pages)]
            visited.update(batch)
            frontier = []

            # 1) Fetch the batch statically and concurrently.
            with ThreadPoolExecutor(max_workers=min(8, len(batch) or 1)) as pool:
                futures = {pool.submit(_fetch, client, u): u for u in batch}
                fetched = [
                    (futures[f], f.result()) for f in as_completed(futures)
                ]

            # 2) Re-render pages that returned too little static text (likely JS).
            for url, page in fetched:
                if page is None:
                    if render.available:
                        # Static fetch failed/blocked — try a headless browser.
                        html = render.render(url)
                        if html:
                            page = ScrapedPage(url=url, html=html)
                            rendered_count += 1
                    if page is None:
                        continue
                elif render.available and len(clean_html(page.html)) < settings.render_min_chars:
                    html = render.render(page.url)
                    if html:
                        page.html = html
                        rendered_count += 1

                pages.append(page)
                if depth < max_depth:
                    for link in _extract_links(page.html, page.url, root_domain):
                        if link not in visited:
                            frontier.append(link)

    logger.info(
        "Scraped %d page(s) from %s (%d rendered)", len(pages), root_url, rendered_count
    )
    return pages
