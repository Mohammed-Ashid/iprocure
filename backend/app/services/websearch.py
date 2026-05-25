"""Website discovery for the Ingest page.

Given a free-text query (e.g. "project management tools", "Anthropic"), an LLM
proposes relevant real websites; we then verify each candidate actually responds
over HTTP (which also filters out any hallucinated/dead domains) before showing
them to the user. No third-party search API key required.
"""

import json
from concurrent.futures import ThreadPoolExecutor
from urllib.parse import urlparse

import httpx
from tenacity import retry, stop_after_attempt, wait_exponential

from app.config import settings
from app.logging_config import get_logger
from app.services.openai_client import get_openai

logger = get_logger(__name__)

_HEADERS = {
    "User-Agent": "Mozilla/5.0 (compatible; iProcureBot/1.0; +https://iprocure.local/bot)"
}

_PROMPT = (
    "You help a procurement analyst discover company/organization websites to "
    "research. For the user's query, list the most relevant, REAL, currently "
    "operating websites. Prefer official homepages. Only include sites you are "
    "confident exist. Return strict JSON:\n"
    '{"results":[{"name":"Display name","url":"https://example.com",'
    '"description":"one short sentence"}]}'
)


def _domain(url: str) -> str:
    return urlparse(url).netloc.lower().removeprefix("www.")


@retry(stop=stop_after_attempt(3), wait=wait_exponential(min=1, max=8), reraise=True)
def _suggest(query: str, limit: int) -> list[dict]:
    resp = get_openai().chat.completions.create(
        model=settings.openai_chat_model,
        temperature=0.3,
        response_format={"type": "json_object"},
        messages=[
            {"role": "system", "content": _PROMPT},
            {"role": "user", "content": f"Query: {query}\nReturn up to {limit} results."},
        ],
    )
    data = json.loads(resp.choices[0].message.content or "{}")
    return data.get("results", []) if isinstance(data, dict) else []


def _normalize(raw: list[dict], limit: int) -> list[dict]:
    out: list[dict] = []
    seen: set[str] = set()
    for r in raw:
        url = (r.get("url") or "").strip()
        if not url:
            continue
        if not url.startswith(("http://", "https://")):
            url = f"https://{url}"
        domain = _domain(url)
        if not domain or domain in seen:
            continue
        seen.add(domain)
        out.append(
            {
                "name": (r.get("name") or domain).strip(),
                "url": url,
                "domain": domain,
                "description": (r.get("description") or "").strip(),
            }
        )
        if len(out) >= limit * 2:  # over-fetch; reachability check will trim
            break
    return out


def _reachable(client: httpx.Client, url: str) -> bool:
    """True if the host responds at all (any HTTP status), False on DNS/conn errors."""
    try:
        client.get(url)
        return True
    except Exception:  # noqa: BLE001
        return False


def discover_websites(query: str, limit: int = 8) -> list[dict]:
    candidates = _normalize(_suggest(query, limit), limit)
    if not candidates:
        return []

    with httpx.Client(
        headers=_HEADERS, timeout=6.0, follow_redirects=True, http2=False
    ) as client:
        with ThreadPoolExecutor(max_workers=8) as pool:
            ok = list(pool.map(lambda c: _reachable(client, c["url"]), candidates))

    reachable = [c for c, good in zip(candidates, ok) if good][:limit]
    logger.info("Website discovery '%s': %d reachable of %d", query, len(reachable), len(candidates))
    return reachable
