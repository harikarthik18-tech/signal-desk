from typing import Generator

from sqlalchemy import create_engine, event, text
from sqlalchemy.engine import Engine
from sqlalchemy.orm import Session, sessionmaker

from app.core.config import get_settings


def build_engine(database_url: str) -> Engine:
    """Create a SQLAlchemy engine configured for PostgreSQL/PgBouncer or SQLite."""
    settings = get_settings()
    is_sqlite = database_url.startswith("sqlite")
    connect_args = {"check_same_thread": False} if is_sqlite else {}
    engine_kwargs = {
        "connect_args": connect_args,
        "pool_pre_ping": True,
    }
    if not is_sqlite:
        engine_kwargs["pool_size"] = settings.db_pool_size
        engine_kwargs["max_overflow"] = settings.db_max_overflow

    created = create_engine(database_url, **engine_kwargs)

    if is_sqlite:
        @event.listens_for(created, "connect")
        def _enable_sqlite_foreign_keys(dbapi_connection, _connection_record) -> None:
            cursor = dbapi_connection.cursor()
            cursor.execute("PRAGMA foreign_keys=ON")
            cursor.close()

    return created


settings = get_settings()
engine = build_engine(settings.database_url)
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)

read_url = settings.resolved_read_database_url()
read_engine = engine if read_url == settings.database_url else build_engine(read_url)
ReadSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=read_engine)


def get_db() -> Generator[Session, None, None]:
    """Yield a read/write database session on the primary (or PgBouncer)."""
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
