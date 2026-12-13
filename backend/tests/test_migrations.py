from pathlib import Path

from alembic import command
from alembic.config import Config
from sqlalchemy import inspect

from app.db.session import create_db_engine


EXPECTED_TABLES = {
    "users",
    "otp_challenges",
    "ws_tickets",
    "contacts",
    "conversations",
    "conversation_members",
    "messages",
    "message_receipts",
    "attachments",
    "reactions",
    "alembic_version",
}


def test_alembic_upgrade_creates_all_tables(tmp_path: Path) -> None:
    backend_dir = Path(__file__).resolve().parents[1]
    db_path = tmp_path / "migrated.db"
    db_url = f"sqlite:///{db_path.as_posix()}"

    alembic_cfg = Config(str(backend_dir / "alembic.ini"))
    alembic_cfg.set_main_option("script_location", str(backend_dir / "alembic"))
    alembic_cfg.set_main_option("sqlalchemy.url", db_url)

    command.upgrade(alembic_cfg, "head")

    engine = create_db_engine(db_url)
    try:
        inspector = inspect(engine)
        tables = set(inspector.get_table_names())
        assert EXPECTED_TABLES.issubset(tables)

        user_cols = {c["name"] for c in inspector.get_columns("users")}
        conv_cols = {c["name"] for c in inspector.get_columns("conversations")}
        msg_cols = {c["name"] for c in inspector.get_columns("messages")}
        msg_indexes = {idx["name"] for idx in inspector.get_indexes("messages")}
        assert "token_version" in user_cols
        assert "disappearing_timer_seconds" in conv_cols
        assert "expires_at" in msg_cols
        assert "ix_messages_expires_at" in msg_indexes
    finally:
        engine.dispose()
