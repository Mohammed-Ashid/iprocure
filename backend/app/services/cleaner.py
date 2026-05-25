"""Turn raw HTML into clean, readable plain text.

We strip non-content elements (scripts, styles, nav/header/footer/aside) so the
embeddings capture meaningful prose rather than boilerplate, then normalise
whitespace. Page title is prepended as light context for retrieval.
"""

import re

from bs4 import BeautifulSoup

_NOISE_TAGS = ["script", "style", "noscript", "nav", "header", "footer", "aside", "form"]
_WHITESPACE = re.compile(r"[ \t ]+")
_BLANK_LINES = re.compile(r"\n\s*\n\s*\n+")


def clean_html(html: str) -> str:
    """Extract human-readable text from an HTML document."""
    soup = BeautifulSoup(html, "lxml")

    for tag in soup(_NOISE_TAGS):
        tag.decompose()

    title = soup.title.get_text(strip=True) if soup.title else ""

    # Use block-level newlines so paragraph structure survives for the chunker.
    body = soup.body or soup
    text = body.get_text(separator="\n")

    lines = [_WHITESPACE.sub(" ", line).strip() for line in text.splitlines()]
    text = "\n".join(line for line in lines if line)
    text = _BLANK_LINES.sub("\n\n", text).strip()

    if title and title.lower() not in text[:200].lower():
        text = f"{title}\n\n{text}"
    return text
