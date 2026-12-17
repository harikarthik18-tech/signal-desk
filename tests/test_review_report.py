"""Phase 4: review checkpoint, editable report, delivery after approval, history control, account data."""

import json
from datetime import timedelta
from typing import Any, Dict, List

from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.connector import ProjectConnector
from app.models.knowledge import Memory
from app.models.project import Project
from app.models.run import Finding, Run
from app.models.user import User
from app.pipeline.state import now
from app.services import run_report
from tests.test_pipeline import Harness, _setup, _start


class ReviewHarness(Harness):
    async def llm(self, system_prompt, user_prompt, settings, json_mode):
        if "check a research claim" in system_prompt:
            self.prompts.append({"system": system_prompt, "user": user_prompt})
            return json.dumps({"verdict": "contradicts", "reason": "A 2026 survey reports four hours, not ten.", "source": 1})
        return await super().llm(system_prompt, user_prompt, settings, json_mode)


def _run(client, ctx, run_id) -> Dict[str, Any]:
    return client.get(f"/api/runs/{run_id}", headers=ctx["headers"]).json()


def _by_claim(run, section, needle) -> Dict[str, Any]:
    return next(f for f in run["findings"] if f["section"] == section and needle in f["claim"])


def test_review_checkpoint_report_export_and_lock(client: TestClient, monkeypatch) -> None:
    h = ReviewHarness(monkeypatch)
    ctx = _setup(client)
    client.patch(f"/api/projects/{ctx['pid']}/profile", json={"values": {"startup_name": "TheraNote", "founder_name": "Ada Lovelace"}}, headers=ctx["headers"])
    run = _start(client, ctx)
    rid, hd = run["id"], ctx["headers"]
    assert run["review_state"] == "not_started" and run["pending_review"] == 15

    # Locked until reviewed.
    res = client.get(f"/api/runs/{rid}/report", headers=hd)
    assert res.status_code == 409 and "Review the 15 remaining" in res.json()["detail"]

    # One click keeps every verified finding; unverified ones still wait.
    res = client.post(f"/api/runs/{rid}/review", json={"action": "approve_verified"}, headers=hd)
    assert res.status_code == 200 and res.json()["changed"] == 10
    assert client.get(f"/api/runs/{rid}/report", headers=hd).status_code == 409

    run = _run(client, ctx, rid)
    paraphrased = [f for f in run["findings"] if f["verified"] == "unverified"]
    drop, edit, challenge = paraphrased[0], _by_claim(run, "market", "notes take hours"), paraphrased[1]

    # Challenge: counter-evidence search + verdict; never decides by itself.
    searches = len(h.searches)
    res = client.post(f"/api/findings/{challenge['id']}/challenge", headers=hd)
    assert res.status_code == 200, res.text
    assert res.json()["challenge"]["verdict"] == "contradicts"
    assert len(h.searches) == searches + 1
    assert _run(client, ctx, rid)["findings"][[f["id"] for f in run["findings"]].index(challenge["id"])]["decision"] == "pending"

    # Edit keeps the original; drop removes it from the report entirely.
    res = client.patch(f"/api/findings/{edit['id']}", json={"edited_text": "Therapists spend up to ten hours a week on notes (French survey)."}, headers=hd)
    assert res.status_code == 200
    client.patch(f"/api/findings/{drop['id']}", json={"decision": "dropped"}, headers=hd)
    client.post(f"/api/runs/{rid}/review", json={"action": "keep_pending"}, headers=hd)

    res = client.get(f"/api/runs/{rid}/report", headers=hd)
    assert res.status_code == 200, res.text
    report = res.json()
    md = report["markdown"]
    assert report["review_state"] == "reviewed"
    assert "Prepared for Ada Lovelace, TheraNote" in md
    assert "Therapists spend up to ten hours a week on notes (French survey)." in md
    assert f'original "{edit["claim"]}"' in md  # the decision log keeps the original wording
    assert "contradicts: A 2026 survey reports four hours" in md
    assert "Dropped: 1 finding" in md
    # The dropped claim's text is nowhere in the report (other findings share the same claim text, so check by section label).
    dropped_label = drop["claim"]
    assert md.count(dropped_label) == sum(
        1 for f in _run(client, ctx, rid)["findings"] if f["claim"] == dropped_label and f["decision"] in ("kept", "edited")
    )
    assert "## Sources" in md and "](https://" in md

    # The draft is editable in place; edits survive and need re-approval.
    edited_md = md.replace("research brief", "research brief (draft 2)")
    res = client.patch(f"/api/runs/{rid}/report", json={"markdown": edited_md}, headers=hd)
    assert res.json()["edited"] is True and "draft 2" in res.json()["markdown"]

    # Decisions can still change before export; the edited draft is then flagged stale, not overwritten.
    client.patch(f"/api/findings/{edit['id']}", json={"decision": "kept"}, headers=hd)
    report = client.get(f"/api/runs/{rid}/report", headers=hd).json()
    assert report["stale"] is True and "draft 2" in report["markdown"]
    report = client.patch(f"/api/runs/{rid}/report", json={"rebuild": True}, headers=hd).json()
    assert report["stale"] is False and "draft 2" not in report["markdown"]

    # Export: PDF and Markdown downloads; afterwards decisions are final and re-runs are refused.
    pdf = client.get(f"/api/runs/{rid}/report?format=pdf", headers=hd)
    assert pdf.status_code == 200 and pdf.content.startswith(b"%PDF") and pdf.headers["content-type"] == "application/pdf"
    md_file = client.get(f"/api/runs/{rid}/report?format=md", headers=hd)
    assert md_file.status_code == 200 and "attachment" in md_file.headers["content-disposition"]
    assert client.patch(f"/api/findings/{edit['id']}", json={"decision": "dropped"}, headers=hd).status_code == 409
    assert client.post(f"/api/runs/{rid}/rerun", json={"start": "analyze"}, headers=hd).status_code == 409
    assert _run(client, ctx, rid)["review_state"] == "exported"


def test_delivery_only_after_approval_and_only_to_connected_tools(client: TestClient, monkeypatch, db_session: Session) -> None:
    ReviewHarness(monkeypatch)
    sent: List[Dict[str, Any]] = []

    async def fake_post(url, payload):
        sent.append({"url": url, "payload": payload})
        return 200

    monkeypatch.setattr(run_report, "_post", fake_post)
    ctx = _setup(client, email="deliver@example.com")
    hd = ctx["headers"]
    run = _start(client, ctx)
    rid = run["id"]
    client.post(f"/api/runs/{rid}/review", json={"action": "keep_pending"}, headers=hd)

    res = client.post(
        f"/api/projects/{ctx['pid']}/connectors/slack/connect",
        json={"values": {"webhook_url": "https://hooks.slack.com/services/T000/B000/XYZ123456"}},
        headers=hd,
    )
    assert res.status_code == 200, res.text
    report = client.get(f"/api/runs/{rid}/report", headers=hd).json()
    assert report["deliver_to"] == ["slack"]

    res = client.post(f"/api/runs/{rid}/deliver/slack", headers=hd)
    assert res.status_code == 409 and "Approve the report" in res.json()["detail"]
    assert sent == []

    assert client.patch(f"/api/runs/{rid}/report", json={"approve": True}, headers=hd).json()["review_state"] == "approved"
    assert client.post(f"/api/runs/{rid}/deliver/notion", headers=hd).status_code == 422
    assert client.post(f"/api/runs/{rid}/deliver/telegram", headers=hd).status_code == 422
    res = client.post(f"/api/runs/{rid}/deliver/slack", headers=hd)
    assert res.status_code == 200, res.text
    assert sent[0]["url"].startswith("https://hooks.slack.com/") and "research brief" in sent[0]["payload"]["text"]

    # Any later decision change withdraws the approval, so nothing unreviewed can be sent.
    first = run["findings"][0]
    client.patch(f"/api/findings/{first['id']}", json={"decision": "dropped"}, headers=hd)
    assert client.post(f"/api/runs/{rid}/deliver/slack", headers=hd).status_code == 409
    assert len(sent) == 1


def test_history_compare_soft_delete_restore_and_filters(client: TestClient, monkeypatch, db_session: Session) -> None:
    ReviewHarness(monkeypatch)
    ctx = _setup(client, email="history@example.com")
    hd = ctx["headers"]
    a = _start(client, ctx)
    b = _start(client, ctx)

    # Make run B differ from A: one changed, one removed, one new finding in Market.
    market_b = db_session.scalars(select(Finding).where(Finding.run_id == b["id"], Finding.section == "market").order_by(Finding.id)).all()
    market_b[0].claim = "Market: notes take hours each week"
    db_session.delete(market_b[1])
    db_session.add(Finding(run_id=b["id"], section="market", claim="Clinics are starting to budget for AI scribes in 2026", verified="unverified"))
    db_session.commit()

    res = client.get(f"/api/projects/{ctx['pid']}/runs/compare?a={a['id']}&b={b['id']}", headers=hd)
    assert res.status_code == 200, res.text
    market = res.json()["sections"]["market"]
    assert [x["text"] for x in market["new"]] == ["Clinics are starting to budget for AI scribes in 2026"]
    assert [x["text"] for x in market["removed"]] == ["Market: market grows"]
    assert len(market["changed"]) == 1 and market["changed"][0]["after"]["text"] == "Market: notes take hours each week"
    assert market["same"] == 1
    assert res.json()["sections"]["risks"] == {"new": [], "removed": [], "changed": [], "same": 3}

    # Rename, pin, filter, search.
    client.patch(f"/api/runs/{a['id']}", json={"title": "Before pivot", "pinned": True}, headers=hd)
    rows = client.get(f"/api/projects/{ctx['pid']}/runs", headers=hd).json()
    assert [r["title"] for r in rows] == ["Before pivot", "Analysis #2"]  # pinned first
    assert [r["title"] for r in client.get(f"/api/projects/{ctx['pid']}/runs?q=pivot", headers=hd).json()] == ["Before pivot"]
    assert len(client.get(f"/api/projects/{ctx['pid']}/runs?status=not_started", headers=hd).json()) == 2
    assert client.get(f"/api/projects/{ctx['pid']}/runs?status=exported", headers=hd).json() == []

    # Soft delete → bin → restore; older than 30 days is gone for good.
    assert client.delete(f"/api/runs/{b['id']}", headers=hd).status_code == 200
    assert client.get(f"/api/runs/{b['id']}", headers=hd).status_code == 404
    assert [r["id"] for r in client.get(f"/api/projects/{ctx['pid']}/runs?deleted=true", headers=hd).json()] == [b["id"]]
    assert client.post(f"/api/runs/{b['id']}/restore", headers=hd).status_code == 200
    assert client.get(f"/api/runs/{b['id']}", headers=hd).status_code == 200
    client.delete(f"/api/runs/{b['id']}", headers=hd)
    db_session.get(Run, b["id"]).deleted_at = now() - timedelta(days=31)
    db_session.commit()
    assert client.post(f"/api/runs/{b['id']}/restore", headers=hd).status_code == 410


def test_account_export_and_delete(client: TestClient, monkeypatch, db_session: Session) -> None:
    ReviewHarness(monkeypatch)
    ctx = _setup(client, email="export@example.com")
    hd = ctx["headers"]
    run = _start(client, ctx)
    client.post(f"/api/projects/{ctx['pid']}/connectors/notion/connect", json={"values": {"token": "secret_supersecret1234"}}, headers=hd)
    client.post("/api/knowledge/memories", json={"content": "We sell to solo therapists first.", "kind": "decision"}, headers={**hd, "X-Project-Id": str(ctx["pid"])})
    client.post(f"/api/runs/{run['id']}/review", json={"action": "approve_verified"}, headers=hd)

    res = client.get("/api/account/export", headers=hd)
    assert res.status_code == 200 and "attachment" in res.headers["content-disposition"]
    assert "secret_supersecret1234" not in res.text
    data = res.json()
    assert data["user"]["email"] == "export@example.com" and "hashed_password" not in json.dumps(data["user"])
    proj = data["projects"][0]
    assert {e["field"] for e in proj["profile"]} >= {"product", "region"}
    assert proj["runs"][0]["findings"] and any(e["type"] == "bulk_decision" for e in proj["runs"][0]["events"])
    assert proj["connectors"][0]["type"] == "notion" and proj["connectors"][0]["credential_hint"].endswith("1234")
    assert any(m["content"] == "We sell to solo therapists first." for m in data["memories"])

    assert client.request("DELETE", "/api/account", json={"password": "wrong", "confirm": "DELETE"}, headers=hd).status_code == 403
    assert client.request("DELETE", "/api/account", json={"password": "StrongPass123!", "confirm": "nope"}, headers=hd).status_code == 422
    res = client.request("DELETE", "/api/account", json={"password": "StrongPass123!", "confirm": "DELETE"}, headers=hd)
    assert res.status_code == 200
    db_session.expire_all()
    assert db_session.scalar(select(User).where(User.email == "export@example.com")) is None
    assert db_session.scalars(select(Project).where(Project.id == ctx["pid"])).first() is None
    assert db_session.scalars(select(Run).where(Run.id == run["id"])).first() is None
    assert db_session.scalars(select(ProjectConnector)).first() is None
    assert db_session.scalars(select(Memory).where(Memory.project_id == ctx["pid"])).first() is None


def test_compare_matches_reworded_findings_that_cite_the_same_page() -> None:
    """Live finding: two runs word the same fact differently; the same cited page is strong evidence of a match."""
    from app.services.run_compare import MATCH, _score

    a = {"text": "Therapists spend up to ten hours weekly on notes", "name": "", "source_url": "https://s.example/a"}
    b = {"text": "Clinicians lose about ten hours each week to paperwork", "name": "", "source_url": "https://s.example/a"}
    other = {**b, "source_url": "https://elsewhere.example"}
    assert _score(a, b) >= MATCH > _score(a, other)
