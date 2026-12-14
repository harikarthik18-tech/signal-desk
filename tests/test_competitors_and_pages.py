from fastapi.testclient import TestClient

from tests.conftest import register_user


def test_competitor_and_tracked_page_crud(client: TestClient) -> None:
    headers = register_user(client, "founder1@example.com", full_name="Founder One")

    # Create competitor
    create_comp = client.post(
        "/api/competitors",
        json={
            "name": "Acme Cloud",
            "domain": "acme.example.com",
            "description": "Primary infrastructure competitor",
        },
        headers=headers,
    )
    assert create_comp.status_code == 201
    comp = create_comp.json()
    comp_id = comp["id"]
    assert comp["name"] == "Acme Cloud"
    assert comp["tracked_pages"] == []

    # Add tracked URLs
    add_pricing = client.post(
        f"/api/competitors/{comp_id}/pages",
        json={"url": "https://acme.example.com/pricing", "page_type": "pricing"},
        headers=headers,
    )
    assert add_pricing.status_code == 201
    page = add_pricing.json()
    page_id = page["id"]
    assert page["url"] == "https://acme.example.com/pricing"
    assert page["page_type"] == "pricing"

    # Duplicate URL on same competitor returns 409
    dup_page = client.post(
        f"/api/competitors/{comp_id}/pages",
        json={"url": "https://acme.example.com/pricing", "page_type": "pricing"},
        headers=headers,
    )
    assert dup_page.status_code == 409

    # Invalid URL scheme returns 422
    bad_url = client.post(
        f"/api/competitors/{comp_id}/pages",
        json={"url": "ftp://acme.example.com/pricing"},
        headers=headers,
    )
    assert bad_url.status_code == 422

    # List competitors includes tracked pages
    list_res = client.get("/api/competitors", headers=headers)
    assert list_res.status_code == 200
    assert len(list_res.json()) == 1
    assert len(list_res.json()[0]["tracked_pages"]) == 1

    # Update competitor
    patch_comp = client.patch(
        f"/api/competitors/{comp_id}",
        json={"name": "Acme Cloud Inc."},
        headers=headers,
    )
    assert patch_comp.status_code == 200
    assert patch_comp.json()["name"] == "Acme Cloud Inc."

    # Update tracked page
    patch_page = client.patch(
        f"/api/pages/{page_id}",
        json={"page_type": "changelog", "is_active": False},
        headers=headers,
    )
    assert patch_page.status_code == 200
    assert patch_page.json()["page_type"] == "changelog"
    assert patch_page.json()["is_active"] is False

    # Delete tracked page
    del_page = client.delete(f"/api/pages/{page_id}", headers=headers)
    assert del_page.status_code == 204
    assert client.get(f"/api/pages/{page_id}", headers=headers).status_code == 404

    # Delete competitor
    del_comp = client.delete(f"/api/competitors/{comp_id}", headers=headers)
    assert del_comp.status_code == 204
    assert client.get(f"/api/competitors/{comp_id}", headers=headers).status_code == 404


def test_cross_user_isolation(client: TestClient) -> None:
    user_a = register_user(client, "alice@example.com", full_name="Alice")
    user_b = register_user(client, "bob@example.com", full_name="Bob")

    # Alice creates a competitor and a tracked page
    comp_res = client.post(
        "/api/competitors",
        json={"name": "Secret Rival", "domain": "rival.example.com"},
        headers=user_a,
    )
    assert comp_res.status_code == 201
    comp_id = comp_res.json()["id"]

    page_res = client.post(
        f"/api/competitors/{comp_id}/pages",
        json={"url": "https://rival.example.com/pricing", "page_type": "pricing"},
        headers=user_a,
    )
    assert page_res.status_code == 201
    page_id = page_res.json()["id"]

    # Bob cannot see Alice's competitors or pages
    bob_list = client.get("/api/competitors", headers=user_b)
    assert bob_list.status_code == 200
    assert bob_list.json() == []

    assert client.get(f"/api/competitors/{comp_id}", headers=user_b).status_code == 404
    assert (
        client.patch(
            f"/api/competitors/{comp_id}",
            json={"name": "Hijacked"},
            headers=user_b,
        ).status_code
        == 404
    )
    assert client.delete(f"/api/competitors/{comp_id}", headers=user_b).status_code == 404

    assert (
        client.post(
            f"/api/competitors/{comp_id}/pages",
            json={"url": "https://rival.example.com/blog"},
            headers=user_b,
        ).status_code
        == 404
    )
    assert (
        client.get(f"/api/competitors/{comp_id}/pages", headers=user_b).status_code == 404
    )
    assert client.get(f"/api/pages/{page_id}", headers=user_b).status_code == 404
    assert (
        client.patch(
            f"/api/pages/{page_id}",
            json={"page_type": "docs"},
            headers=user_b,
        ).status_code
        == 404
    )
    assert client.delete(f"/api/pages/{page_id}", headers=user_b).status_code == 404

    # Alice's data remains completely intact
    alice_comp = client.get(f"/api/competitors/{comp_id}", headers=user_a)
    assert alice_comp.status_code == 200
    assert alice_comp.json()["name"] == "Secret Rival"
    assert len(alice_comp.json()["tracked_pages"]) == 1
