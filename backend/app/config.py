from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parents[1]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=BACKEND_DIR / ".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_name: str = "SAP Clone API"
    environment: str = "development"
    api_prefix: str = "/api/v1"
    cors_origins: str = "http://localhost:3000"
    # Where Supabase's confirmation / password-reset e-mails send people back to.
    frontend_url: str = "http://localhost:3100"

    supabase_url: str = ""
    supabase_anon_key: str = ""
    supabase_service_role_key: str = ""

    # ------------------------------------------------------------------
    # AI assistant (provider-agnostic)
    # ------------------------------------------------------------------
    ai_provider: str = "gemini"
    ai_model: str = "gemini-3.5-flash-lite"
    ai_temperature: float = 0.3
    ai_max_tokens: int = 800
    ai_timeout_seconds: float = 30.0
    ai_max_retries: int = 2

    gemini_api_key: str = ""
    openai_api_key: str = ""

    assistant_enabled: bool = True
    assistant_max_history_turns: int = 8
    assistant_max_message_chars: int = 1000
    assistant_rate_limit_per_minute: int = 20
    assistant_daily_token_budget: int = 200000
    assistant_lead_consent_version: str = "2026-12"
    # In local development, answer from the site index when no AI key is set.
    assistant_allow_local_fallback: bool = True

    @property
    def cors_origin_list(self) -> list[str]:
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]

    @property
    def gemini_configured(self) -> bool:
        return bool(self.gemini_api_key)

    @property
    def openai_configured(self) -> bool:
        return bool(self.openai_api_key)

    @property
    def supabase_configured(self) -> bool:
        return bool(self.supabase_url and self.supabase_anon_key)

    @property
    def service_role_configured(self) -> bool:
        return bool(self.supabase_service_role_key)


@lru_cache
def get_settings() -> Settings:
    return Settings()
