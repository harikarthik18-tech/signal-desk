from fastapi.testclient import TestClient


def test_register_login_and_me(client: TestClient) -> None:
    reg_res = client.post(
        "/api/auth/register",
        json={
            "email": "Founder@Example.com",
            "password": "SuperSecurePassword1!",
            "full_name": "Ada Lovelace",
        },
    )
    assert reg_res.status_code == 201
    reg_data = reg_res.json()
    assert reg_data["token_type"] == "bearer"
    assert reg_data["access_token"]
    assert reg_data["user"]["email"] == "founder@example.com"
    assert reg_data["user"]["full_name"] == "Ada Lovelace"

    # Duplicate email returns 409
    dup_res = client.post(
        "/api/auth/register",
        json={
            "email": "founder@example.com",
            "password": "AnotherPassword1!",
        },
    )
    assert dup_res.status_code == 409

    # Login with valid credentials succeeds
    login_res = client.post(
        "/api/auth/login",
        json={
            "email": "founder@example.com",
            "password": "SuperSecurePassword1!",
        },
    )
    assert login_res.status_code == 200
    token = login_res.json()["access_token"]

    # /me returns the authenticated user
    me_res = client.get(
        "/api/auth/me",
        headers={"Authorization": f"Bearer {token}"},
    )
    assert me_res.status_code == 200
    assert me_res.json()["email"] == "founder@example.com"


def test_login_invalid_credentials_and_unauthenticated_me(client: TestClient) -> None:
    client.post(
        "/api/auth/register",
        json={"email": "user@example.com", "password": "ValidPassword123!"},
    )

    bad_login = client.post(
        "/api/auth/login",
        json={"email": "user@example.com", "password": "WrongPassword"},
    )
    assert bad_login.status_code == 401

    no_auth_me = client.get("/api/auth/me")
    assert no_auth_me.status_code == 401

    bad_token_me = client.get(
        "/api/auth/me",
        headers={"Authorization": "Bearer not-a-real-token"},
    )
    assert bad_token_me.status_code == 401
