"""Off-topic questions (tokens, connectors, personal details) are answered and the current step is re-asked."""

import json

from fastapi.testclient import TestClient

from app.models.project import Project
from app.services import intake as intake_service
from tests.conftest import register_user


def test_legacy_wave_emoji_stripped_from_stored_transcript() -> None:
    project = Project(
        name="Legacy",
        user_id=1,
        intake_state=json.dumps(
            {
                "step": "idea",
                "transcript": [
                    {"role": "assistant", "text": "Hi Ada! 👋 What are you building?", "kind": "question"},
                    {"role": "user", "text": "an app 👋 for greetings"},
                ],
                "history": [
                    {
                        "transcript": [
                            {"role": "assistant", "text": "Hi Ada! 👋 What are you building?", "kind": "question"}
                        ]
                    }
                ],
            }
        ),
    )
    state = intake_service.load_state(project)
    assert state["transcript"][0]["text"] == "Hi Ada! What are you building?"
    # User-authored text is left untouched.
    assert state["transcript"][1]["text"] == "an app 👋 for greetings"
    assert state["history"][0]["transcript"][0]["text"] == "Hi Ada! What are you building?"


def _no_llm(monkeypatch) -> None:
    async def fake(*args, **kwargs):
        return None

    monkeypatch.setattr(intake_service, "_llm_json", fake)
    monkeypatch.setattr(intake_service, "_converse_json", fake)


def _project(client: TestClient, headers) -> int:
    return client.post("/api/projects", json={}, headers=headers).json()["id"]


def _ask(client: TestClient, pid: int, headers, message: str) -> dict:
    res = client.post(f"/api/projects/{pid}/intake", json={"message": message}, headers=headers)
    assert res.status_code == 200, res.text
    return res.json()


def test_offtopic_idea_question_is_answered_and_idea_reasked(client: TestClient, monkeypatch) -> None:
    _no_llm(monkeypatch)
    headers = register_user(client, "offtopic_idea@example.com", full_name="Hari K")
    pid = _project(client, headers)
    client.get(f"/api/projects/{pid}/intake", headers=headers)

    for message in ("i need the telegram token", "i need my telegram token"):
        body = _ask(client, pid, headers, message)
        assert body["step"] == "idea"
        assert body["progress"]["current"] == 1
        assistant_texts = [m["text"] for m in body["transcript"] if m["role"] == "assistant"]
        assert "botfather" in assistant_texts[-2].lower()  # answered with real guidance
        assert "what are you building" in assistant_texts[-1].lower()  # re-asks the idea

    profile = {r["field"]: r["value"] for r in client.get(f"/api/projects/{pid}/profile", headers=headers).json()}
    assert profile.get("idea") is None
    assert profile.get("product") is None
    assert client.get(f"/api/projects/{pid}", headers=headers).json()["name"] == "Untitled project"

    # A real idea still advances the intake afterwards.
    after = _ask(client, pid, headers, "We are building AcmeFlow, invoicing software for freelancers in India.")
    assert after["step"] != "idea"
    profile = {r["field"]: r["value"] for r in client.get(f"/api/projects/{pid}/profile", headers=headers).json()}
    assert "invoicing software" in profile["idea"]


def test_offtopic_personal_details_question_reasks_idea(client: TestClient, monkeypatch) -> None:
    _no_llm(monkeypatch)
    headers = register_user(client, "offtopic_personal@example.com", full_name="Hari K")
    pid = _project(client, headers)
    client.get(f"/api/projects/{pid}/intake", headers=headers)

    body = _ask(client, pid, headers, "what personal details do you collect and why?")
    assert body["step"] == "idea"
    texts = [m["text"] for m in body["transcript"]]
    assert any("What I know" in t for t in texts)
    assert "what are you building" in texts[-1].lower()


def test_offtopic_at_team_step_answers_and_reasks_team(client: TestClient, monkeypatch) -> None:
    _no_llm(monkeypatch)
    headers = register_user(client, "offtopic_team@example.com", full_name="Hari K")
    pid = _project(client, headers)
    client.get(f"/api/projects/{pid}/intake", headers=headers)

    first = _ask(client, pid, headers, "We are building a product called StudyMate for college students in India.")
    assert first["step"] == "team"

    off = _ask(client, pid, headers, "i need the telegram token")
    assert off["step"] == "team"
    texts = [m["text"] for m in off["transcript"]]
    assert "botfather" in texts[-2].lower()
    assert "how many people" in texts[-1].lower()

    profile = {r["field"]: r["value"] for r in client.get(f"/api/projects/{pid}/profile", headers=headers).json()}
    assert profile.get("company_size_band") is None
    assert profile.get("employee_count") is None


def test_offtopic_uses_model_reply_when_available(client: TestClient, monkeypatch) -> None:
    calls: list = []

    async def no_llm(*args, **kwargs):
        return None

    async def fake_converse(system_prompt: str, user_prompt: str, settings):
        calls.append(user_prompt)
        return {"reply": "Use @BotFather to create a Telegram bot, then add the token under Connectors → Telegram."}

    monkeypatch.setattr(intake_service, "_llm_json", no_llm)
    monkeypatch.setattr(intake_service, "_converse_json", fake_converse)
    headers = register_user(client, "offtopic_llm@example.com", full_name="Hari K")
    pid = _project(client, headers)
    client.get(f"/api/projects/{pid}/intake", headers=headers)

    body = _ask(client, pid, headers, "where do i get a telegram bot token?")
    assert body["step"] == "idea"
    texts = [m["text"] for m in body["transcript"]]
    assert "Use @BotFather to create a Telegram bot, then add the token under Connectors → Telegram." in texts
    assert "what are you building" in texts[-1].lower()
    assert calls and "<founder_message>" in calls[0]
