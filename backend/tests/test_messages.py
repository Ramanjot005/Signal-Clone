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


def test_messages_persistence_idempotency_receipts_and_authz(
    client: TestClient,
) -> None:
    alice = _register_user(client, "alice_msg", "Alice")
    bob = _register_user(client, "bob_msg", "Bob")
    eve = _register_user(client, "eve_msg", "Eve")

    h_alice = {"Authorization": f"Bearer {alice['access_token']}"}
    h_bob = {"Authorization": f"Bearer {bob['access_token']}"}
    h_eve = {"Authorization": f"Bearer {eve['access_token']}"}

    conv_id = client.post(
        "/api/v1/conversations/direct",
        json={"peer_user_id": bob["user"]["id"]},
        headers=h_alice,
    ).json()["id"]

    # Send with client_msg_id
    m1_res = client.post(
        f"/api/v1/conversations/{conv_id}/messages",
        json={"content": "Hello Bob!", "client_msg_id": "cid-1"},
        headers=h_alice,
    )
    assert m1_res.status_code == 201
    m1 = m1_res.json()
    assert m1["status"] == "sent"

    # Duplicate client_msg_id returns same message instead of creating a duplicate
    dup_res = client.post(
        f"/api/v1/conversations/{conv_id}/messages",
        json={"content": "Hello Bob!", "client_msg_id": "cid-1"},
        headers=h_alice,
    )
    assert dup_res.status_code == 201
    assert dup_res.json()["id"] == m1["id"]

    # Send reply message
    m2_res = client.post(
        f"/api/v1/conversations/{conv_id}/messages",
        json={"content": "How are you?", "reply_to_id": m1["id"]},
        headers=h_alice,
    )
    assert m2_res.status_code == 201
    assert m2_res.json()["reply_to"]["id"] == m1["id"]

    # Non-member Eve cannot read or send messages
    assert (
        client.get(
            f"/api/v1/conversations/{conv_id}/messages", headers=h_eve
        ).status_code
        == 403
    )
    assert (
        client.post(
            f"/api/v1/conversations/{conv_id}/messages",
            json={"content": "Intrusion"},
            headers=h_eve,
        ).status_code
        == 403
    )

    # Bob sees unread_count == 2, then marks conversation as read
    bob_convs = client.get("/api/v1/conversations", headers=h_bob).json()
    assert bob_convs[0]["unread_count"] == 2

    read_res = client.post(
        f"/api/v1/conversations/{conv_id}/read",
        json={},
        headers=h_bob,
    )
    assert read_res.status_code == 200
    assert read_res.json()["marked_read"] == 2

    # Alice sees status == "read" with read_at timestamp
    history = client.get(
        f"/api/v1/conversations/{conv_id}/messages", headers=h_alice
    ).json()
    assert len(history["items"]) == 2
    assert history["items"][0]["status"] == "read"
    assert history["items"][0]["receipts"][0]["read_at"] is not None


def test_reactions_attachments_and_search_authorization(
    client: TestClient,
) -> None:
    alice = _register_user(client, "alice_att", "Alice")
    bob = _register_user(client, "bob_att", "Bob")
    eve = _register_user(client, "eve_att", "Eve")

    h_alice = {"Authorization": f"Bearer {alice['access_token']}"}
    h_bob = {"Authorization": f"Bearer {bob['access_token']}"}
    h_eve = {"Authorization": f"Bearer {eve['access_token']}"}

    # Blocked executable extension rejected
    bad_upload = client.post(
        "/api/v1/attachments",
        files={"file": ("malware.exe", b"MZ...", "application/octet-stream")},
        headers=h_alice,
    )
    assert bad_upload.status_code == 400

    # Valid PNG attachment upload
    png_bytes = b"\x89PNG\r\n\x1a\n" + b"\x01" * 24
    att_res = client.post(
        "/api/v1/attachments",
        files={"file": ("diagram.png", png_bytes, "image/png")},
        headers=h_alice,
    )
    assert att_res.status_code == 201
    att = att_res.json()

    conv_id = client.post(
        "/api/v1/conversations/direct",
        json={"peer_user_id": bob["user"]["id"]},
        headers=h_alice,
    ).json()["id"]

    msg_res = client.post(
        f"/api/v1/conversations/{conv_id}/messages",
        json={"content": "See diagram", "attachment_ids": [att["id"]]},
        headers=h_alice,
    )
    assert msg_res.status_code == 201
    msg_id = msg_res.json()["id"]
    assert len(msg_res.json()["attachments"]) == 1

    # Bob (member) can download attachment; Eve (non-member) gets 403
    assert client.get(att["url"], headers=h_bob).status_code == 200
    assert client.get(att["url"], headers=h_eve).status_code == 403

    # Toggle reaction on and off
    r_on = client.post(
        f"/api/v1/messages/{msg_id}/reactions",
        json={"emoji": "❤️"},
        headers=h_bob,
    )
    assert r_on.status_code == 200
    assert len(r_on.json()) == 1

    r_off = client.post(
        f"/api/v1/messages/{msg_id}/reactions",
        json={"emoji": "❤️"},
        headers=h_bob,
    )
    assert r_off.status_code == 200
    assert len(r_off.json()) == 0

    # Message search is scoped to user's conversations
    assert len(client.get("/api/v1/messages/search?q=diagram", headers=h_bob).json()) == 1
    assert len(client.get("/api/v1/messages/search?q=diagram", headers=h_eve).json()) == 0


def test_blocked_contact_rejects_direct_messages_but_allows_groups(
    client: TestClient,
) -> None:
    alice = _register_user(client, "alice_blk", "Alice")
    bob = _register_user(client, "bob_blk", "Bob")

    h_alice = {"Authorization": f"Bearer {alice['access_token']}"}
    h_bob = {"Authorization": f"Bearer {bob['access_token']}"}

    # Create direct chat and group chat before blocking
    dm_id = client.post(
        "/api/v1/conversations/direct",
        json={"peer_user_id": bob["user"]["id"]},
        headers=h_alice,
    ).json()["id"]

    grp_id = client.post(
        "/api/v1/conversations/group",
        json={"name": "Shared Group", "member_ids": [bob["user"]["id"]]},
        headers=h_alice,
    ).json()["id"]

    # Unblocked direct messaging works
    ok_before = client.post(
        f"/api/v1/conversations/{dm_id}/messages",
        json={"content": "Before block"},
        headers=h_bob,
    )
    assert ok_before.status_code == 201

    # Alice adds Bob as a contact and blocks him
    contact_id = client.post(
        "/api/v1/contacts",
        json={"contact_user_id": bob["user"]["id"]},
        headers=h_alice,
    ).json()["id"]

    blk_res = client.patch(
        f"/api/v1/contacts/{contact_id}",
        json={"is_blocked": True},
        headers=h_alice,
    )
    assert blk_res.status_code == 200
    assert blk_res.json()["is_blocked"] is True

    # Bob cannot send a direct message to Alice (neutral 403, no private leak)
    bob_dm_blocked = client.post(
        f"/api/v1/conversations/{dm_id}/messages",
        json={"content": "Should be rejected"},
        headers=h_bob,
    )
    assert bob_dm_blocked.status_code == 403
    assert (
        bob_dm_blocked.json()["detail"]
        == "Direct messaging is unavailable between these users."
    )

    # Mutual block policy: Alice also cannot send direct messages while Bob is blocked
    alice_dm_blocked = client.post(
        f"/api/v1/conversations/{dm_id}/messages",
        json={"content": "Alice should also be blocked"},
        headers=h_alice,
    )
    assert alice_dm_blocked.status_code == 403
    assert (
        alice_dm_blocked.json()["detail"]
        == "Direct messaging is unavailable between these users."
    )

    # Existing message history remains readable and no blocked messages were stored
    dm_hist = client.get(
        f"/api/v1/conversations/{dm_id}/messages", headers=h_alice
    ).json()["items"]
    assert [m["content"] for m in dm_hist] == ["Before block"]

    # Shared group messaging remains unaffected while blocked
    bob_grp_msg = client.post(
        f"/api/v1/conversations/{grp_id}/messages",
        json={"content": "Group still works for Bob"},
        headers=h_bob,
    )
    assert bob_grp_msg.status_code == 201

    alice_grp_msg = client.post(
        f"/api/v1/conversations/{grp_id}/messages",
        json={"content": "Group still works for Alice"},
        headers=h_alice,
    )
    assert alice_grp_msg.status_code == 201

    # Unblocking restores direct messaging for both users
    unblk_res = client.patch(
        f"/api/v1/contacts/{contact_id}",
        json={"is_blocked": False},
        headers=h_alice,
    )
    assert unblk_res.status_code == 200

    assert (
        client.post(
            f"/api/v1/conversations/{dm_id}/messages",
            json={"content": "After unblock from Bob"},
            headers=h_bob,
        ).status_code
        == 201
    )
    assert (
        client.post(
            f"/api/v1/conversations/{dm_id}/messages",
            json={"content": "After unblock from Alice"},
            headers=h_alice,
        ).status_code
        == 201
    )
