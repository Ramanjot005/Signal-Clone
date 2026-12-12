from datetime import timedelta

from fastapi.testclient import TestClient
from sqlalchemy import update

from app.db.base import utc_now
from app.models.message import Message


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


def test_disappearing_messages_expiration_filtering_and_permissions(
    client: TestClient, db_engine_and_factory
) -> None:
    alice = _register_user(client, "alice_exp", "Alice")
    bob = _register_user(client, "bob_exp", "Bob")

    h_alice = {"Authorization": f"Bearer {alice['access_token']}"}
    h_bob = {"Authorization": f"Bearer {bob['access_token']}"}

    dm_id = client.post(
        "/api/v1/conversations/direct",
        json={"peer_user_id": bob["user"]["id"]},
        headers=h_alice,
    ).json()["id"]

    # Send a permanent message before enabling timer
    keep_res = client.post(
        f"/api/v1/conversations/{dm_id}/messages",
        json={"content": "Permanent hello"},
        headers=h_alice,
    )
    assert keep_res.status_code == 201
    assert keep_res.json()["expires_at"] is None

    # Enable 5-minute disappearing timer
    timer_res = client.patch(
        f"/api/v1/conversations/{dm_id}/disappearing",
        json={"timer_seconds": 300},
        headers=h_alice,
    )
    assert timer_res.status_code == 200
    assert timer_res.json()["disappearing_timer_seconds"] == 300

    # Send a disappearing message while timer is active
    exp_res = client.post(
        f"/api/v1/conversations/{dm_id}/messages",
        json={"content": "Secret ephemeral note"},
        headers=h_alice,
    )
    assert exp_res.status_code == 201
    exp_msg = exp_res.json()
    assert exp_msg["expires_at"] is not None

    # Verify unread_count for Bob includes both unread messages before expiration
    bob_convs = client.get("/api/v1/conversations", headers=h_bob).json()
    assert bob_convs[0]["unread_count"] == 2
    assert bob_convs[0]["last_message"]["id"] == exp_msg["id"]

    # Force the ephemeral message's expires_at into the past in SQLite
    _engine, SessionLocal = db_engine_and_factory
    with SessionLocal() as session:
        session.execute(
            update(Message)
            .where(Message.id == exp_msg["id"])
            .values(expires_at=utc_now() - timedelta(seconds=10))
        )
        session.commit()

    # Backend excludes expired message from history, conversation preview, unread count, and search
    hist = client.get(f"/api/v1/conversations/{dm_id}/messages", headers=h_bob).json()
    contents = [m["content"] for m in hist["items"]]
    assert "Permanent hello" in contents
    assert "Secret ephemeral note" not in contents

    bob_convs_after = client.get("/api/v1/conversations", headers=h_bob).json()
    assert bob_convs_after[0]["unread_count"] == 1
    assert bob_convs_after[0]["last_message"]["id"] != exp_msg["id"]

    search_hits = client.get(
        "/api/v1/messages/search", params={"q": "ephemeral"}, headers=h_bob
    ).json()
    assert search_hits == []

    # Expired message cannot be edited, deleted, or reacted to
    assert (
        client.patch(
            f"/api/v1/messages/{exp_msg['id']}",
            json={"content": "Too late"},
            headers=h_alice,
        ).status_code
        == 400
    )
    assert (
        client.delete(
            f"/api/v1/messages/{exp_msg['id']}",
            headers=h_alice,
        ).status_code
        == 400
    )

    # Group timer requires admin role
    grp_id = client.post(
        "/api/v1/conversations/group",
        json={"name": "Timer Group", "member_ids": [bob["user"]["id"]]},
        headers=h_alice,
    ).json()["id"]
    assert (
        client.patch(
            f"/api/v1/conversations/{grp_id}/disappearing",
            json={"timer_seconds": 60},
            headers=h_bob,
        ).status_code
        == 403
    )
    grp_ok = client.patch(
        f"/api/v1/conversations/{grp_id}/disappearing",
        json={"timer_seconds": 60},
        headers=h_alice,
    )
    assert grp_ok.status_code == 200
    assert grp_ok.json()["disappearing_timer_seconds"] == 60

    grp_off = client.patch(
        f"/api/v1/conversations/{grp_id}/disappearing",
        json={"timer_seconds": None},
        headers=h_alice,
    )
    assert grp_off.status_code == 200
    assert grp_off.json()["disappearing_timer_seconds"] is None


def test_edit_and_delete_own_message_authorization(client: TestClient) -> None:
    alice = _register_user(client, "alice_ed", "Alice")
    bob = _register_user(client, "bob_ed", "Bob")

    h_alice = {"Authorization": f"Bearer {alice['access_token']}"}
    h_bob = {"Authorization": f"Bearer {bob['access_token']}"}

    dm_id = client.post(
        "/api/v1/conversations/direct",
        json={"peer_user_id": bob["user"]["id"]},
        headers=h_alice,
    ).json()["id"]

    m1 = client.post(
        f"/api/v1/conversations/{dm_id}/messages",
        json={"content": "Original text"},
        headers=h_alice,
    ).json()
    m2 = client.post(
        f"/api/v1/conversations/{dm_id}/messages",
        json={"content": "Delete me"},
        headers=h_alice,
    ).json()

    # Bob cannot edit or delete Alice's messages
    assert (
        client.patch(
            f"/api/v1/messages/{m1['id']}",
            json={"content": "Hacked"},
            headers=h_bob,
        ).status_code
        == 403
    )
    assert (
        client.delete(
            f"/api/v1/messages/{m2['id']}",
            headers=h_bob,
        ).status_code
        == 403
    )

    # Alice edits m1
    edit_res = client.patch(
        f"/api/v1/messages/{m1['id']}",
        json={"content": "Updated text"},
        headers=h_alice,
    )
    assert edit_res.status_code == 200
    edited = edit_res.json()
    assert edited["content"] == "Updated text"
    assert edited["edited_at"] is not None

    # Alice soft-deletes m2
    del_res = client.delete(f"/api/v1/messages/{m2['id']}", headers=h_alice)
    assert del_res.status_code == 200
    deleted = del_res.json()
    assert deleted["is_deleted"] is True
    assert deleted["content"] is None

    # Deleted message cannot be edited or reacted to
    assert (
        client.patch(
            f"/api/v1/messages/{m2['id']}",
            json={"content": "Revive"},
            headers=h_alice,
        ).status_code
        == 400
    )
    assert (
        client.post(
            f"/api/v1/messages/{m2['id']}/reactions",
            json={"emoji": "👍"},
            headers=h_bob,
        ).status_code
        == 400
    )

    # Persisted history reflects edit and soft-delete
    hist = client.get(f"/api/v1/conversations/{dm_id}/messages", headers=h_bob).json()
    by_id = {m["id"]: m for m in hist["items"]}
    assert by_id[m1["id"]]["content"] == "Updated text"
    assert by_id[m1["id"]]["edited_at"] is not None
    assert by_id[m2["id"]]["is_deleted"] is True
    assert by_id[m2["id"]]["content"] is None
