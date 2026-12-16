from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.core.logging import get_logger
from app.db.session import get_db
from app.models.user import User
from app.schemas.digest import (
    AlertPreferencesResponse,
    AlertPreferencesUpdate,
    DigestPreviewResponse,
    SendDigestResponse,
)
from app.services.digest import build_digest, send_digest
from app.services.url_guard import UnsafeURLError, validate_public_url_sync

router = APIRouter(tags=["digest"])
logger = get_logger(__name__)


def _validate_webhook_url(url: str) -> None:
    """Reject non-http(s) and deterministically private/loopback webhook URLs."""
    lowered = url.strip().lower()
    if not (lowered.startswith("http://") or lowered.startswith("https://")):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Webhook URL must use http or https.",
        )
    try:
        validate_public_url_sync(url)
    except UnsafeURLError as exc:
        message = str(exc)
        if message.startswith("Could not resolve hostname") or message.startswith(
            "No IP addresses resolved"
        ):
            # Cannot prove unsafe; collector/send path re-checks would be needed.
            # Defer (mirrors competitor creation) to avoid rejecting valid hosts
            # during transient DNS failures. SSRF-at-send residual: DNS rebinding.
            logger.warning(
                "Webhook hostname not resolvable at set-time; deferring check",
                extra={"error": message},
            )
            return
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=message,
        ) from exc


@router.get("/api/digest/preview", response_model=DigestPreviewResponse)
def digest_preview(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> DigestPreviewResponse:
    data = build_digest(db, current_user, days=7)
    return DigestPreviewResponse.model_validate(data)


@router.post("/api/digest/send-now", response_model=SendDigestResponse)
def digest_send_now(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> SendDigestResponse:
    result = send_digest(db, current_user)
    return SendDigestResponse.model_validate(result)


@router.patch("/api/users/me/alert-preferences", response_model=AlertPreferencesResponse)
def update_alert_preferences(
    payload: AlertPreferencesUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> AlertPreferencesResponse:
    updates = payload.model_dump(exclude_unset=True)
    if "alert_webhook_url" in updates:
        value = updates["alert_webhook_url"]
        if value is None or (isinstance(value, str) and not value.strip()):
            current_user.alert_webhook_url = None
        else:
            _validate_webhook_url(str(value).strip())
            current_user.alert_webhook_url = str(value).strip()
    if "alert_digest_enabled" in updates and updates["alert_digest_enabled"] is not None:
        current_user.alert_digest_enabled = bool(updates["alert_digest_enabled"])
    db.commit()
    db.refresh(current_user)
    return AlertPreferencesResponse(
        alert_webhook_url=current_user.alert_webhook_url,
        alert_digest_enabled=bool(current_user.alert_digest_enabled),
    )
