from typing import List

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.api.routes.competitors import _get_user_page
from app.db.session import get_db
from app.models.snapshot import Snapshot
from app.models.user import User
from app.schemas.collection import (
    CollectPageResponse,
    SnapshotDetail,
    SnapshotSummary,
)
from app.services.collector import collect_tracked_page

router = APIRouter(tags=["collection"])


@router.post("/api/pages/{page_id}/collect", response_model=CollectPageResponse)
async def collect_page_now(
    page_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> CollectPageResponse:
    """Fetch a tracked page owned by the user and store a clean text snapshot."""
    page = _get_user_page(db, current_user.id, page_id)
    outcome = await collect_tracked_page(db, page)

    return CollectPageResponse(
        page_id=page.id,
        url=page.url,
        success=outcome.success,
        status=outcome.status,
        warning=outcome.warning,
        kept_previous_snapshot=outcome.kept_previous_snapshot,
        snapshot=(
            SnapshotDetail.model_validate(outcome.snapshot)
            if outcome.snapshot is not None
            else None
        ),
    )


@router.get("/api/pages/{page_id}/snapshots", response_model=List[SnapshotSummary])
def list_page_snapshots(
    page_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> List[SnapshotSummary]:
    """List snapshots for a tracked page owned by the authenticated user."""
    _get_user_page(db, current_user.id, page_id)
    snapshots = db.scalars(
        select(Snapshot)
        .where(
            Snapshot.tracked_page_id == page_id,
            Snapshot.user_id == current_user.id,
        )
        .order_by(Snapshot.fetched_at.desc(), Snapshot.id.desc())
    ).all()
    return [SnapshotSummary.model_validate(item) for item in snapshots]


@router.get("/api/snapshots/{snapshot_id}", response_model=SnapshotDetail)
def get_snapshot(
    snapshot_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> SnapshotDetail:
    """Retrieve a snapshot owned by the authenticated user."""
    snapshot = db.scalar(
        select(Snapshot).where(
            Snapshot.id == snapshot_id,
            Snapshot.user_id == current_user.id,
        )
    )
    if snapshot is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Snapshot not found.",
        )
    return SnapshotDetail.model_validate(snapshot)
