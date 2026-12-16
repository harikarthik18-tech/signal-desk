from collections import defaultdict
from datetime import datetime, timezone
from io import BytesIO
from pathlib import Path
from typing import Dict, List, Optional
import uuid
from xml.sax.saxutils import escape

from reportlab.lib import colors
from reportlab.lib.pagesizes import letter
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import inch
from reportlab.platypus import HRFlowable, Paragraph, SimpleDocTemplate, Spacer
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import Settings, get_settings
from app.core.logging import get_logger
from app.models.change import Change
from app.models.competitor import Competitor
from app.models.insight import Insight
from app.models.report import Report
from app.models.review import Review
from app.models.tracked_page import TrackedPage
from app.models.user import User
from app.services.object_storage import ObjectStorageService

logger = get_logger(__name__)

_APPROVED_DECISIONS = ("approved", "edited")


class NoApprovedFindingsError(ValueError):
    """Raised when a user tries to generate a report without any approved findings."""


def _build_pdf_bytes(
    *,
    title: str,
    generated_at: datetime,
    grouped_findings: Dict[str, List[dict]],
    total_count: int,
) -> bytes:
    buffer = BytesIO()
    doc = SimpleDocTemplate(
        buffer,
        pagesize=letter,
        leftMargin=0.75 * inch,
        rightMargin=0.75 * inch,
        topMargin=0.75 * inch,
        bottomMargin=0.75 * inch,
        title=title,
    )

    styles = getSampleStyleSheet()
    title_style = ParagraphStyle(
        "SignalDeskTitle",
        parent=styles["Heading1"],
        fontSize=18,
        spaceAfter=6,
        textColor=colors.HexColor("#0f172a"),
    )
    meta_style = ParagraphStyle(
        "SignalDeskMeta",
        parent=styles["Normal"],
        fontSize=9,
        textColor=colors.HexColor("#475569"),
        spaceAfter=14,
    )
    comp_style = ParagraphStyle(
        "CompetitorHeading",
        parent=styles["Heading2"],
        fontSize=13,
        spaceBefore=12,
        spaceAfter=6,
        textColor=colors.HexColor("#312e81"),
    )
    body_style = ParagraphStyle(
        "FindingBody",
        parent=styles["Normal"],
        fontSize=10,
        leading=14,
        textColor=colors.HexColor("#1e293b"),
        spaceAfter=4,
    )
    quote_style = ParagraphStyle(
        "FindingQuote",
        parent=styles["Italic"],
        fontSize=9,
        leading=13,
        leftIndent=12,
        textColor=colors.HexColor("#334155"),
        spaceAfter=4,
    )
    detail_style = ParagraphStyle(
        "FindingDetail",
        parent=styles["Normal"],
        fontSize=8.5,
        leading=12,
        textColor=colors.HexColor("#64748b"),
        spaceAfter=10,
    )

    story = [
        Paragraph(escape(title), title_style),
        Paragraph(
            escape(
                f"Generated {generated_at.strftime('%Y-%m-%d %H:%M UTC')} | "
                f"Approved findings: {total_count}"
            ),
            meta_style,
        ),
        HRFlowable(width="100%", thickness=1, color=colors.HexColor("#cbd5e1")),
        Spacer(1, 10),
    ]

    for competitor_name in sorted(grouped_findings.keys()):
        items = grouped_findings[competitor_name]
        story.append(
            Paragraph(
                escape(f"{competitor_name} ({len(items)} finding{'s' if len(items) != 1 else ''})"),
                comp_style,
            )
        )
        for item in items:
            summary_text = item["summary"] or "Summary unavailable"
            story.append(Paragraph(escape(summary_text), body_style))

            if item["evidence_quote"]:
                story.append(
                    Paragraph(escape(f'Evidence: "{item["evidence_quote"]}"'), quote_style)
                )

            meta_parts = [
                f"Category: {item['category'] or 'general'}",
                f"Importance: {item['importance'] or 'unspecified'}",
                f"Status: {item['decision']}",
                f"Quote: {'Verified' if item['is_verified'] else 'Unverified'}",
                f"Detected: {item['detected_at'].strftime('%Y-%m-%d')}",
                f"Source: {item['source_url']}",
            ]
            story.append(Paragraph(escape(" | ".join(meta_parts)), detail_style))

        story.append(HRFlowable(width="100%", thickness=0.5, color=colors.HexColor("#e2e8f0")))

    doc.build(story)
    return buffer.getvalue()


def generate_approved_report(
    db: Session,
    user: User,
    *,
    title: Optional[str] = None,
    competitor_id: Optional[int] = None,
    settings: Optional[Settings] = None,
) -> Report:
    """Generate a PDF report from founder-approved findings only."""
    cfg = settings or get_settings()
    now = datetime.now(timezone.utc)
    report_title = (
        title.strip()
        if title and title.strip()
        else f"SignalDesk Intelligence Report — {now.strftime('%Y-%m-%d')}"
    )

    stmt = (
        select(Review, Insight, Change, TrackedPage, Competitor)
        .join(Insight, Review.insight_id == Insight.id)
        .join(Change, Insight.change_id == Change.id)
        .join(TrackedPage, Change.tracked_page_id == TrackedPage.id)
        .join(Competitor, TrackedPage.competitor_id == Competitor.id)
        .where(
            Review.user_id == user.id,
            Review.decision.in_(_APPROVED_DECISIONS),
        )
    )
    if competitor_id is not None:
        stmt = stmt.where(Competitor.id == competitor_id)

    rows = db.execute(
        stmt.order_by(Competitor.name.asc(), Change.detected_at.desc(), Review.id.desc())
    ).all()

    if not rows:
        raise NoApprovedFindingsError(
            "No approved findings available. Approve findings in the Review Queue first."
        )

    grouped: Dict[str, List[dict]] = defaultdict(list)
    for review, insight, change, page, competitor in rows:
        final_summary = (
            review.edited_summary
            if review.decision == "edited" and review.edited_summary
            else insight.summary
        )
        grouped[competitor.name].append(
            {
                "summary": final_summary,
                "category": insight.category,
                "importance": insight.importance,
                "decision": review.decision,
                "evidence_quote": insight.evidence_quote,
                "is_verified": insight.is_verified,
                "detected_at": change.detected_at,
                "source_url": page.url,
            }
        )

    pdf_bytes = _build_pdf_bytes(
        title=report_title,
        generated_at=now,
        grouped_findings=grouped,
        total_count=len(rows),
    )

    user_dir = Path(cfg.reports_dir) / f"user_{user.id}"
    user_dir.mkdir(parents=True, exist_ok=True)
    filename = f"report_{uuid.uuid4().hex}.pdf"
    file_path = user_dir / filename
    file_path.write_bytes(pdf_bytes)

    storage_key = ObjectStorageService(cfg).put_bytes(
        f"reports/user_{user.id}/{filename}",
        pdf_bytes,
        content_type="application/pdf",
    )

    report = Report(
        user_id=user.id,
        title=report_title,
        status="generated",
        storage_key=storage_key,
        file_path=str(file_path.resolve()),
        finding_count=len(rows),
        created_at=now,
    )
    db.add(report)
    db.commit()
    db.refresh(report)

    logger.info(
        "Generated PDF report from approved findings",
        extra={
            "user_id": user.id,
            "report_id": report.id,
            "finding_count": report.finding_count,
        },
    )
    return report
