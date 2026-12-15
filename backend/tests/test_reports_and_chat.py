from io import BytesIO
from pathlib import Path

from fastapi.testclient import TestClient
from pypdf import PdfReader
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.models.change import Change
from app.models.insight import Insight
from app.models.review import Review
from app.models.snapshot import Snapshot
from app.models.user import User
from app.services.extractor import hash_text
from app.services.research_chat import answer_research_question
from tests.conftest import register_user


def _add_finding(
    db: Session,
    *,
    user_id: int,
    page_id: int,
    old_text: str,
    new_text: str,
    summary: str,
    evidence_quote: str,
    decision: str,
    edited_summary: str | None = None,
) -> int:
    s1 = Snapshot(
        user_id=user_id,
        tracked_page_id=page_id,
        content_text=old_text,
        content_hash=hash_text(old_text),
    )
    s2 = Snapshot(
        user_id=user_id,
        tracked_page_id=page_id,
        content_text=new_text,
        content_hash=hash_text(new_text),
    )
    db.add_all([s1, s2])
    db.flush()

    chg = Change(
        user_id=user_id,
        tracked_page_id=page_id,
        previous_snapshot_id=s1.id,
        current_snapshot_id=s2.id,
        diff_text=f"- {old_text}\n+ {new_text}",
        removed_text=old_text,
        added_text=new_text,
        status=decision,
    )
    db.add(chg)
    db.flush()

    ins = Insight(
        user_id=user_id,
        change_id=chg.id,
        summary=summary,
        category="pricing",
        importance="high",
        evidence_quote=evidence_quote,
        is_verified=True,
        analysis_status="analyzed",
        model_used="qwen3:4b",
    )
    db.add(ins)
    db.flush()

    rev = Review(
        user_id=user_id,
        insight_id=ins.id,
        decision=decision,
        edited_summary=edited_summary,
        original_ai_text=summary,
    )
    db.add(rev)
    db.commit()
    return ins.id


def test_pdf_report_includes_only_approved_and_edited_findings(
    client: TestClient,
    db_session: Session,
    tmp_path: Path,
    monkeypatch,
) -> None:
    monkeypatch.setattr(
        "app.services.report_generator.get_settings",
        lambda: Settings(reports_dir=str(tmp_path / "reports")),
    )

    user_a = register_user(client, "rep-owner@example.com", full_name="Owner")
    user_b = register_user(client, "rep-other@example.com", full_name="Other")
    owner = db_session.query(User).filter(User.email == "rep-owner@example.com").one()

    comp1 = client.post("/api/competitors", json={"name": "AlphaCorp"}, headers=user_a).json()
    comp2 = client.post("/api/competitors", json={"name": "BetaWorks"}, headers=user_a).json()
    p1 = client.post(
        f"/api/competitors/{comp1['id']}/pages",
        json={"url": "https://alphacorp.example/pricing"},
        headers=user_a,
    ).json()
    p2 = client.post(
        f"/api/competitors/{comp2['id']}/pages",
        json={"url": "https://betaworks.example/changelog"},
        headers=user_a,
    ).json()

    # Pending & rejected only -> generating report returns 400
    _add_finding(
        db_session,
        user_id=owner.id,
        page_id=p1["id"],
        old_text="Free trial 7 days",
        new_text="Free trial 14 days",
        summary="REJECTED_SECRET_TRIAL_FINDING",
        evidence_quote="Free trial 14 days",
        decision="rejected",
    )
    _add_finding(
        db_session,
        user_id=owner.id,
        page_id=p2["id"],
        old_text="v1",
        new_text="v2",
        summary="PENDING_UNAPPROVED_FINDING",
        evidence_quote="v2",
        decision="pending",
    )

    empty_gen = client.post(
        "/api/reports/generate",
        json={"title": "Weekly Brief"},
        headers=user_a,
    )
    assert empty_gen.status_code == 400

    # Add one approved + one edited finding
    _add_finding(
        db_session,
        user_id=owner.id,
        page_id=p1["id"],
        old_text="Pro $29",
        new_text="Pro $49",
        summary="APPROVED_ALPHA_PRICE_INCREASE",
        evidence_quote="Pro $49",
        decision="approved",
    )
    _add_finding(
        db_session,
        user_id=owner.id,
        page_id=p2["id"],
        old_text="Basic SSO",
        new_text="Enterprise SAML SSO",
        summary="Original AI summary before edit",
        evidence_quote="Enterprise SAML SSO",
        decision="edited",
        edited_summary="EDITED_BETA_SSO_LAUNCH",
    )

    gen_res = client.post(
        "/api/reports/generate",
        json={"title": "Q4 Competitor Brief"},
        headers=user_a,
    )
    assert gen_res.status_code == 201
    report = gen_res.json()
    assert report["finding_count"] == 2
    assert report["title"] == "Q4 Competitor Brief"

    dl_res = client.get(f"/api/reports/{report['id']}/download", headers=user_a)
    assert dl_res.status_code == 200
    assert dl_res.headers["content-type"] == "application/pdf"

    reader = PdfReader(BytesIO(dl_res.content))
    pdf_text = "\n".join(page.extract_text() or "" for page in reader.pages)

    assert "AlphaCorp" in pdf_text
    assert "BetaWorks" in pdf_text
    assert "APPROVED_ALPHA_PRICE_INCREASE" in pdf_text
    assert "EDITED_BETA_SSO_LAUNCH" in pdf_text
    assert "https://alphacorp.example/pricing" in pdf_text
    assert "https://betaworks.example/changelog" in pdf_text

    # Rejected and pending findings NEVER appear in PDF
    assert "REJECTED_SECRET_TRIAL_FINDING" not in pdf_text
    assert "PENDING_UNAPPROVED_FINDING" not in pdf_text

    # User B cannot list or download User A's report
    assert client.get("/api/reports", headers=user_b).json() == []
    assert client.get(f"/api/reports/{report['id']}/download", headers=user_b).status_code == 404


def test_research_chat_answers_from_user_data_with_sources_and_isolates_users(
    client: TestClient,
    db_session: Session,
    monkeypatch,
) -> None:
    user_a = register_user(client, "chat-a@example.com")
    user_b = register_user(client, "chat-b@example.com")
    owner = db_session.query(User).filter(User.email == "chat-a@example.com").one()

    comp = client.post("/api/competitors", json={"name": "NimbusDB"}, headers=user_a).json()
    page = client.post(
        f"/api/competitors/{comp['id']}/pages",
        json={"url": "https://nimbusdb.example/pricing", "page_type": "pricing"},
        headers=user_a,
    ).json()

    _add_finding(
        db_session,
        user_id=owner.id,
        page_id=page["id"],
        old_text="Cluster $99/mo",
        new_text="Cluster $149/mo with SOC2 compliance",
        summary="NimbusDB raised Cluster pricing to $149/mo and added SOC2 compliance.",
        evidence_quote="Cluster $149/mo with SOC2 compliance",
        decision="approved",
    )

    # Use extractive grounded path deterministically without calling live Ollama
    async def grounded_answer_no_llm(db, *, user_id: int, question: str):
        return await answer_research_question(
            db, user_id=user_id, question=question, use_llm=False
        )

    monkeypatch.setattr("app.api.routes.chat.answer_research_question", grounded_answer_no_llm)

    # Matching question returns grounded answer + source link
    hit = client.post(
        "/api/chat",
        json={"question": "What happened to NimbusDB Cluster pricing and SOC2?"},
        headers=user_a,
    )
    assert hit.status_code == 200
    data = hit.json()
    assert data["found"] is True
    assert "NimbusDB" in data["answer"]
    assert len(data["sources"]) >= 1
    assert data["sources"][0]["source_url"] == "https://nimbusdb.example/pricing"

    # Unrelated question says answer is not in tracked data
    miss = client.post(
        "/api/chat",
        json={"question": "What is their quantum submarine roadmap?"},
        headers=user_a,
    )
    assert miss.status_code == 200
    assert miss.json()["found"] is False
    assert miss.json()["sources"] == []
    assert "couldn't find" in miss.json()["answer"].lower()

    # User B cannot see User A's NimbusDB data in chat
    isolated = client.post(
        "/api/chat",
        json={"question": "What happened to NimbusDB Cluster pricing?"},
        headers=user_b,
    )
    assert isolated.status_code == 200
    assert isolated.json()["found"] is False
    assert isolated.json()["sources"] == []


def test_research_chat_strips_qwen_thinking_blocks(
    client: TestClient,
    db_session: Session,
) -> None:
    import asyncio
    import httpx
    from app.core.config import Settings
    from app.services.research_chat import answer_research_question

    headers = register_user(client, "thinkstrip@example.com")
    comp = client.post(
        "/api/competitors",
        json={"name": "ThinkCo", "domain": "thinkco.example"},
        headers=headers,
    ).json()
    page = client.post(
        f"/api/competitors/{comp['id']}/pages",
        json={"url": "https://thinkco.example/pricing"},
        headers=headers,
    ).json()

    owner = db_session.query(User).filter(User.email == "thinkstrip@example.com").one()
    snap = Snapshot(
        user_id=owner.id,
        tracked_page_id=page["id"],
        content_text="ThinkCo offers automated widgets for $25/mo.",
        content_hash=hash_text("ThinkCo offers automated widgets for $25/mo."),
        http_status=200,
        fetch_method="httpx",
    )
    db_session.add(snap)
    db_session.commit()

    def handler(_request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            200,
            json={
                "message": {
                    "content": "Internal reasoning here\n</think>\n\nThinkCo offers automated widgets for $25/mo [1]."
                }
            },
        )

    cfg = Settings(
        ollama_base_url="http://localhost:11434",
        ollama_primary_model="qwen3:4b",
        ollama_secondary_model="",
    )

    async def run():
        async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as hc:
            return await answer_research_question(
                db_session,
                user_id=owner.id,
                question="What does ThinkCo offer?",
                settings=cfg,
                http_client=hc,
                use_llm=True,
            )

    res = asyncio.run(run())
    assert res.found is True
    assert "</think>" not in res.answer
    assert res.answer == "ThinkCo offers automated widgets for $25/mo [1]."
