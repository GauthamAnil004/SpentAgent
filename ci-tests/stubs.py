"""Deterministic in-memory SQLite + LLM/Vector stubs for SpendAgent CI suites.

Allows importing and exercising the real FastAPI app (main.app), routes,
Pydantic schemas, JWT auth, bcrypt hashing, and compliance orchestration
without external Postgres, Gemini, or Groq credentials.
"""
from __future__ import annotations

import os
import re
import sqlite3
import sys
import threading
import types
from datetime import datetime
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent


class _StubCursor:
    def __init__(self, conn: sqlite3.Connection, lock: threading.RLock) -> None:
        self._conn = conn
        self._lock = lock
        self._cur = conn.cursor()

    def __enter__(self):
        return self

    def __exit__(self, exc_type, exc, tb):
        self.close()

    def close(self):
        try:
            self._cur.close()
        except Exception:
            pass

    @staticmethod
    def _adapt_sql(sql: str) -> str:
        s = sql.replace("%s", "?")
        s = re.sub(r"\bSERIAL\s+PRIMARY\s+KEY\b", "INTEGER PRIMARY KEY AUTOINCREMENT", s, flags=re.IGNORECASE)
        s = re.sub(r"\bDOUBLE\s+PRECISION\b", "REAL", s, flags=re.IGNORECASE)
        return s

    @staticmethod
    def _adapt_params(params: Any) -> tuple:
        if params is None:
            return ()
        out = []
        for p in params:
            if isinstance(p, datetime):
                out.append(p.strftime("%Y-%m-%d %H:%M:%S"))
            else:
                out.append(p)
        return tuple(out)

    def execute(self, sql: str, params: Any = None):
        adapted_sql = self._adapt_sql(sql)
        adapted_params = self._adapt_params(params)
        with self._lock:
            self._cur.execute(adapted_sql, adapted_params)
        return self

    def fetchone(self):
        with self._lock:
            row = self._cur.fetchone()
        return dict(row) if row is not None else None

    def fetchall(self):
        with self._lock:
            rows = self._cur.fetchall()
        return [dict(r) for r in rows]


class _StubConnection:
    def __init__(self, sqlite_conn: sqlite3.Connection, lock: threading.RLock) -> None:
        self._conn = sqlite_conn
        self._lock = lock

    def __enter__(self):
        return self

    def __exit__(self, exc_type, exc, tb):
        with self._lock:
            if exc_type is None:
                self._conn.commit()
            else:
                self._conn.rollback()

    def cursor(self):
        return _StubCursor(self._conn, self._lock)

    def close(self):
        pass


class InMemoryDatabase:
    def __init__(self) -> None:
        self.lock = threading.RLock()
        self.conn = sqlite3.connect(":memory:", check_same_thread=False)
        self.conn.row_factory = sqlite3.Row
        self.init_tables()

    def init_tables(self) -> None:
        with self.lock:
            c = self.conn.cursor()
            c.executescript(
                """
                CREATE TABLE IF NOT EXISTS users (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    name VARCHAR(255) NOT NULL,
                    email VARCHAR(255) UNIQUE NOT NULL,
                    password_hash TEXT NOT NULL,
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
                );
                CREATE TABLE IF NOT EXISTS otps (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    email VARCHAR(255) NOT NULL,
                    otp_code VARCHAR(20) NOT NULL,
                    expiry TIMESTAMP NOT NULL,
                    used INTEGER DEFAULT 0,
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
                );
                CREATE TABLE IF NOT EXISTS personal_expenses (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                    amount REAL NOT NULL,
                    category VARCHAR(255) NOT NULL,
                    description TEXT,
                    date VARCHAR(50) NOT NULL,
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
                );
                CREATE TABLE IF NOT EXISTS friend_ledger (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                    friend_name VARCHAR(255) NOT NULL,
                    amount REAL NOT NULL,
                    type VARCHAR(50) NOT NULL,
                    description TEXT,
                    date VARCHAR(50) NOT NULL,
                    expected_return_date VARCHAR(50),
                    status VARCHAR(50) DEFAULT 'pending',
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
                );
                """
            )
            self.conn.commit()

    def reset(self) -> None:
        with self.lock:
            c = self.conn.cursor()
            c.executescript(
                """
                DELETE FROM friend_ledger;
                DELETE FROM personal_expenses;
                DELETE FROM otps;
                DELETE FROM users;
                """
            )
            self.conn.commit()

    def get_connection(self) -> _StubConnection:
        return _StubConnection(self.conn, self.lock)


class _DummyLLMResponse:
    def __init__(self, content: str) -> None:
        self.content = content


class _DummyLLM:
    def __init__(self, *args, **kwargs) -> None:
        pass

    def invoke(self, messages, *args, **kwargs):
        text = str(messages)
        if "Parse this receipt" in text:
            return _DummyLLMResponse('{"merchant": "Test Cafe", "amount": 24.50, "date": "2026-12-12", "description": "Team lunch", "category": "meals"}')
        if "Analyze the user's spending" in text or "personal finance advisor" in text:
            return _DummyLLMResponse("1. Track daily meals. 2. Cap discretionary spend. 3. Review subscriptions.")
        if "Corporate Policy Context" in text:
            return _DummyLLMResponse('{"status": "approved", "policy_citation": "Section 4.2: Meals under $50 are approved.", "reasoning": "Receipt amount is within limit. Merchant category is eligible therefore approved."}')
        return _DummyLLMResponse("SpendAgent Assistant: Policy allows meals up to $50 and travel with pre-approval.")


class _DummyVectorService:
    def __init__(self) -> None:
        self.policies: list[str] = [
            "Section 4.2: Meals up to $50 per person are automatically approved.",
            "Section 5.1: Software subscriptions require manager sign-off above $100.",
        ]

    def upload_policy_pdf(self, file_path: str) -> int:
        self.policies.append(f"Indexed policy from {os.path.basename(file_path)}")
        return 5

    def get_relevant_policy(self, query: str, k: int = 3) -> list[str]:
        return self.policies[:k]


_STATE: dict[str, Any] = {}


def install_stubs() -> InMemoryDatabase:
    """Install lightweight stubs once and return the shared InMemoryDatabase."""
    if "db_instance" in _STATE:
        return _STATE["db_instance"]

    os.environ.setdefault("JWT_SECRET_KEY", "ci_test_jwt_secret_spendagent_2026_deterministic")
    os.environ.setdefault("GROQ_API_KEY", "stub-groq-key")
    os.environ.setdefault("GOOGLE_API_KEY", "stub-google-key")

    if str(ROOT) not in sys.path:
        sys.path.insert(0, str(ROOT))

    db_inst = InMemoryDatabase()

    # Stub db & db.database
    db_pkg = types.ModuleType("db")
    db_pkg.__path__ = [str(ROOT / "db")]
    db_mod = types.ModuleType("db.database")
    db_mod.get_connection = db_inst.get_connection
    db_mod.init_db = db_inst.init_tables
    db_mod.close_pool = lambda: None
    sys.modules["db"] = db_pkg
    sys.modules["db.database"] = db_mod

    # Stub db.vector_service
    vec_mod = types.ModuleType("db.vector_service")
    vec_inst = _DummyVectorService()
    vec_mod.VectorService = _DummyVectorService
    vec_mod.vector_service = vec_inst
    sys.modules["db.vector_service"] = vec_mod

    # Stub langchain_groq & langchain_google_genai before importing core.*
    groq_mod = types.ModuleType("langchain_groq")
    groq_mod.ChatGroq = _DummyLLM
    sys.modules["langchain_groq"] = groq_mod

    google_mod = types.ModuleType("langchain_google_genai")
    google_mod.ChatGoogleGenerativeAI = _DummyLLM
    sys.modules["langchain_google_genai"] = google_mod

    # Stub core.document_parser so receipt parsing is fast and deterministic
    doc_mod = types.ModuleType("core.document_parser")

    def _parse_receipt_image(image_data: bytes, mime_type: str) -> dict[str, Any]:
        if not image_data or len(image_data) < 4:
            raise ValueError("Empty or corrupt image")
        return {
            "merchant": "Metro Bistro",
            "amount": 28.50,
            "date": "2026-12-12",
            "description": "Client lunch",
            "category": "meals",
        }

    doc_mod.parse_receipt_image = _parse_receipt_image
    sys.modules["core.document_parser"] = doc_mod

    # Stub core.agent_orchestrator.evaluate_compliance while preserving normalize/helpers
    import core.agent_orchestrator as ao

    def _evaluate_compliance(receipt_data: dict[str, Any], policy_context: str) -> dict[str, Any]:
        amount = float(receipt_data.get("amount", 0) or 0)
        approved = amount <= 50.0 and bool(policy_context)
        return {
            "status": "approved" if approved else "flagged",
            "policy_citation": "Section 4.2: Meals under $50 are approved." if approved else "Section 4.2: Amount exceeds $50 auto-approval limit.",
            "reasoning": f"Evaluated {receipt_data.get('merchant', 'Unknown')} for ${amount:.2f} against corporate policy.",
            "reasoning_steps": [
                {"step_number": 1, "observation": f"Merchant is {receipt_data.get('merchant', 'Unknown')}", "conclusion": "Merchant extracted"},
                {"step_number": 2, "observation": f"Amount is ${amount:.2f}", "conclusion": "Within $50 cap" if approved else "Exceeds $50 cap"},
            ],
            "confidence_score": 0.95 if approved else 0.88,
        }

    ao.evaluate_compliance = _evaluate_compliance
    ao.llm = _DummyLLM()
    ao.chat_with_agent = lambda msg: f"SpendAgent Assistant response to: {msg}"

    _STATE["db_instance"] = db_inst
    _STATE["vector_service"] = vec_inst
    return db_inst
