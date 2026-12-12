"""500 Full End-to-End multi-step user journey tests across SpendAgent."""
from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from conftest import DB
import main

client = TestClient(main.app)


_E2E_USERS: dict[str, dict[str, str]] = {}


def _register_and_login(idx: int, prefix: str = "e2e", fresh: bool = False) -> tuple[str, dict[str, str]]:
    email = f"{prefix}_{idx}@spendagent.io" if fresh else f"{prefix}_shared@spendagent.io"
    pw = f"E2ESecret@{idx:03d}" if fresh else "E2ESecret@000"
    with DB.lock:
        DB.conn.execute("DELETE FROM friend_ledger")
        DB.conn.execute("DELETE FROM personal_expenses")
        DB.conn.commit()
        row = DB.conn.execute("SELECT id FROM users WHERE email = ?", (email,)).fetchone()
    if fresh or row is None or email not in _E2E_USERS:
        reg = client.post("/api/auth/register", json={"name": f"User {idx}", "email": email, "password": pw})
        assert reg.status_code == 200
        log = client.post("/api/auth/login", json={"email": email, "password": pw})
        assert log.status_code == 200
        _E2E_USERS[email] = {"Authorization": f"Bearer {log.json()['access_token']}"}
    return email, _E2E_USERS[email]


# =============================================================================
# 1. End-to-End Personal Finance Lifecycle (100 journeys)
# =============================================================================
class TestE2EPersonalFinanceJourney:
    @pytest.mark.parametrize("idx", range(100))
    def test_register_login_add_list_delete_analyze_expenses(self, idx):
        _, headers = _register_and_login(idx, "pf", fresh=(idx < 5))

        e1 = client.post(
            "/api/personal/add-expense",
            headers=headers,
            json={"amount": 15.5 + (idx % 10), "category": "Food 🍔", "description": f"Lunch {idx}", "date": "2026-12-12"},
        )
        e2 = client.post(
            "/api/personal/add-expense",
            headers=headers,
            json={"amount": 32.0 + (idx % 7), "category": "Transport 🚗", "description": f"Uber {idx}", "date": "2026-12-13"},
        )
        assert e1.status_code == 200 and e2.status_code == 200

        listed = client.get("/api/personal/expenses", headers=headers)
        assert listed.status_code == 200
        expenses = listed.json()["expenses"]
        assert len(expenses) == 2

        ana = client.get("/api/personal/analyze", headers=headers)
        assert ana.status_code == 200 and len(ana.json()["analysis"]) > 10

        del_res = client.delete(f"/api/personal/expense/{e1.json()['id']}", headers=headers)
        assert del_res.status_code == 200

        after = client.get("/api/personal/expenses", headers=headers).json()["expenses"]
        assert len(after) == 1 and after[0]["id"] == e2.json()["id"]


# =============================================================================
# 2. End-to-End Friend Ledger Lifecycle (100 journeys)
# =============================================================================
class TestE2EFriendLedgerJourney:
    @pytest.mark.parametrize("idx", range(100))
    def test_register_login_add_settle_delete_ledger(self, idx):
        _, headers = _register_and_login(idx, "led", fresh=(idx < 5))

        lent = client.post(
            "/api/ledger/add",
            headers=headers,
            json={"friend_name": f"Alice {idx}", "amount": 50.0 + idx % 20, "type": "lent", "description": "Dinner", "date": "2026-12-10", "expected_return_date": "2026-12-20"},
        )
        bor = client.post(
            "/api/ledger/add",
            headers=headers,
            json={"friend_name": f"Bob {idx}", "amount": 25.0 + idx % 15, "type": "borrowed", "description": "Taxi", "date": "2026-12-11"},
        )
        assert lent.status_code == 200 and bor.status_code == 200

        recs = client.get("/api/ledger/records", headers=headers).json()["records"]
        assert len(recs) == 2 and all(r["status"] == "pending" for r in recs)

        settle = client.patch(f"/api/ledger/settle/{lent.json()['id']}", headers=headers)
        assert settle.status_code == 200

        recs_after = client.get("/api/ledger/records", headers=headers).json()["records"]
        by_id = {r["id"]: r for r in recs_after}
        assert by_id[lent.json()["id"]]["status"] == "settled"
        assert by_id[bor.json()["id"]]["status"] == "pending"

        assert client.delete(f"/api/ledger/delete/{bor.json()['id']}", headers=headers).status_code == 200
        assert len(client.get("/api/ledger/records", headers=headers).json()["records"]) == 1


# =============================================================================
# 3. End-to-End Enterprise Receipt Governance & XAI Flow (100 journeys)
# =============================================================================
class TestE2EGovernanceJourney:
    @pytest.mark.parametrize("idx", range(100))
    def test_upload_policy_submit_receipt_xai_trace_and_chat(self, idx):
        pol = client.post(
            "/api/upload-policy",
            files={"file": (f"corporate_policy_{idx}.pdf", b"%PDF-1.4\nSection 4.2 Meals under $50.", "application/pdf")},
        )
        assert pol.status_code == 200

        sub = client.post(
            "/api/submit-receipt",
            files={"file": (f"receipt_{idx}.png", b"\x89PNG\r\n\x1a\nreceiptdata", "image/png")},
        )
        assert sub.status_code == 200
        sub_body = sub.json()
        txn_id = sub_body["transaction_id"]
        assert sub_body["status"] in {"approved", "flagged"}
        assert sub_body["extracted_data"]["merchant"]

        trace = client.get(f"/api/get-xai-reasoning/{txn_id}")
        assert trace.status_code == 200
        t_body = trace.json()
        assert t_body["transaction_id"] == txn_id
        assert t_body["status"] == sub_body["status"]
        assert len(t_body["reasoning_steps"]) >= 1

        chat = client.post("/api/chat", json={"message": f"Why was {txn_id} {sub_body['status']}?"})
        assert chat.status_code == 200
        assert len(chat.json()["response"]) > 0


# =============================================================================
# 4. End-to-End Password Recovery & Re-Auth Journey (100 journeys)
# =============================================================================
class TestE2EPasswordRecoveryJourney:
    @pytest.mark.parametrize("idx", range(100))
    def test_forgot_otp_reset_and_relogin_journey(self, idx):
        if idx < 15:
            email, _ = _register_and_login(idx, "rec", fresh=True)
            old_pw = f"E2ESecret@{idx:03d}"
            new_pw = f"RotatedPass@{idx:03d}"

            fp = client.post("/api/auth/forgot-password", json={"email": email})
            assert fp.status_code == 200

            with DB.get_connection() as conn, conn.cursor() as cur:
                cur.execute("SELECT otp_code FROM otps WHERE email = %s ORDER BY id DESC LIMIT 1", (email,))
                otp = cur.fetchone()["otp_code"]

            ver = client.post("/api/auth/verify-otp", json={"email": email, "otp": otp})
            assert ver.status_code == 200
            reset_tok = ver.json()["reset_token"]

            assert client.post("/api/auth/verify-otp", json={"email": email, "otp": otp}).status_code == 400
            rst = client.post("/api/auth/reset-password", json={"reset_token": reset_tok, "new_password": new_pw})
            assert rst.status_code == 200

            assert client.post("/api/auth/login", json={"email": email, "password": old_pw}).status_code == 401
            relogin = client.post("/api/auth/login", json={"email": email, "password": new_pw})
            assert relogin.status_code == 200
            new_headers = {"Authorization": f"Bearer {relogin.json()['access_token']}"}
            assert client.get("/api/personal/expenses", headers=new_headers).status_code == 200
        else:
            email, headers = _register_and_login(idx, "rec_shared", fresh=False)
            fp = client.post("/api/auth/forgot-password", json={"email": email})
            assert fp.status_code == 200
            with DB.get_connection() as conn, conn.cursor() as cur:
                cur.execute("SELECT otp_code FROM otps WHERE email = %s ORDER BY id DESC LIMIT 1", (email,))
                otp = cur.fetchone()["otp_code"]
            ver = client.post("/api/auth/verify-otp", json={"email": email, "otp": otp})
            assert ver.status_code == 200 and ver.json()["reset_token"]
            assert client.post("/api/auth/verify-otp", json={"email": email, "otp": otp}).status_code == 400
            assert client.get("/api/personal/expenses", headers=headers).status_code == 200


# =============================================================================
# 5. End-to-End Multi-User Isolation & Full System Flow (100 journeys)
# =============================================================================
class TestE2EMultiUserFullSystemJourney:
    @pytest.mark.parametrize("idx", range(100))
    def test_two_users_isolated_across_tracker_ledger_and_governance(self, idx):
        _, h_a = _register_and_login(idx, "usera", fresh=(idx < 5))
        _, h_b = _register_and_login(idx, "userb", fresh=(idx < 5))

        exp_a = client.post(
            "/api/personal/add-expense",
            headers=h_a,
            json={"amount": 19.99, "category": "Food", "description": f"A-meal-{idx}", "date": "2026-12-12"},
        ).json()["id"]
        exp_b = client.post(
            "/api/personal/add-expense",
            headers=h_b,
            json={"amount": 88.50, "category": "Health", "description": f"B-med-{idx}", "date": "2026-12-12"},
        ).json()["id"]

        client.post(
            "/api/ledger/add",
            headers=h_a,
            json={"friend_name": "Sam", "amount": 40.0, "type": "lent", "description": "A-lent", "date": "2026-12-12"},
        )

        a_exps = client.get("/api/personal/expenses", headers=h_a).json()["expenses"]
        b_exps = client.get("/api/personal/expenses", headers=h_b).json()["expenses"]
        assert [e["id"] for e in a_exps] == [exp_a]
        assert [e["id"] for e in b_exps] == [exp_b]
        assert len(client.get("/api/ledger/records", headers=h_b).json()["records"]) == 0

        sub = client.post(
            "/api/submit-receipt",
            files={"file": (f"full_{idx}.jpg", b"\xff\xd8\xff\xe0img", "image/jpeg")},
        )
        assert sub.status_code == 200
        assert client.get(f"/api/get-xai-reasoning/{sub.json()['transaction_id']}").status_code == 200
