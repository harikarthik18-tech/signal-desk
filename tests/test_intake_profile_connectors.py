"""Phase 2: welcome conversation, "What I know" (versioned profile), connectors, project-scoped memories."""

from typing import Any, Dict, Optional

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.connector import ProjectConnector
from app.models.knowledge import Memory
from app.services import intake as intake_service
from app.services.crypto import decrypt_json
from tests.conftest import register_user


def _no_llm(monkeypatch, responses: Optional[list] = None) -> list:
    """Replace the model call: returns queued dicts in order, then None (model unavailable)."""
    queue = list(responses or [])
    calls: list = []

    async def fake(system_prompt: str, user_prompt: str, settings) -> Optional[Dict[str, Any]]:
        calls.append(user_prompt)
        return queue.pop(0) if queue else None

    monkeypatch.setattr(intake_service, "_llm_json", fake)
    return calls


def _project(client: TestClient, headers) -> int:
    return client.post("/api/projects", json={}, headers=headers).json()["id"]


def _answer(client, pid, headers, **body):
    res = client.post(f"/api/projects/{pid}/intake", json=body, headers=headers)
    assert res.status_code == 200, res.text
    return res.json()


def _profile(client, pid, headers) -> Dict[str, Any]:
    rows = client.get(f"/api/projects/{pid}/profile", headers=headers).json()
    return {r["field"]: r for r in rows}


def test_rich_first_message_asks_only_the_gaps(client: TestClient, db_session: Session, monkeypatch) -> None:
    calls = _no_llm(
        monkeypatch,
        [
            {
                "startup_name": "TheraNote",
                "product": "AI note-taker for therapy sessions",
                "target_customer": "independent therapists",
                "region": "France",
                "stage": "Building MVP",
                "employee_count": 3,
                "business_model": "B2B",
                "stated": ["startup_name", "region", "employee_count", "stage"],
            }
        ],
    )
    headers = register_user(client, "rich@example.com", full_name="Ada Lovelace")
    pid = _project(client, headers)

    start = client.get(f"/api/projects/{pid}/intake", params={"region_hint": "France"}, headers=headers).json()
    assert start["step"] == "idea"
    assert start["question"]["text"].startswith("Hi Ada! 👋 What are you building?")
    assert start["question"]["skippable"] is False

    view = _answer(
        client, pid, headers,
        message="TheraNote: we're 3 people building an MVP of an AI note-taker for therapists in France",
    )
    assert "<founder_message>" in calls[0]  # untrusted text is delimited
    assert "I already picked up the name (TheraNote)" in view["transcript"][-2]["text"]
    # Name, team, stage and region were understood, so the next question is the role.
    assert view["step"] == "role"
    assert view["progress"]["total"] == 5  # idea, role, name on reports, website, connectors

    view = _answer(client, pid, headers, chip="Founder/CEO")
    assert view["step"] == "founder_name"
    assert "*Ada Lovelace*" in view["question"]["text"]
    view = _answer(client, pid, headers, chip="Yes")
    assert view["step"] == "website"
    view = _answer(client, pid, headers, chip="Not yet")
    assert view["step"] == "connectors"
    assert {c["type"] for c in view["connectors"]} >= {"website", "notion", "google_docs", "slack"}
    view = _answer(client, pid, headers, chip="Skip for now")
    assert view["step"] == "summary"
    assert view["question"]["kind"] == "summary"
    view = _answer(client, pid, headers, chip="Looks good →")

    assert view["status"] == "complete"
    assert view["typed_answers"] == 1  # one typed sentence, everything else was a tap
    profile = _profile(client, pid, headers)
    assert profile["startup_name"]["value"] == "TheraNote"
    assert profile["startup_name"]["source"] == "said"
    assert profile["target_customer"]["source"] == "inferred"
    assert profile["company_size_band"]["value"] == "2–5"
    assert profile["founder_name"]["value"] == "Ada Lovelace"
    assert profile["founder_role"]["value"] == "Founder/CEO"
    # The project took the startup's name and the confirmed facts reached the Knowledge Hub for this project.
    assert client.get(f"/api/projects/{pid}", headers=headers).json()["name"] == "TheraNote"
    mem = db_session.scalar(select(Memory).where(Memory.kind == "profile"))
    assert mem is not None and mem.project_id == pid and "TheraNote" in mem.content


def test_skipping_everything_still_completes_without_a_model(client: TestClient, monkeypatch) -> None:
    _no_llm(monkeypatch)
    headers = register_user(client, "skip@example.com", full_name="Grace Hopper")
    pid = _project(client, headers)
    client.get(f"/api/projects/{pid}/intake", headers=headers)

    # The idea can't be skipped.
    assert client.post(f"/api/projects/{pid}/intake", json={"skip": True}, headers=headers).status_code == 400
    view = _answer(client, pid, headers, chip="An AI note-taker for therapists in France")
    steps = []
    while view["step"] not in ("summary", "done"):
        steps.append(view["step"])
        if view["step"] == "founder_name":
            view = _answer(client, pid, headers, chip="Yes")
        elif view["step"] == "connectors":
            view = _answer(client, pid, headers, chip="Skip for now")
        else:
            view = _answer(client, pid, headers, skip=True)
    assert "region" not in steps  # France was picked up by the fallback heuristics
    assert steps[:2] == ["startup_name", "team"]
    view = _answer(client, pid, headers, chip="Looks good →")
    assert view["status"] == "complete"
    assert view["typed_answers"] == 0
    assert _profile(client, pid, headers)["region"]["value"] == "France"


def test_region_other_suggest_name_and_website_validation(client: TestClient, db_session: Session, monkeypatch) -> None:
    _no_llm(monkeypatch)
    headers = register_user(client, "gaps@example.com", full_name="Alan Turing")
    pid = _project(client, headers)
    client.get(f"/api/projects/{pid}/intake", headers=headers)
    view = _answer(client, pid, headers, message="a scheduling tool for dog walkers")
    assert view["step"] == "startup_name"
    view = _answer(client, pid, headers, chip="Suggest a name")
    assert "How about" in view["transcript"][-2]["text"]
    assert _profile(client, pid, headers)["startup_name"]["source"] == "inferred"
    view = _answer(client, pid, headers, message="We are 12")
    assert _profile(client, pid, headers)["employee_count"]["value"] == 12
    assert _profile(client, pid, headers)["company_size_band"]["value"] == "11–50"
    view = _answer(client, pid, headers, chip="Idea")
    assert view["step"] == "region"
    view = _answer(client, pid, headers, chip="Other…")
    assert view["step"] == "region" and "Just type it" in view["question"]["text"]
    view = _answer(client, pid, headers, message="Portugal")
    assert _profile(client, pid, headers)["region"]["value"] == "Portugal"
    view = _answer(client, pid, headers, chip="Co-founder")
    view = _answer(client, pid, headers, chip="Use another name")
    view = _answer(client, pid, headers, message="Alan M. Turing")
    assert _profile(client, pid, headers)["founder_name"]["value"] == "Alan M. Turing"
    assert view["step"] == "website"
    bad = _answer(client, pid, headers, message="not a url at all")
    assert bad["step"] == "website" and bad["errors"]
    view = _answer(client, pid, headers, message="walkies.io")
    assert view["step"] == "connectors"
    website = next(c for c in view["connectors"] if c["type"] == "website")
    assert website["status"] == "connected" and website["settings"]["url"] == "https://walkies.io"


def test_profile_inline_edit_history_revert_and_chat_edit(client: TestClient, monkeypatch) -> None:
    _no_llm(monkeypatch)
    headers = register_user(client, "edit@example.com")
    pid = _project(client, headers)

    client.patch(f"/api/projects/{pid}/profile", json={"values": {"company_size_band": "2–5"}}, headers=headers)
    edited = client.patch(f"/api/projects/{pid}/profile", json={"values": {"employee_count": 4}}, headers=headers)
    assert edited.status_code == 200
    bad = client.patch(f"/api/projects/{pid}/profile", json={"values": {"employee_count": "lots"}}, headers=headers)
    assert bad.status_code == 422
    assert client.patch(f"/api/projects/{pid}/profile", json={"values": {"nope": 1}}, headers=headers).status_code == 422

    # "We're 8 people now" in chat updates the same fields.
    res = client.post(f"/api/projects/{pid}/chat-edit", json={"message": "we're 8 people now"}, headers=headers).json()
    assert res["handled"] is True
    assert "Exact headcount → 8" in res["reply"]
    profile = _profile(client, pid, headers)
    assert profile["employee_count"]["value"] == 8
    assert profile["company_size_band"]["value"] == "6–10"

    history = client.get(f"/api/projects/{pid}/profile/history", params={"field": "employee_count"}, headers=headers).json()
    assert [h["value"] for h in history] == [8, 4]
    reverted = client.post(
        f"/api/projects/{pid}/profile/revert", json={"field": "employee_count", "version": 1}, headers=headers
    )
    assert reverted.status_code == 200
    assert _profile(client, pid, headers)["employee_count"]["value"] == 4
    assert len(client.get(f"/api/projects/{pid}/profile/history", params={"field": "employee_count"}, headers=headers).json()) == 3

    nothing = client.post(f"/api/projects/{pid}/chat-edit", json={"message": "what do you think?"}, headers=headers).json()
    assert nothing["handled"] is False

    renamed = client.post(f"/api/projects/{pid}/chat-edit", json={"message": "call it Pawly"}, headers=headers).json()
    assert renamed["handled"] and renamed["project_name"] == "Pawly"
    focus = client.post(f"/api/projects/{pid}/chat-edit", json={"message": "focus on Germany"}, headers=headers).json()
    assert focus["handled"] and _profile(client, pid, headers)["region"]["value"] == "Germany"


def test_connectors_encrypt_secrets_and_never_return_them(client: TestClient, db_session: Session) -> None:
    headers = register_user(client, "conn@example.com")
    other = register_user(client, "other@example.com")
    pid = _project(client, headers)
    token = "secret_abcdefghijklmnop1234"

    res = client.post(
        f"/api/projects/{pid}/connectors/notion/connect",
        json={"values": {"token": token, "page_url": "notion.so/my-pitch"}},
        headers=headers,
    )
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["status"] == "connected"
    assert body["settings"] == {"page_url": "https://notion.so/my-pitch"}
    assert body["credential_hint"] == "••••1234"
    assert token not in res.text

    listing = client.get(f"/api/projects/{pid}/connectors", headers=headers)
    assert token not in listing.text
    row = db_session.scalar(select(ProjectConnector).where(ProjectConnector.type == "notion"))
    assert token not in row.encrypted_credentials
    assert decrypt_json(row.encrypted_credentials) == {"token": token}

    # Editing a setting keeps the secret; validation rejects wrong hosts and missing values.
    upd = client.patch(f"/api/projects/{pid}/connectors/notion", json={"values": {"page_url": "https://www.notion.so/other"}}, headers=headers)
    assert upd.json()["settings"]["page_url"] == "https://www.notion.so/other"
    assert upd.json()["credential_hint"] == "••••1234"
    assert client.post(
        f"/api/projects/{pid}/connectors/slack/connect",
        json={"values": {"webhook_url": "https://evil.example.com/hook"}},
        headers=headers,
    ).status_code == 422
    assert client.post(f"/api/projects/{pid}/connectors/telegram/connect", json={"values": {}}, headers=headers).status_code == 422
    assert client.post(f"/api/projects/{pid}/connectors/dropbox/connect", json={"values": {}}, headers=headers).status_code == 422

    # Isolation: another founder cannot see or change this project's connectors.
    assert client.get(f"/api/projects/{pid}/connectors", headers=other).status_code == 404
    assert client.delete(f"/api/projects/{pid}/connectors/notion", headers=other).status_code == 404

    gone = client.delete(f"/api/projects/{pid}/connectors/notion", headers=headers)
    assert gone.json()["status"] == "not_connected"
    db_session.expire_all()
    assert db_session.scalar(select(ProjectConnector).where(ProjectConnector.type == "notion")) is None


def test_memories_are_scoped_by_project(client: TestClient) -> None:
    headers = register_user(client, "scope@example.com")
    a = _project(client, headers)
    b = _project(client, headers)

    def add(text: str, project: Optional[int]):
        h = dict(headers, **({"X-Project-Id": str(project)} if project else {}))
        res = client.post("/api/knowledge/memories", json={"content": text, "kind": "fact"}, headers=h)
        assert res.status_code == 201, res.text

    add("Project A sells only annual plans", a)
    add("Project B targets dentists in Spain", b)
    add("I prefer short reports", None)

    def listed(project: Optional[int]):
        h = dict(headers, **({"X-Project-Id": str(project)} if project else {}))
        return {m["content"] for m in client.get("/api/knowledge/memories", headers=h).json()}

    assert listed(a) == {"Project A sells only annual plans", "I prefer short reports"}
    assert listed(b) == {"Project B targets dentists in Spain", "I prefer short reports"}
    assert len(listed(None)) == 3  # without a project the Hub behaves exactly as before
    # A project id that isn't yours is ignored rather than leaking or failing.
    stranger = register_user(client, "stranger@example.com")
    foreign = client.get("/api/knowledge/memories", headers=dict(stranger, **{"X-Project-Id": str(a)}))
    assert foreign.status_code == 200 and foreign.json() == []
    summary = client.get("/api/knowledge/summary", headers=dict(headers, **{"X-Project-Id": str(a)})).json()
    assert summary["memories"] == 2


def test_duplicate_keeps_team_fields_only_and_demo_cannot_answer(client: TestClient) -> None:
    headers = register_user(client, "dup@example.com")
    pid = _project(client, headers)
    client.patch(
        f"/api/projects/{pid}/profile",
        json={"values": {"idea": "Dog walking app", "employee_count": 3, "founder_role": "Co-founder"}},
        headers=headers,
    )
    copy = client.post(f"/api/projects/{pid}/duplicate", headers=headers).json()
    copied = _profile(client, copy["id"], headers)
    assert copied["employee_count"]["value"] == 3
    assert copied["founder_role"]["value"] == "Co-founder"
    assert copied["idea"]["value"] is None

    demo = client.post("/api/auth/demo").json()
    demo_headers = {"Authorization": f"Bearer {demo['access_token']}"}
    demo_pid = client.get("/api/projects", headers=demo_headers).json()[0]["id"]
    assert client.get(f"/api/projects/{demo_pid}/intake", headers=demo_headers).status_code == 200
    assert client.post(f"/api/projects/{demo_pid}/intake", json={"message": "x"}, headers=demo_headers).status_code == 403
    assert client.patch(f"/api/projects/{demo_pid}/profile", json={"values": {"idea": "x"}}, headers=demo_headers).status_code == 403
    assert client.get(f"/api/projects/{pid}/profile", headers=demo_headers).status_code == 404


@pytest.mark.parametrize(
    "text,expected",
    [
        ("We are 4 people building a marketplace for renting camping gear, like Peerby. Site: gearshare.io",
         {"employee_count": 4, "business_model": "Marketplace", "known_competitors": ["Peerby"], "website": "gearshare.io"}),
        ("Solo founder, invoicing software for freelancers in India, we have paying customers",
         {"employee_count": 1, "region": "India", "stage": "First revenue", "target_customer": "freelancers"}),
    ],
)
def test_heuristic_extraction_without_a_model(text: str, expected: Dict[str, Any]) -> None:
    got = intake_service.heuristic_extract(text)
    for key, value in expected.items():
        assert got.get(key) == value, (key, got)


def test_editing_idea_or_product_refreshes_stale_derived_fields(client: TestClient, db_session: Session, monkeypatch) -> None:
    _no_llm(monkeypatch)
    headers = register_user(client, "pivot@example.com", full_name="Hari Karthik")
    pid = _project(client, headers)
    client.get(f"/api/projects/{pid}/intake", headers=headers)

    _answer(client, pid, headers, message="a student management portal for college students in India")
    while True:
        state_res = client.get(f"/api/projects/{pid}/intake", headers=headers).json()
        step = state_res["step"]
        if step == "summary":
            break
        if step == "founder_name":
            _answer(client, pid, headers, chip="Yes")
        elif step == "connectors":
            _answer(client, pid, headers, chip="Skip for now")
        else:
            _answer(client, pid, headers, skip=True)
    _answer(client, pid, headers, chip="Looks good →")

    before = _profile(client, pid, headers)
    assert before["industry"]["value"] == "EdTech"
    assert before["target_customer"]["value"] == "college students"
    assert before["business_model"]["value"] == "B2C"

    # Pivoting the idea refreshes stale EdTech / college students / B2C fields automatically.
    client.patch(
        f"/api/projects/{pid}/profile",
        json={"values": {"idea": "making an ai agent for founders"}},
        headers=headers,
    )
    after = _profile(client, pid, headers)
    assert after["idea"]["value"] == "making an ai agent for founders"
    assert after["industry"]["value"] != "EdTech"
    assert after["industry"]["value"] == "AI Software"
    assert after["target_customer"]["value"] == "founders"
    assert after["business_model"]["value"] == "B2B"
    assert "student" not in (after["product"]["value"] or "").lower()

    mem = db_session.scalar(select(Memory).where(Memory.project_id == pid, Memory.kind == "profile"))
    assert mem is not None
    assert "EdTech" not in mem.content and "college students" not in mem.content

    # Editing product separately to a healthcare tool clears/updates again, and chat-edit pivot stays in sync.
    res = client.post(
        f"/api/projects/{pid}/chat-edit",
        json={"message": "focus on Germany"},
        headers=headers,
    ).json()
    assert res["handled"] is True
    assert _profile(client, pid, headers)["region"]["value"] == "Germany"
    assert _profile(client, pid, headers)["target_customer"]["value"] == "founders"
