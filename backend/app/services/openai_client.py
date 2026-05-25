"""Shared OpenAI client singletons (sync for REST, async for WS streaming)."""

from functools import lru_cache

from openai import AsyncOpenAI, OpenAI

from app.config import settings


@lru_cache
def get_openai() -> OpenAI:
    return OpenAI(api_key=settings.openai_api_key)


@lru_cache
def get_async_openai() -> AsyncOpenAI:
    """Async client used by the WebSocket endpoint to stream tokens."""
    return AsyncOpenAI(api_key=settings.openai_api_key)
