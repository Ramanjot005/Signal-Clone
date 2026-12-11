from fastapi.testclient import TestClient


def _register_user(client: TestClient, username: str, display_name: str) -> dict:
    otp_res = client.post("/api/v1/auth/otp/request", json={"identifier": username})
    otp_data = otp_res.json()
    ver_res = client.post(
        "/api/v1/auth/otp/verify",
        json={"challenge_id": otp_data["challenge_id"], "code": otp_data["mock_otp"]},
    )
    reg_res = client.post(
        "/api/v1/auth/register",
        json={
            "username": username,
            "password": "StrongPassword123!",
            "display_name": display_name,
            "verification_token": ver_res.json()["verification_token"],
        },
    )
    assert reg_res.status_code == 201
    client.cookies.clear()
    return reg_res.json()


def test_direct_conversation_creation_is_unique(client: TestClient) -> None:
    alice = _register_user(client, "alice_conv", "Alice")
    bob = _register_user(client, "bob_conv", "Bob")

    h_alice = {"Authorization": f"Bearer {alice['access_token']}"}
    h_bob = {"Authorization": f"Bearer {bob['access_token']}"}

    r1 = client.post(
        "/api/v1/conversations/direct",
        json={"peer_user_id": bob["user"]["id"]},
        headers=h_alice,
    )
    assert r1.status_code == 200

    r2 = client.post(
        "/api/v1/conversations/direct",
        json={"peer_user_id": alice["user"]["id"]},
        headers=h_bob,
    )
    assert r2.status_code == 200
    assert r1.json()["id"] == r2.json()["id"]
    assert r1.json()["type"] == "direct"

    # Cannot create direct chat with self
    self_res = client.post(
        "/api/v1/conversations/direct",
        json={"peer_user_id": alice["user"]["id"]},
        headers=h_alice,
    )
    assert self_res.status_code == 400


def test_group_creation_membership_and_admin_authorization(
    client: TestClient,
) -> None:
    alice = _register_user(client, "alice_grp", "Alice")
    bob = _register_user(client, "bob_grp", "Bob")
    charlie = _register_user(client, "charlie_grp", "Charlie")
    outsider = _register_user(client, "outsider_grp", "Outsider")

    h_alice = {"Authorization": f"Bearer {alice['access_token']}"}
    h_bob = {"Authorization": f"Bearer {bob['access_token']}"}
    h_outsider = {"Authorization": f"Bearer {outsider['access_token']}"}

    create_res = client.post(
        "/api/v1/conversations/group",
        json={
            "name": "Project X",
            "description": "Private engineering group",
            "member_ids": [bob["user"]["id"]],
        },
        headers=h_alice,
    )
    assert create_res.status_code == 201
    group = create_res.json()
    group_id = group["id"]
    assert group["type"] == "group"
    assert len(group["members"]) == 2

    # Outsider cannot read group
    assert (
        client.get(f"/api/v1/conversations/{group_id}", headers=h_outsider).status_code
        == 403
    )

    # Non-admin (Bob) cannot rename group or add members or remove Alice
    assert (
        client.patch(
            f"/api/v1/conversations/{group_id}",
            json={"name": "Hijacked"},
            headers=h_bob,
        ).status_code
        == 403
    )
    assert (
        client.post(
            f"/api/v1/conversations/{group_id}/members",
            json={"user_ids": [charlie["user"]["id"]]},
            headers=h_bob,
        ).status_code
        == 403
    )
    assert (
        client.delete(
            f"/api/v1/conversations/{group_id}/members/{alice['user']['id']}",
            headers=h_bob,
        ).status_code
        == 403
    )

    # Admin (Alice) renames group, adds Charlie, promotes Bob, removes Charlie
    rename_res = client.patch(
        f"/api/v1/conversations/{group_id}",
        json={"name": "Project X v2"},
        headers=h_alice,
    )
    assert rename_res.status_code == 200
    assert rename_res.json()["name"] == "Project X v2"

    add_res = client.post(
        f"/api/v1/conversations/{group_id}/members",
        json={"user_ids": [charlie["user"]["id"]]},
        headers=h_alice,
    )
    assert add_res.status_code == 200
    assert len(add_res.json()["members"]) == 3

    promote_res = client.patch(
        f"/api/v1/conversations/{group_id}/members/{bob['user']['id']}",
        json={"role": "admin"},
        headers=h_alice,
    )
    assert promote_res.status_code == 200

    remove_res = client.delete(
        f"/api/v1/conversations/{group_id}/members/{charlie['user']['id']}",
        headers=h_bob,  # Bob is now admin
    )
    assert remove_res.status_code == 200
    assert len(remove_res.json()["conversation"]["members"]) == 2
