from datetime import datetime, timedelta, timezone
import gzip
from io import BytesIO
from typing import Optional

import boto3
from botocore.exceptions import BotoCoreError, ClientError
import cloudinary
import cloudinary.uploader
import httpx
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import Settings, get_settings
from app.core.logging import get_logger
from app.models.snapshot import Snapshot

logger = get_logger(__name__)


class ObjectStorageService:
    """Object storage helper supporting Cloudinary and S3-compatible storage."""

    def __init__(self, settings: Optional[Settings] = None) -> None:
        self._settings = settings or get_settings()

    @property
    def is_cloudinary_configured(self) -> bool:
        return bool(
            self._settings.cloudinary_cloud_name
            and self._settings.cloudinary_api_key
            and self._settings.cloudinary_api_secret
        )

    @property
    def is_s3_configured(self) -> bool:
        return bool(
            self._settings.s3_endpoint_url
            and self._settings.s3_access_key_id
            and self._settings.s3_secret_access_key
            and self._settings.s3_bucket_name
        )

    @property
    def is_configured(self) -> bool:
        return self.is_cloudinary_configured or self.is_s3_configured

    def _client(self):
        return boto3.client(
            "s3",
            endpoint_url=self._settings.s3_endpoint_url,
            aws_access_key_id=self._settings.s3_access_key_id,
            aws_secret_access_key=self._settings.s3_secret_access_key,
            region_name=self._settings.s3_region,
            use_ssl=self._settings.s3_use_ssl,
        )

    def _configure_cloudinary(self) -> None:
        cloudinary.config(
            cloud_name=self._settings.cloudinary_cloud_name,
            api_key=self._settings.cloudinary_api_key,
            api_secret=self._settings.cloudinary_api_secret,
            secure=True,
        )

    def put_bytes(
        self,
        key: str,
        data: bytes,
        *,
        content_type: str = "application/octet-stream",
    ) -> Optional[str]:
        """Upload bytes to Cloudinary or S3-compatible storage; return URL/key or None."""
        if self.is_cloudinary_configured:
            try:
                self._configure_cloudinary()
                resource_type = "image" if content_type.startswith("image/") else "raw"
                public_id = f"signaldesk/{key}".replace("\\", "/")
                if resource_type == "image" and "." in public_id:
                    public_id = public_id.rsplit(".", 1)[0]
                res = cloudinary.uploader.upload(
                    BytesIO(data),
                    public_id=public_id,
                    resource_type=resource_type,
                    overwrite=True,
                )
                return res.get("secure_url") or res.get("url") or public_id
            except Exception as exc:
                logger.warning(
                    "Cloudinary upload failed; keeping local artifact",
                    extra={"key": key, "error": str(exc)},
                )
                if not self.is_s3_configured:
                    return None

        if not self.is_s3_configured:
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
        """Download bytes from Cloudinary URL or S3-compatible storage."""
        if not key:
            return None
        if key.startswith(("http://", "https://")):
            try:
                resp = httpx.get(key, timeout=20.0)
                if 200 <= resp.status_code < 300:
                    return resp.content
                logger.warning(
                    "Cloudinary download returned non-2xx status",
                    extra={"key": key, "status_code": resp.status_code},
                )
            except Exception as exc:
                logger.warning(
                    "Cloudinary download failed",
                    extra={"key": key, "error": str(exc)},
                )
            return None

        if not self.is_s3_configured:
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
