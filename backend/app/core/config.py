from functools import lru_cache
from typing import List

from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


_DEV_DEFAULT_JWT_SECRET = "dev-only-insecure-secret-change-in-production"


class Settings(BaseSettings):
    """Application settings loaded from environment variables."""

    app_name: str = "SignalDesk AI"
    app_env: str = "development"
    log_level: str = "INFO"

    database_url: str = "sqlite:///./signaldesk_dev.db"
    redis_url: str = "redis://localhost:6379/0"

    jwt_secret_key: str = _DEV_DEFAULT_JWT_SECRET
    jwt_algorithm: str = "HS256"
    access_token_expire_minutes: int = 60

    cors_origins: List[str] = ["http://localhost:5173", "http://localhost:3000"]

    # Page collection (Phase 2)
    fetcher_user_agent: str = "SignalDeskBot/1.0 (+https://signaldesk.ai)"
    fetch_timeout_seconds: float = 15.0
    fetch_max_retries: int = 3
    fetch_backoff_base_seconds: float = 0.5
    fetch_rate_limit_seconds: float = 1.0
    fetch_max_redirects: int = 5
    fetch_max_bytes: int = 5 * 1024 * 1024
    robots_cache_ttl_seconds: int = 3600
    playwright_fallback_enabled: bool = True
    playwright_timeout_ms: int = 15000

    model_config = SettingsConfigDict(
        env_file=(".env", "../.env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    @field_validator("cors_origins", mode="before")
    @classmethod
    def parse_cors_origins(cls, value: object) -> List[str]:
        if isinstance(value, str):
            return [item.strip() for item in value.split(",") if item.strip()]
        if isinstance(value, list):
            return [str(item) for item in value]
        return []

    @field_validator("jwt_secret_key")
    @classmethod
    def validate_production_secret(cls, value: str, info) -> str:
        app_env = (info.data.get("app_env") or "development").lower()
        if app_env == "production" and (
            not value or value == _DEV_DEFAULT_JWT_SECRET or "change-me" in value
        ):
            raise ValueError("JWT_SECRET_KEY must be set to a strong secret in production.")
        return value


@lru_cache
def get_settings() -> Settings:
    """Return cached application settings instance."""
    return Settings()
