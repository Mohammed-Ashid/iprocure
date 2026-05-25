"""Optional JavaScript rendering via Playwright (headless Chromium).

Many e-commerce / marketplace sites load product listings and prices with
JavaScript, which a static HTTP fetch never sees. When a statically-fetched page
yields too little text, we re-fetch it through a headless browser so the rendered
DOM (prices, dynamic content) is captured.

Degrades gracefully: if Playwright/Chromium isn't available, rendering is a no-op
and the static HTML is used instead. One browser is reused for a whole crawl.
"""

from contextlib import contextmanager

from app.config import settings
from app.logging_config import get_logger

logger = get_logger(__name__)

try:
    from playwright.sync_api import sync_playwright

    _AVAILABLE = True
except Exception:  # noqa: BLE001 - library/browser may be absent in some envs
    _AVAILABLE = False

# A realistic desktop UA reduces the chance of being served a bot/error page.
_BROWSER_UA = (
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
)


class Renderer:
    """Lazily-launched, reusable headless browser."""

    def __init__(self) -> None:
        self._pw = None
        self._browser = None
        self._ctx = None

    @property
    def available(self) -> bool:
        return _AVAILABLE and settings.scrape_render

    def _ensure(self) -> None:
        if self._ctx is not None:
            return
        self._pw = sync_playwright().start()
        self._browser = self._pw.chromium.launch(
            args=["--no-sandbox", "--disable-dev-shm-usage"]
        )
        self._ctx = self._browser.new_context(
            user_agent=_BROWSER_UA, viewport={"width": 1280, "height": 2000}
        )

    def render(self, url: str) -> str | None:
        """Return the fully-rendered HTML for `url`, or None on failure."""
        if not self.available:
            return None
        try:
            self._ensure()
            page = self._ctx.new_page()
            try:
                page.goto(
                    url, wait_until="domcontentloaded", timeout=settings.scrape_timeout * 1000
                )
                page.wait_for_timeout(settings.render_wait_ms)  # let JS paint
                return page.content()
            finally:
                page.close()
        except Exception as exc:  # noqa: BLE001
            logger.warning("Render failed for %s: %s", url, exc)
            return None

    def close(self) -> None:
        for obj in (self._ctx, self._browser):
            try:
                if obj is not None:
                    obj.close()
            except Exception:  # noqa: BLE001
                pass
        try:
            if self._pw is not None:
                self._pw.stop()
        except Exception:  # noqa: BLE001
            pass


@contextmanager
def renderer():
    """Context manager yielding a Renderer and guaranteeing cleanup."""
    r = Renderer()
    try:
        yield r
    finally:
        r.close()
