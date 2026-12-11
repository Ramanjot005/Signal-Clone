from fastapi.testclient import TestClient


def _register_user(
    client: TestClient, *, username: str, display_name: str, phone: str | None = None
) -> dict:
    otp_res = client.post(
        "/api/v1/auth/otp/request",
        json={"identifier": username},
    )
    assert otp_res.status_code == 201
    otp_data = otp_res.json()

    ver_res = client.post(
        "/api/v1/auth/otp/verify",
        json={"challenge_id": otp_data["challenge_id"], "code": otp_data["mock_otp"]},
    )
    assert ver_res.status_code == 200

    reg_res = client.post(
        "/api/v1/auth/register",
        json={
            "username": username,
            "phone_number": phone,
            "password": "StrongPassword123!",
            "display_name": display_name,
            "verification_token": ver_res.json()["verification_token"],
        },
    )
    assert reg_res.status_code == 201
    return reg_res.json()


def test_user_search_and_contact_crud_with_ownership(
    client: TestClient,
) -> None:
    alice = _register_user(
        client, username="alice_c", display_name="Alice Contact", phone="+15551101"
    )
    bob = _register_user(
        client, username="bob_c", display_name="Bob Contact", phone="+15551102"
    )
    charlie = _register_user(
        client, username="charlie_c", display_name="Charlie Contact"
    )

    alice_headers = {"Authorization": f"Bearer {alice['access_token']}"}
    bob_headers = {"Authorization": f"Bearer {bob['access_token']}"}
    client.cookies.clear()

    # Unauthenticated access is blocked
    assert client.get("/api/v1/contacts").status_code == 401
    assert client.get("/api/v1/users/search?q=bob").status_code == 401

    # Search excludes self
    search_res = client.get("/api/v1/users/search?q=Contact", headers=alice_headers)
    assert search_res.status_code == 200
    found_usernames = {u["username"] for u in search_res.json()}
    assert found_usernames == {"bob_c", "charlie_c"}

    # Cannot add self
    self_res = client.post(
        "/api/v1/contacts",
        json={"contact_user_id": alice["user"]["id"]},
        headers=alice_headers,
    )
    assert self_res.status_code == 400

    # Add Bob by identifier and Charlie by user_id
    add_bob = client.post(
        "/api/v1/contacts",
        json={"identifier": "+15551102", "nickname": "Bobby"},
        headers=alice_headers,
    )
    assert add_bob.status_code == 201
    bob_contact_id = add_bob.json()["id"]
    assert add_bob.json()["user"]["is_online"] is True

    add_charlie = client.post(
        "/api/v1/contacts",
        json={"contact_user_id": charlie["user"]["id"]},
        headers=alice_headers,
    )
    assert add_charlie.status_code == 201

    # Duplicate rejected
    dup_res = client.post(
        "/api/v1/contacts",
        json={"identifier": "bob_c"},
        headers=alice_headers,
    )
    assert dup_res.status_code == 409

    # List contacts
    list_res = client.get("/api/v1/contacts", headers=alice_headers)
    assert list_res.status_code == 200
    assert len(list_res.json()) == 2

    # Ownership: Bob cannot modify or delete Alice's contact
    forbidden_patch = client.patch(
        f"/api/v1/contacts/{bob_contact_id}",
        json={"nickname": "Hacked"},
        headers=bob_headers,
    )
    assert forbidden_patch.status_code == 403

    forbidden_delete = client.delete(
        f"/api/v1/contacts/{bob_contact_id}",
        headers=bob_headers,
    )
    assert forbidden_delete.status_code == 403

    # Alice updates nickname & block status, then deletes
    patch_res = client.patch(
        f"/api/v1/contacts/{bob_contact_id}",
        json={"nickname": "Bob M.", "is_blocked": True},
        headers=alice_headers,
    )
    assert patch_res.status_code == 200
    assert patch_res.json()["nickname"] == "Bob M."
    assert patch_res.json()["is_blocked"] is True

    del_res = client.delete(
        f"/api/v1/contacts/{bob_contact_id}",
        headers=alice_headers,
    )
    assert del_res.status_code == 204
    assert len(client.get("/api/v1/contacts", headers=alice_headers).json()) == 1
