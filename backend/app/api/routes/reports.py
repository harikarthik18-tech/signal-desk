from pathlib import Path
import re
from typing import List

from fastapi import APIRouter, Depends, HTTPException, Response, status
from fastapi.responses import FileResponse
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.db.session import get_db, get_read_db
from app.models.report import Report
from app.models.user import User
from app.schemas.reports import GenerateReportRequest, ReportResponse
from app.services.object_storage import ObjectStorageService
from app.services.report_generator import (
    NoApprovedFindingsError,
    generate_approved_report,
)

router = APIRouter(tags=["reports"])


@router.post(
    "/api/reports/generate",
    response_model=ReportResponse,
    status_code=status.HTTP_201_CREATED,
)
def generate_report(
    payload: GenerateReportRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ReportResponse:
    """Generate a PDF report from the authenticated user's approved findings only."""
    try:
        report = generate_approved_report(
            db,
            current_user,
            title=payload.title,
            competitor_id=payload.competitor_id,
        )
    except NoApprovedFindingsError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(exc),
        ) from exc
    return ReportResponse.model_validate(report)


@router.get("/api/reports", response_model=List[ReportResponse])
def list_reports(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_read_db),
) -> List[ReportResponse]:
    """List generated reports owned by the authenticated user."""
    reports = db.scalars(
        select(Report)
        .where(Report.user_id == current_user.id)
        .order_by(Report.created_at.desc(), Report.id.desc())
    ).all()
    return [ReportResponse.model_validate(r) for r in reports]


@router.get("/api/reports/{report_id}/download")
def download_report(
    report_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_read_db),
):
    """Download a generated PDF report from local disk or S3-compatible object storage."""
    report = db.scalar(
        select(Report).where(
            Report.id == report_id,
            Report.user_id == current_user.id,
        )
    )
    if report is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Report not found.",
        )

    safe_slug = re.sub(r"[^a-zA-Z0-9_-]+", "-", report.title).strip("-") or "report"
    filename = f"{safe_slug[:60]}.pdf"

    if report.file_path:
        pdf_path = Path(report.file_path)
        if pdf_path.is_file():
            return FileResponse(
                path=pdf_path,
                media_type="application/pdf",
                filename=filename,
            )

    if report.storage_key:
        s3_bytes = ObjectStorageService().get_bytes(report.storage_key)
        if s3_bytes is not None:
            return Response(
                content=s3_bytes,
                media_type="application/pdf",
                headers={"Content-Disposition": f'attachment; filename="{filename}"'},
            )

    raise HTTPException(
        status_code=status.HTTP_404_NOT_FOUND,
        detail="Report file is unavailable.",
    )
