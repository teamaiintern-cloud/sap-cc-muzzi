"""Provider selection. This is the only place that knows provider names."""

from __future__ import annotations

from ..config import Settings
from .base import AIProvider, UnavailableProvider
from .providers.gemini import GeminiProvider
from .providers.local import LocalProvider
from .providers.mock import MockProvider
from .providers.openai import OpenAIProvider

_cache: dict[tuple[str, str, bool, bool], AIProvider] = {}


def get_provider(settings: Settings | None = None) -> AIProvider:
    from ..config import get_settings

    settings = settings or get_settings()
    requested = (settings.ai_provider or "gemini").strip().lower()
    cache_key = (
        requested,
        settings.ai_model,
        bool(settings.gemini_api_key or settings.openai_api_key),
        bool(settings.assistant_allow_local_fallback),
    )
    cached = _cache.get(cache_key)
    if cached is not None:
        return cached

    provider: AIProvider
    if requested == "local":
        provider = LocalProvider()
    elif requested == "mock":
        provider = MockProvider()
    elif requested == "openai":
        if settings.openai_api_key:
            try:
                provider = OpenAIProvider(settings)
            except Exception as exc:  # noqa: BLE001 - missing SDK is a config issue
                provider = _fallback_or_unavailable(settings, "openai", settings.ai_model, str(exc))
        else:
            provider = _fallback_or_unavailable(
                settings, "openai", settings.ai_model, "OPENAI_API_KEY is not set."
            )
    else:
        if settings.gemini_api_key:
            try:
                provider = GeminiProvider(settings)
            except Exception as exc:  # noqa: BLE001
                provider = _fallback_or_unavailable(settings, "gemini", settings.ai_model, str(exc))
        else:
            provider = _fallback_or_unavailable(
                settings, "gemini", settings.ai_model, "GEMINI_API_KEY is not set."
            )

    _cache[cache_key] = provider
    return provider


def _fallback_or_unavailable(
    settings: Settings, name: str, model: str, reason: str
) -> AIProvider:
    if settings.assistant_allow_local_fallback and settings.environment != "production":
        return LocalProvider()
    return UnavailableProvider(name=name, model=model, reason=reason)


def clear_provider_cache() -> None:
    """Test helper."""
    _cache.clear()


__all__ = ["get_provider", "clear_provider_cache"]
