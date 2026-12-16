from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.api.routes.competitors import _get_user_competitor, _get_user_page
from app.db.session import get_db, get_read_db
from app.models.change import Change
from app.models.dead_letter_job import DeadLetterJob
from app.models.tracked_page import TrackedPage
from app.models.user import User
from app.schemas.scans import (
    ChangeResponse,
    DeadLetterJobResponse,
    PageScanItem,
    ScanDispatchResponse,
)
from app.services.cache import invalidate_user_cache
from app.workers.dlq import (
    RequeueDuplicateError,
    RequeueNotFoundError,
    requeue_dead_letter_job,
)
from app.workers.tasks import enqueue_page_scan

router = APIRouter(tags=["scans"])


def _change_response(db, change) -> ChangeResponse:
    resp = ChangeResponse.model_validate(change)
    try:
        from app.models.snapshot import Snapshot
        from app.services.screenshot import screenshot_url_for_snapshot

        snap = db.scalar(select(Snapshot).where(Snapshot.id == change.current_snapshot_id))
        resp.screenshot_url = screenshot_url_for_snapshot(snap)
    except Exception:
        pass
    return resp


def _dispatch_pages(pages: List[TrackedPage], user_id: int) -> ScanDispatchResponse:
    items: List[PageScanItem] = []
    for page in pages:
        try:
            res = enqueue_page_scan(page.id, user_id)
        except Exception as exc:
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail=f"Unable to enqueue scan on job queue: {exc}",
            ) from exc
        items.append(
            PageScanItem(
                page_id=res.page_id,
                queued=res.queued,
                duplicate_skipped=res.duplicate_skipped,
                task_id=res.task_id,
                reason=res.reason,
            )
        )

    res = ScanDispatchResponse(
        total_pages=len(items),
        queued_count=sum(1 for item in items if item.queued),
        skipped_duplicate_count=sum(1 for item in items if item.duplicate_skipped),
        results=items,
    )
    invalidate_user_cache(user_id)
    return res


@router.post(
    "/api/scans/now",
    response_model=ScanDispatchResponse,
    status_code=status.HTTP_202_ACCEPTED,
)
def scan_now_all(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ScanDispatchResponse:
    """Enqueue immediate scans for all active tracked pages owned by the user."""
    pages = db.scalars(
        select(TrackedPage)
        .where(
            TrackedPage.user_id == current_user.id,
            TrackedPage.is_active.is_(True),
        )
        .order_by(TrackedPage.id.asc())
    ).all()
    return _dispatch_pages(list(pages), current_user.id)


@router.post(
    "/api/scans/competitors/{competitor_id}",
    response_model=ScanDispatchResponse,
    status_code=status.HTTP_202_ACCEPTED,
)
def scan_competitor_now(
    competitor_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ScanDispatchResponse:
    """Enqueue immediate scans for active tracked pages of one competitor."""
    _get_user_competitor(db, current_user.id, competitor_id)
    pages = db.scalars(
        select(TrackedPage)
        .where(
            TrackedPage.competitor_id == competitor_id,
            TrackedPage.user_id == current_user.id,
            TrackedPage.is_active.is_(True),
        )
        .order_by(TrackedPage.id.asc())
    ).all()
    return _dispatch_pages(list(pages), current_user.id)


@router.post(
    "/api/scans/pages/{page_id}",
    response_model=PageScanItem,
    status_code=status.HTTP_202_ACCEPTED,
)
def scan_page_now(
    page_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> PageScanItem:
    """Enqueue an immediate scan for a single tracked page with duplicate protection."""
    page = _get_user_page(db, current_user.id, page_id)
    try:
        res = enqueue_page_scan(page.id, current_user.id)
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=f"Unable to enqueue scan on job queue: {exc}",
        ) from exc

    if res.duplicate_skipped:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=res.reason or "A scan for this page is already in progress.",
        )

    invalidate_user_cache(current_user.id)
    return PageScanItem(
        page_id=res.page_id,
        queued=res.queued,
        duplicate_skipped=res.duplicate_skipped,
        task_id=res.task_id,
        reason=res.reason,
    )


@router.get("/api/changes", response_model=List[ChangeResponse])
def list_changes(
    competitor_id: Optional[int] = Query(default=None),
    page_id: Optional[int] = Query(default=None),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_read_db),
) -> List[ChangeResponse]:
    """List detected changes owned by the authenticated user (direct DB read)."""
    stmt = select(Change).where(Change.user_id == current_user.id)
    if page_id is not None:
        stmt = stmt.where(Change.tracked_page_id == page_id)
    if competitor_id is not None:
        stmt = stmt.join(TrackedPage, Change.tracked_page_id == TrackedPage.id).where(
            TrackedPage.competitor_id == competitor_id
        )

    changes = db.scalars(
        stmt.order_by(Change.detected_at.desc(), Change.id.desc())
    ).all()
    return [_change_response(db, item) for item in changes]


@router.get("/api/changes/{change_id}", response_model=ChangeResponse)
def get_change(
    change_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_read_db),
) -> ChangeResponse:
    """Get a single detected change owned by the authenticated user."""
    change = db.scalar(
        select(Change).where(
            Change.id == change_id,
            Change.user_id == current_user.id,
        )
    )
    if change is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Change not found.",
        )
    return _change_response(db, change)


@router.post(
    "/api/scans/dlq/{job_id}/requeue",
    response_model=PageScanItem,
    status_code=status.HTTP_202_ACCEPTED,
)
def requeue_dead_letter(
    job_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> PageScanItem:
    """Remove a dead-lettered job owned by the user and re-enqueue its scan.

    ``job_id`` may be the DLQ row id or the original Celery task_id.
    Cross-user, unknown, and already-requeued jobs return 404.
    """
    try:
        res = requeue_dead_letter_job(db, user_id=current_user.id, job_id=job_id)
    except RequeueNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=str(exc) or "Dead-letter job not found.",
        ) from exc
    except RequeueDuplicateError as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=str(exc) or "A scan for this page is already in progress.",
        ) from exc
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=f"Unable to requeue scan on job queue: {exc}",
        ) from exc
    invalidate_user_cache(current_user.id)
    return PageScanItem(
        page_id=res.page_id,
        queued=res.queued,
        duplicate_skipped=res.duplicate_skipped,
        task_id=res.task_id,
        reason=res.reason,
    )


@router.get("/api/scans/dlq", response_model=List[DeadLetterJobResponse])
def list_dead_letter_jobs(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_read_db),
) -> List[DeadLetterJobResponse]:
    """List dead-lettered scan jobs for the authenticated user (direct DB read)."""
    jobs = db.scalars(
        select(DeadLetterJob)
        .where(DeadLetterJob.user_id == current_user.id)
        .order_by(DeadLetterJob.failed_at.desc(), DeadLetterJob.id.desc())
    ).all()
    return [DeadLetterJobResponse.model_validate(job) for job in jobs]
