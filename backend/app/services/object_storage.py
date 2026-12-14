from datetime import datetime, timedelta, timezone
import gzip
from typing import Optional

import boto3
from botocore.exceptions import BotoCoreError, ClientError
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import Settings, get_settings
from app.core.logging import get_logger
from app.models.snapshot import Snapshot

logger = get_logger(__name__)


class ObjectStorageService:
    """S3-compatible object storage helper for PDFs and compressed old snapshots."""

    def __init__(self, settings: Optional[Settings] = None) -> None:
        self._settings = settings or get_settings()

    @property
    def is_configured(self) -> bool:
        return bool(
            self._settings.s3_endpoint_url
            and self._settings.s3_access_key_id
            and self._settings.s3_secret_access_key
            and self._settings.s3_bucket_name
        )

    def _client(self):
        return boto3.client(
            "s3",
            endpoint_url=self._settings.s3_endpoint_url,
            aws_access_key_id=self._settings.s3_access_key_id,
            aws_secret_access_key=self._settings.s3_secret_access_key,
            region_name=self._settings.s3_region,
            use_ssl=self._settings.s3_use_ssl,
        )

    def put_bytes(
        self,
        key: str,
        data: bytes,
        *,
        content_type: str = "application/octet-stream",
    ) -> Optional[str]:
        """Upload bytes to S3-compatible storage; return object key or None if disabled."""
        if not self.is_configured:
            return None
        try:
            client = self._client()
            client.put_object(
                Bucket=self._settings.s3_bucket_name,
                Key=key,
                Body=data,
                ContentType=content_type,
            )
            return key
        except (BotoCoreError, ClientError, Exception) as exc:
            logger.warning(
                "Object storage upload failed; keeping local artifact",
                extra={"key": key, "error": str(exc)},
            )
            return None

    def get_bytes(self, key: str) -> Optional[bytes]:
        """Download bytes from S3-compatible storage; return None on failure."""
        if not self.is_configured or not key:
            return None
        try:
            client = self._client()
            obj = client.get_object(Bucket=self._settings.s3_bucket_name, Key=key)
            return obj["Body"].read()
        except (BotoCoreError, ClientError, Exception) as exc:
            logger.warning(
                "Object storage download failed",
                extra={"key": key, "error": str(exc)},
            )
            return None


def archive_old_snapshots(
    db: Session,
    *,
    storage: Optional[ObjectStorageService] = None,
    older_than_days: Optional[int] = None,
) -> int:
    """Compress and upload snapshots older than `older_than_days` to object storage."""
    cfg = get_settings()
    svc = storage or ObjectStorageService(cfg)
    if not svc.is_configured:
        return 0

    days = older_than_days if older_than_days is not None else cfg.snapshot_archive_days
    cutoff = datetime.now(timezone.utc) - timedelta(days=days)
    candidates = db.scalars(
        select(Snapshot).where(
            Snapshot.storage_key.is_(None),
            Snapshot.fetched_at < cutoff,
        )
    ).all()

    archived = 0
    for snap in candidates:
        key = (
            f"snapshots/user_{snap.user_id}/page_{snap.tracked_page_id}/"
            f"snapshot_{snap.id}.txt.gz"
        )
        compressed = gzip.compress(snap.content_text.encode("utf-8"))
        uploaded_key = svc.put_bytes(
            key,
            compressed,
            content_type="application/gzip",
        )
        if uploaded_key:
            snap.storage_key = uploaded_key
            archived += 1

    if archived:
        db.commit()
    return archived
