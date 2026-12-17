from typing import Any, Dict, Generator, Tuple
from urllib.parse import parse_qsl, urlencode, urlparse, urlunparse

import certifi
from sqlalchemy import create_engine, text
from sqlalchemy.engine import Engine
from sqlalchemy.orm import Session, sessionmaker

from app.core.config import get_settings


def normalize_database_url(database_url: str) -> Tuple[str, Dict[str, Any]]:
    """Normalize a TiDB/MySQL or PostgreSQL URL and return (url, connect_args).

    SQLite is strictly forbidden across all environments.
    """
    raw = (database_url or "").strip()
    if not raw:
        raise ValueError("DATABASE_URL must be configured (SQLite is strictly disabled).")
    if raw.lower().startswith("sqlite"):
        raise ValueError("SQLite is strictly disabled. Use TiDB/MySQL or PostgreSQL.")

    if raw.startswith("mysql://"):
        raw = "mysql+pymysql://" + raw[len("mysql://") :]

    connect_args: Dict[str, Any] = {}
    if raw.startswith("mysql+"):
        parsed = urlparse(raw)
        query_items = dict(parse_qsl(parsed.query, keep_blank_values=True))
        ssl_requested = False
        for key in ("ssl", "ssl_ca", "ssl_mode", "sslmode"):
            if key in query_items:
                ssl_requested = True
                query_items.pop(key, None)

        host = (parsed.hostname or "").lower()
        if ssl_requested or (host and host not in {"localhost", "127.0.0.1", "::1"}):
            connect_args["ssl"] = {"ca": certifi.where()}

        cleaned_query = urlencode(query_items)
        raw = urlunparse(parsed._replace(query=cleaned_query))

    return raw, connect_args


def build_engine(database_url: str) -> Engine:
    """Create a SQLAlchemy engine configured for TiDB/MySQL or PostgreSQL/PgBouncer."""
    settings = get_settings()
    normalized_url, connect_args = normalize_database_url(database_url)
    return create_engine(
        normalized_url,
        connect_args=connect_args,
        pool_pre_ping=True,
        pool_recycle=300,
        pool_size=settings.db_pool_size,
        max_overflow=settings.db_max_overflow,
    )


settings = get_settings()
engine = build_engine(settings.database_url)
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)

read_url = settings.resolved_read_database_url()
read_engine = engine if read_url == settings.database_url else build_engine(read_url)
ReadSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=read_engine)


def get_db() -> Generator[Session, None, None]:
    """Yield a read/write database session on the primary (or TiDB/PgBouncer)."""
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def get_read_db() -> Generator[Session, None, None]:
    """Yield a read-replica session, falling back to primary if replica is unreachable."""
    db = ReadSessionLocal()
    if read_engine is not engine:
        try:
            db.execute(text("SELECT 1"))
        except Exception:
            db.close()
            db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def get_session_factory():
    """Factory for sessions that outlive a request (background pipeline runs). Tests override it."""
    return SessionLocal
