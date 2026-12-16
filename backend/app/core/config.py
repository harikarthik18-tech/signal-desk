from functools import lru_cache
from typing import Annotated, List
from urllib.parse import urlparse

from pydantic import field_validator
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict


_DEV_DEFAULT_JWT_SECRET = "dev-only-insecure-secret-change-in-production"
_LOCAL_DEFAULT_REDIS_URL = "redis://localhost:6379/0"


class Settings(BaseSettings):
    """Application settings loaded from environment variables."""

    app_name: str = "SignalDesk AI"
    app_env: str = "development"
    log_level: str = "INFO"

    database_url: str = ""
    database_read_url: str = ""
    test_database_url: str = ""
    db_pool_size: int = 10
    db_max_overflow: int = 20
    redis_url: str = _LOCAL_DEFAULT_REDIS_URL
    redis_cache_ttl_seconds: int = 60
    upstash_redis_rest_url: str = ""
    upstash_redis_rest_token: str = ""

    def resolved_read_database_url(self) -> str:
        return self.database_read_url or self.database_url

    def resolved_redis_url(self) -> str:
        if self.redis_url and self.redis_url != _LOCAL_DEFAULT_REDIS_URL:
            return self.redis_url
        if self.upstash_redis_rest_url and self.upstash_redis_rest_token:
            host = urlparse(self.upstash_redis_rest_url).hostname
            if host:
                return f"rediss://default:{self.upstash_redis_rest_token}@{host}:6379"
        return self.redis_url

    jwt_secret_key: str = _DEV_DEFAULT_JWT_SECRET
    jwt_algorithm: str = "HS256"
    access_token_expire_minutes: int = 60

    cors_origins: Annotated[List[str], NoDecode] = ["http://localhost:5173", "http://localhost:3000"]

    # Page collection (Phase 2)
    fetcher_user_agent: str = "SignalDeskBot/1.0 (+https://signaldesk.ai)"
    fetch_timeout_seconds: float = 15.0
    fetch_max_retries: int = 3
    fetch_backoff_base_seconds: float = 0.5
    fetch_rate_limit_seconds: float = 1.0
    fetch_max_redirects: int = 5
    fetch_max_bytes: int = 5 * 1024 * 1024
    robots_cache_ttl_seconds: int = 3600
    robots_fail_closed: bool = True
    playwright_fallback_enabled: bool = True
    playwright_timeout_ms: int = 15000

    # Background jobs, scheduler & DLQ (Phase 3)
    celery_broker_url: str = ""
    celery_result_backend: str = ""
    celery_task_always_eager: bool = False
    celery_max_retries: int = 3
    celery_retry_backoff_seconds: int = 2
    dlq_queue_name: str = "signaldesk.dlq"
    dlq_redis_list_key: str = "signaldesk:dlq:jobs"
    scan_lock_ttl_seconds: int = 300
    weekly_scan_day_of_week: str = "mon"
    weekly_scan_hour: int = 2
    weekly_scan_minute: int = 0

    # Temporal research-workflow orchestration (optional, feature-flagged).
    # Celery+Redis remain the execution engine for scans; Temporal only
    # orchestrates long-running Research Agent workflows with human review.
    # Disabled by default: when False, research-workflow endpoints return
    # 503 and the frontend falls back to its local generator.
    temporal_enabled: bool = False
    temporal_address: str = "localhost:7233"
    temporal_namespace: str = "default"
    temporal_task_queue: str = "signaldesk-research"
    temporal_review_timeout_days: int = 7

    # AI analysis (Phase 4: Groq cloud + optional Ollama fallback)
    groq_api_key: str = ""
    groq_base_url: str = "https://api.groq.com/openai/v1"
    groq_primary_model: str = "openai/gpt-oss-120b"
    groq_secondary_model: str = "openai/gpt-oss-20b"
    tavily_api_key: str = ""
    ollama_base_url: str = "http://localhost:11434"
    ollama_secondary_url: str = ""
    ollama_primary_model: str = "qwen3:4b"
    ollama_secondary_model: str = "qwen2.5:3b"
    ollama_timeout_seconds: float = 30.0
    ollama_max_concurrency: int = 2
    ollama_json_max_retries: int = 2
    ollama_cb_failure_threshold: int = 3
    ollama_cb_recovery_seconds: float = 30.0

    # Reports & object storage (Phase 6 & 7: Cloudinary + optional S3)
    reports_dir: str = "./storage/reports"
    cloudinary_cloud_name: str = ""
    cloudinary_api_key: str = ""
    cloudinary_api_secret: str = ""
    s3_endpoint_url: str = ""
    s3_access_key_id: str = ""
    s3_secret_access_key: str = ""
    s3_bucket_name: str = "signaldesk-artifacts"
    s3_region: str = "us-east-1"
    s3_use_ssl: bool = False
    snapshot_archive_days: int = 30
    screenshots_dir: str = ""

    # Alert digest email (empty defaults = disabled)
    smtp_host: str = ""
    smtp_port: int = 587
    smtp_username: str = ""
    smtp_password: str = ""
    smtp_from: str = ""
    smtp_use_tls: bool = True

    def resolved_ollama_secondary_url(self) -> str:
        return self.ollama_secondary_url or self.ollama_base_url

    def resolved_celery_broker_url(self) -> str:
        return self.celery_broker_url or self.resolved_redis_url()

    def resolved_celery_result_backend(self) -> str:
        return self.celery_result_backend or self.resolved_redis_url()

    model_config = SettingsConfigDict(
        env_file=(".env", "../.env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    @field_validator("database_url", "database_read_url", "test_database_url")
    @classmethod
    def forbid_sqlite(cls, value: str) -> str:
        if value and value.strip().lower().startswith("sqlite"):
            raise ValueError("SQLite is strictly disabled. Use TiDB/MySQL or PostgreSQL.")
        return value

    @field_validator("cors_origins", mode="before")
    @classmethod
    def parse_cors_origins(cls, value: object) -> List[str]:
        if isinstance(value, str):
            return [item.strip() for item in value.split(",") if item.strip()]
        if isinstance(value, list):
            return [str(item) for item in value]
        return []

    @field_validator("ollama_cb_failure_threshold")
    @classmethod
    def validate_cb_failure_threshold(cls, value: int) -> int:
        return max(1, int(value))

    @field_validator("ollama_cb_recovery_seconds")
    @classmethod
    def validate_cb_recovery_seconds(cls, value: float) -> float:
        return max(0.0, float(value))

    def circuit_breaker_kwargs(self) -> dict:
        """Kwargs wiring OLLAMA_CB_* env settings into circuit breakers."""
        return {
            "failure_threshold": self.ollama_cb_failure_threshold,
            "recovery_timeout_seconds": self.ollama_cb_recovery_seconds,
        }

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
