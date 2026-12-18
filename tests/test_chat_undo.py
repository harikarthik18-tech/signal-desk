"""Tests for chatbot Undo across welcome intake and run message conversations."""

from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.knowledge import Memory
from app.services import intake as intake_service
from tests.conftest import register_user
from tests.test_pipeline import Harness, _setup, _start


def _no_llm(monkeypatch):
    async def fake(system_prompt, user_prompt, settings):
        return None

    monkeypatch.setattr(intake_service, "_llm_json", fake)


def test_intake_undo_reverts_step_and_keeps_memory(client: TestClient, db_session: Session, monkeypatch) -> None:
    _no_llm(monkeypatch)
    hd = register_user(client, "undo_intake@example.com")
    pid = client.post("/api/projects", json={}, headers=hd).json()["id"]

    init = client.get(f"/api/projects/{pid}/intake", headers=hd)
    assert init.status_code == 200
    assert init.json()["can_undo"] is False

    # Step 1: answer idea (sets project name & profile fields)
    after_idea = client.post(
        f"/api/projects/{pid}/intake",
        json={"message": "We are building a product called AcmeFlow, invoicing software for freelancers in India."},
        headers=hd,
    )
    assert after_idea.status_code == 200
    body = after_idea.json()
    assert body["can_undo"] is True
    assert body["step"] != "idea"

    # Undo step 1 -> removes the previous conversation turns while remembering the conversation memory
    undone = client.post(f"/api/projects/{pid}/intake/undo", headers=hd)
    assert undone.status_code == 200
    u_body = undone.json()
    assert u_body["step"] == "idea"
    assert u_body["can_undo"] is False
    assert all(m["role"] != "user" for m in u_body["transcript"])

    profile = {r["field"]: r["value"] for r in client.get(f"/api/projects/{pid}/profile", headers=hd).json()}
    assert profile["startup_name"] == "AcmeFlow"
    assert "invoicing software" in profile["idea"]
    mem = db_session.scalar(select(Memory).where(Memory.project_id == pid))
    assert mem is not None and "AcmeFlow" in mem.content


def test_intake_undo_rewinds_legacy_transcript_index(client: TestClient, monkeypatch) -> None:
    _no_llm(monkeypatch)
    hd = register_user(client, "undo_legacy@example.com")
    pid = client.post("/api/projects", json={}, headers=hd).json()["id"]

    # Step 1 & Step 2
    s1 = client.post(
        f"/api/projects/{pid}/intake",
        json={"message": "We are building NovaPay, invoicing software for freelancers in India."},
        headers=hd,
    ).json()
    first_user_idx = next(i for i, m in enumerate(s1["transcript"]) if m["role"] == "user")
    s2 = client.post(f"/api/projects/{pid}/intake", json={"skip": True}, headers=hd).json()
    assert len(s2["transcript"]) > len(s1["transcript"])

    # Rewind all the way back to before the first user turn
    rewound = client.post(
        f"/api/projects/{pid}/intake/undo",
        json={"transcript_index": first_user_idx},
        headers=hd,
    )
    assert rewound.status_code == 200
    body = rewound.json()
    assert body["step"] == "idea"
    assert all(m["role"] != "user" for m in body["transcript"])


def test_intake_handles_greetings_and_probes_core_project(client: TestClient, monkeypatch) -> None:
    _no_llm(monkeypatch)
    hd = register_user(client, "natural_chat@example.com")
    pid = client.post("/api/projects", json={}, headers=hd).json()["id"]
    client.get(f"/api/projects/{pid}/intake", headers=hd)

    # Casual greeting must not be stored as the startup idea
    hi = client.post(f"/api/projects/{pid}/intake", json={"message": "Hi"}, headers=hd)
    assert hi.status_code == 200
    assert hi.json()["step"] == "idea"
    assert "problem" in hi.json()["question"]["text"].lower()

    # Vague fragment probes for core user/problem WITH clickable chips, then combines both answers
    vague = client.post(f"/api/projects/{pid}/intake", json={"message": "an invoicing app"}, headers=hd)
    assert vague.status_code == 200
    assert vague.json()["step"] == "idea"
    assert len(vague.json()["question"]["chips"]) >= 2

    # Help me button works on idea & name steps and supplies clickable suggestions
    helped = client.post(f"/api/projects/{pid}/intake", json={"help": True}, headers=hd)
    assert helped.status_code == 200
    assert helped.json()["step"] == "idea"
    assert len(helped.json()["question"]["chips"]) >= 2

    detail = client.post(
        f"/api/projects/{pid}/intake",
        json={"message": "for freelance designers who struggle with late client payments"},
        headers=hd,
    )
    assert detail.status_code == 200
    assert detail.json()["step"] != "idea"
    profile = {r["field"]: r["value"] for r in client.get(f"/api/projects/{pid}/profile", headers=hd).json()}
    assert "an invoicing app" in profile["idea"]
    assert "freelance designers" in profile["idea"]

    name_help = client.post(f"/api/projects/{pid}/intake", json={"help": True}, headers=hd)
    assert name_help.status_code == 200
    assert len(name_help.json()["question"]["chips"]) >= 2


def test_question_matches_step_rejects_mismatched_question() -> None:
    assert not intake_service._question_matches_step(
        "role", "Which type of schools in India will you target first—K-12, colleges, or specific districts?"
    )
    assert intake_service._question_matches_step("role", "What is your role on the team?")
    assert not intake_service._question_matches_step("stage", "Do you charge monthly or yearly?")
    assert intake_service._question_matches_step("stage", "What stage are you at right now?")


def test_off_topic_or_suggest_stays_on_step_without_saving_garbage(client: TestClient, monkeypatch) -> None:
    _no_llm(monkeypatch)
    hd = register_user(client, "clarify_step@example.com")
    pid = client.post("/api/projects", json={}, headers=hd).json()["id"]
    client.get(f"/api/projects/{pid}/intake", headers=hd)

    # Set up project to reach stage/role step
    v1 = client.post(
        f"/api/projects/{pid}/intake",
        json={"message": "We are building a product called StudyMate for college students in India."},
        headers=hd,
    ).json()
    assert v1["step"] == "team"

    # Asking "suggest me" or typing an unrelated answer must NOT advance or store garbage
    clarify = client.post(f"/api/projects/{pid}/intake", json={"message": "suggest me"}, headers=hd)
    assert clarify.status_code == 200
    assert clarify.json()["step"] == "team"

    # Advance past team -> stage, then send unrelated "apples" and "why do you need this?"
    v2 = client.post(f"/api/projects/{pid}/intake", json={"chip": "Just me"}, headers=hd).json()
    assert v2["step"] == "stage"

    off = client.post(f"/api/projects/{pid}/intake", json={"message": "suggest me"}, headers=hd).json()
    assert off["step"] == "stage"
    off2 = client.post(f"/api/projects/{pid}/intake", json={"message": "bananas"}, headers=hd).json()
    assert off2["step"] == "stage"

    profile = {r["field"]: r["value"] for r in client.get(f"/api/projects/{pid}/profile", headers=hd).json()}
    assert profile["stage"] is None
    assert profile["company_size_band"] == "Just me"


def test_run_message_undo_deletes_turn(client: TestClient, monkeypatch) -> None:
    Harness(monkeypatch)
    ctx = _setup(client)
    run = _start(client, ctx)
    rid, hd = run["id"], ctx["headers"]

    sent = client.post(
        f"/api/runs/{rid}/messages",
        json={"content": "How many hours do therapists lose?"},
        headers=hd,
    )
    assert sent.status_code == 200
    msgs = sent.json()["messages"]
    assert len(msgs) >= 2
    user_msg_id = next(m["id"] for m in msgs if m["role"] == "user")

    undone = client.delete(f"/api/runs/{rid}/messages/{user_msg_id}", headers=hd)
    assert undone.status_code == 200
    assert undone.json()["messages"] == []
