import pytest
from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect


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


def _get_ws_ticket(client: TestClient, token: str) -> str:
    res = client.post(
        "/api/v1/auth/ws-ticket",
        headers={"Authorization": f"Bearer {token}"},
    )
    assert res.status_code == 200
    return res.json()["ticket"]


def test_websocket_rejects_missing_or_reused_ticket(client: TestClient) -> None:
    alice = _register_user(client, "alice_ws_auth", "Alice")

    with pytest.raises(WebSocketDisconnect):
        with client.websocket_connect("/ws?ticket=invalid-ticket"):
            pass

    ticket = _get_ws_ticket(client, alice["access_token"])
    with client.websocket_connect(f"/ws?ticket={ticket}") as ws:
        ready = ws.receive_json()
        assert ready["type"] == "connection.ready"

    # Reusing the same single-use ticket must be rejected
    with pytest.raises(WebSocketDisconnect):
        with client.websocket_connect(f"/ws?ticket={ticket}"):
            pass


def test_realtime_two_user_messaging_receipts_typing_and_multitab(
    client: TestClient,
) -> None:
    alice = _register_user(client, "alice_rt", "Alice")
    bob = _register_user(client, "bob_rt", "Bob")

    h_alice = {"Authorization": f"Bearer {alice['access_token']}"}
    h_bob = {"Authorization": f"Bearer {bob['access_token']}"}

    conv_id = client.post(
        "/api/v1/conversations/direct",
        json={"peer_user_id": bob["user"]["id"]},
        headers=h_alice,
    ).json()["id"]

    t_alice_1 = _get_ws_ticket(client, alice["access_token"])
    t_alice_2 = _get_ws_ticket(client, alice["access_token"])
    t_bob = _get_ws_ticket(client, bob["access_token"])

    with (
        client.websocket_connect(f"/ws?ticket={t_alice_1}") as ws_a1,
        client.websocket_connect(f"/ws?ticket={t_alice_2}") as ws_a2,
        client.websocket_connect(f"/ws?ticket={t_bob}") as ws_b,
    ):
        assert ws_a1.receive_json()["type"] == "connection.ready"
        assert ws_a2.receive_json()["type"] == "connection.ready"
        assert ws_b.receive_json()["type"] == "connection.ready"

        # Alice receives presence.update when Bob connects
        presence = ws_a1.receive_json()
        assert presence["type"] == "presence.update"
        assert presence["data"]["user_id"] == bob["user"]["id"]
        assert presence["data"]["is_online"] is True

        # Drain presence on Alice tab 2
        assert ws_a2.receive_json()["type"] == "presence.update"

        # Typing indicator
        ws_a1.send_json(
            {"type": "typing.start", "data": {"conversation_id": conv_id}}
        )
        typing_ev = ws_b.receive_json()
        assert typing_ev["type"] == "typing.update"
        assert typing_ev["data"]["is_typing"] is True

        # Alice sends message over WS
        ws_a1.send_json(
            {
                "type": "message.send",
                "data": {
                    "conversation_id": conv_id,
                    "client_msg_id": "ws-cid-1",
                    "content": "Live message from Alice",
                },
            }
        )

        # Both of Alice's tabs receive message.ack
        ack1 = ws_a1.receive_json()
        ack2 = ws_a2.receive_json()
        assert ack1["type"] == "message.ack"
        assert ack2["type"] == "message.ack"
        msg_id = ack1["data"]["message"]["id"]

        # Bob receives message.new
        incoming = ws_b.receive_json()
        assert incoming["type"] == "message.new"
        assert incoming["data"]["message"]["id"] == msg_id
        assert incoming["data"]["message"]["content"] == "Live message from Alice"

        # Bob ACKs delivery and read over WS
        ws_b.send_json(
            {
                "type": "message.delivered",
                "data": {"conversation_id": conv_id, "message_ids": [msg_id]},
            }
        )
        deliv_ev = ws_a1.receive_json()
        assert deliv_ev["type"] == "receipt.update"
        assert deliv_ev["data"]["status"] == "delivered"

        ws_b.send_json(
            {
                "type": "message.read",
                "data": {"conversation_id": conv_id, "up_to_message_id": msg_id},
            }
        )
        read_ev = ws_a1.receive_json()
        assert read_ev["type"] == "receipt.update"
        assert read_ev["data"]["status"] == "read"

    # Verify offline message persistence: Alice sends while Bob is offline
    res_offline = client.post(
        f"/api/v1/conversations/{conv_id}/messages",
        json={"content": "Missed while offline"},
        headers=h_alice,
    )
    assert res_offline.status_code == 201

    bob_history = client.get(
        f"/api/v1/conversations/{conv_id}/messages",
        headers=h_bob,
    ).json()
    assert [m["content"] for m in bob_history["items"]] == [
        "Live message from Alice",
        "Missed while offline",
    ]
