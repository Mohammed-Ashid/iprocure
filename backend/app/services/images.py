"""Extract images from scraped pages and look them up for chat answers."""

from urllib.parse import urljoin, urlparse

from bs4 import BeautifulSoup
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Image

# Skip non-photo assets and obvious chrome (icons, logos, sprites, tracking).
_SKIP_EXT = (".svg", ".gif", ".ico")
_SKIP_HINT = ("sprite", "icon", "logo", "favicon", "pixel", "spinner", "loader", "blank")


def _ok(url: str) -> bool:
    low = url.lower()
    if low.startswith("data:") or not low.startswith("http"):
        return False
    if low.endswith(_SKIP_EXT):
        return False
    return not any(h in low for h in _SKIP_HINT)


def extract_images(html: str, base_url: str, cap: int = 12) -> list[dict]:
    """Pull candidate content images (og:image first, then <img>) from a page."""
    soup = BeautifulSoup(html, "lxml")
    out: list[dict] = []
    seen: set[str] = set()

    og = soup.find("meta", attrs={"property": "og:image"})
    if og and og.get("content"):
        url = urljoin(base_url, og["content"].strip())
        if _ok(url):
            seen.add(url)
            out.append({"image_url": url, "alt": ""})

    for img in soup.find_all("img"):
        src = (img.get("src") or img.get("data-src") or img.get("data-original") or "").strip()
        if not src:
            continue
        url = urljoin(base_url, src)
        if not _ok(url) or url in seen:
            continue
        seen.add(url)
        out.append({"image_url": url, "alt": (img.get("alt") or "").strip()[:200]})
        if len(out) >= cap:
            break
    return out


def get_images_for_sources(
    db: Session, source_urls: list[str], limit: int = 6
) -> list[dict]:
    """Images from the pages that were cited in an answer."""
    if not source_urls:
        return []
    rows = db.execute(
        select(Image).where(Image.page_url.in_(set(source_urls))).limit(limit)
    ).scalars()
    return [{"image_url": r.image_url, "alt": r.alt, "source_url": r.page_url} for r in rows]


def domain_of(url: str) -> str:
    return urlparse(url).netloc.lower().removeprefix("www.")
