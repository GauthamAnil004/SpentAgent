"""500 Unit & API tests for SpendAgent backend schemas, auth, personal finance, ledger, and AI governance."""
from __future__ import annotations

from datetime import timedelta
import itertools
import pytest
from fastapi.testclient import TestClient
from jose import JWTError, jwt
from pydantic import ValidationError

from conftest import DB
import main
from api import auth_routes as auth
from api import routes as gov_routes
from api import schemas
from core import agent_orchestrator

client = TestClient(main.app)


_USER_CACHE: dict[str, dict[str, str]] = {}


def _auth_headers(email: str, name: str = "Test User", password: str = "Secret@123") -> dict[str, str]:
    with DB.lock:
        DB.conn.execute("DELETE FROM friend_ledger")
        DB.conn.execute("DELETE FROM personal_expenses")
        DB.conn.commit()
        row = DB.conn.execute("SELECT id FROM users WHERE email = ?", (email,)).fetchone()
    if row is None or email not in _USER_CACHE:
        client.post("/api/auth/register", json={"name": name, "email": email, "password": password})
        res = client.post("/api/auth/login", json={"email": email, "password": password})
        _USER_CACHE[email] = {"Authorization": f"Bearer {res.json()['access_token']}"}
    return _USER_CACHE[email]


# =============================================================================
# 1. Schemas & Models (100 tests)
# =============================================================================
class TestSchemasAndModels:
    @pytest.mark.parametrize(
        "idx,category,amount",
        [
            (i, cat, amt)
            for i, (cat, amt) in enumerate(
                itertools.islice(
                    itertools.product(
                        ["travel", "meals", "software", "office_supplies", "other", None],
                        [0.01, 1.5, 12.99, 50.0, 125.75, 499.99, 1000.0, "45.50", "9.99"],
                    ),
                    50,
                )
            )
        ],
    )
    def test_parsed_receipt_data_accepts_valid_inputs(self, idx, category, amount):
        rec = schemas.ParsedReceiptData(
            merchant=f"Vendor-{idx}",
            amount=amount,
            date="2026-12-12",
            description=f"Expense item {idx}",
            category=category,
        )
        assert rec.merchant == f"Vendor-{idx}"
        assert rec.amount == float(amount)

    @pytest.mark.parametrize("idx", range(20))
    def test_audit_trace_and_compliance_models(self, idx):
        verdict = "approved" if idx % 2 == 0 else "flagged"
        steps = [
            schemas.ReasoningStep(step_number=s, observation=f"obs {s}", conclusion=f"conc {s}")
            for s in range(1, (idx % 4) + 2)
        ]
        trace = schemas.AuditTraceResponse(
            transaction_id=f"txn-{idx:03d}",
            status=verdict,
            policy_citation=f"Policy Section {idx}",
            reasoning=f"Reasoning for trace {idx}",
            reasoning_steps=steps,
            confidence_score=0.5 + (idx % 5) * 0.1,
        )
        assert trace.status.value == verdict
        assert len(trace.reasoning_steps) == len(steps)
        req = schemas.ComplianceRequest(
            transaction_id=f"txn-{idx:03d}",
            merchant=f"M-{idx}",
            amount=10.0 + idx,
            date="2026-12-12",
            description="Business expense",
        )
        assert req.amount == 10.0 + idx

    @pytest.mark.parametrize(
        "raw,expected",
        [
            ("approved", "approved"),
            ("APPROVED", "approved"),
            (" Approved ", "approved"),
            ("aPpRoVeD", "approved"),
            ("approved\n", "approved"),
            ("\tapproved", "approved"),
            ("flagged", "flagged"),
            ("FLAGGED", "flagged"),
            ("rejected", "flagged"),
            ("REJECTED", "flagged"),
            ("pending", "flagged"),
            ("unknown", "flagged"),
            ("", "flagged"),
            (None, "flagged"),
            ("approve", "flagged"),
            ("yes", "flagged"),
            ("ok", "flagged"),
            ("true", "flagged"),
            ("1", "flagged"),
            ("0", "flagged"),
            ("declined", "flagged"),
            ("hold", "flagged"),
            ("review", "flagged"),
            ("warning", "flagged"),
            ("error", "flagged"),
            ("pass", "flagged"),
            ("fail", "flagged"),
            ("manual_review", "flagged"),
            ("denied", "flagged"),
            ("needs_review", "flagged"),
        ],
    )
    def test_normalize_verdict(self, raw, expected):
        assert gov_routes.normalize_verdict(raw) == expected


# =============================================================================
# 2. Password Hashing & JWT Tokens (100 tests)
# =============================================================================
class TestPasswordAndJWT:
    @pytest.mark.parametrize(
        "pw",
        [
            "Secret@123",
            "SpendAgent2026!",
            "12345678",
            "a" * 72,
            "a" * 73,
            "a" * 100,
            "a" * 150,
            "пароль日本語🔒",
            "P@ssw0rd!#$%^&*()",
            "   spaces   ",
            "unicode_éàüö_pass",
            "emoji_🚀_auth_99",
            "MixEdCaSe98765",
            "tab\tnewline\npass",
            "quotes'and\"double",
            "slash/and\\back",
            "dot.comma,colon:semi;",
            "brackets[0]{1}(2)",
            "tilde~tick`pipe|",
            "equals=plus+minus-",
            "long_secret_" + "x" * 90,
            "another_pw_123456",
            "alpha_beta_gamma_88",
            "zero_0_one_1_two_2",
            "final_hash_case_25",
        ],
    )
    def test_password_hash_and_verify_round_trip(self, pw):
        hashed = auth.get_password_hash(pw)
        assert hashed != pw
        assert auth.verify_password(pw, hashed) is True
        assert auth.verify_password(pw + "!", hashed) is False
        assert auth.verify_password(pw, "malformed-bcrypt-hash") is False

    @pytest.mark.parametrize("minutes", [1, 5, 10, 15, 30, 45, 60, 90, 120, 180, 240, 360, 480, 720, 1440, 2880, 4320, 10080, 20160, 43200, 2, 7, 13, 21, 55])
    def test_jwt_create_and_decode_lifetimes(self, minutes):
        payload = {"sub": f"user{minutes}@example.com", "name": f"User {minutes}"}
        snapshot = payload.copy()
        tok = auth.create_access_token(payload, timedelta(minutes=minutes))
        assert payload == snapshot
        decoded = jwt.decode(tok, auth.JWT_SECRET_KEY, algorithms=[auth.ALGORITHM])
        assert decoded["sub"] == f"user{minutes}@example.com"
        assert decoded["name"] == f"User {minutes}"
        assert "exp" in decoded

    @pytest.mark.parametrize("case_idx", range(50))
    def test_get_current_user_id_auth_checks(self, case_idx):
        if case_idx < 10:
            with pytest.raises(auth.HTTPException) as exc:
                auth.get_current_user_id(None)
            assert exc.value.status_code == 401
        elif case_idx < 20:
            bad_headers = [
                "Token abc", "Basic xyz", "Bearer", "Bearer a b", "bearer",
                "JWT tok", "Auth abc", "abc", "Bearer ", "   ",
            ]
            with pytest.raises(auth.HTTPException) as exc:
                auth.get_current_user_id(bad_headers[case_idx - 10])
            assert exc.value.status_code == 401
        elif case_idx < 30:
            tok = auth.create_access_token({"sub": f"r{case_idx}@example.com", "type": "reset"}, timedelta(minutes=5))
            with pytest.raises(auth.HTTPException) as exc:
                auth.get_current_user_id(f"Bearer {tok}")
            assert exc.value.status_code == 401
        elif case_idx < 40:
            tok = jwt.encode({"sub": "a@b.com"}, f"wrong-key-{case_idx}", algorithm=auth.ALGORITHM)
            with pytest.raises(auth.HTTPException) as exc:
                auth.get_current_user_id(f"Bearer {tok}")
            assert exc.value.status_code == 401
        else:
            DB.reset()
            email = f"valid{case_idx}@spendagent.io"
            client.post("/api/auth/register", json={"name": f"Valid {case_idx}", "email": email, "password": "Password@1"})
            tok = auth.create_access_token({"sub": email}, timedelta(minutes=15))
            uid = auth.get_current_user_id(f"Bearer {tok}")
            assert isinstance(uid, int) and uid > 0


# =============================================================================
# 3. Auth Endpoints (100 tests)
# =============================================================================
class TestAuthEndpoints:
    @pytest.mark.parametrize("idx", range(25))
    def test_register_endpoint_behavior(self, idx):
        DB.reset()
        email = f"reg{idx}@spendagent.io"
        res = client.post("/api/auth/register", json={"name": f"User {idx}", "email": email, "password": f"Pass@{idx:03d}"})
        assert res.status_code == 200
        assert res.json()["message"] == "Account created successfully"
        if idx < 5:
            dup = client.post("/api/auth/register", json={"name": f"Dup {idx}", "email": email, "password": f"Pass@{idx:03d}"})
            assert dup.status_code == 400
            assert dup.json()["detail"] == "Email already registered"
        else:
            res2 = client.post("/api/auth/register", json={"name": f"User2 {idx}", "email": f"alt{idx}@spendagent.io", "password": f"Pass@{idx:03d}"})
            assert res2.status_code == 200

    @pytest.mark.parametrize("idx", range(25))
    def test_login_endpoint_behavior(self, idx):
        DB.reset()
        email = f"login{idx}@spendagent.io"
        pw = f"SecretPass@{idx:02d}"
        client.post("/api/auth/register", json={"name": f"Login {idx}", "email": email, "password": pw})
        if idx < 15:
            res = client.post("/api/auth/login", json={"email": email, "password": pw})
            assert res.status_code == 200
            body = res.json()
            assert body["token_type"] == "bearer"
            assert body["name"] == f"Login {idx}"
            assert body["access_token"]
        else:
            wrong_pw = "WrongPass@99" if idx % 2 == 0 else pw
            target_email = email if idx % 2 == 0 else f"missing{idx}@spendagent.io"
            res = client.post("/api/auth/login", json={"email": target_email, "password": wrong_pw})
            assert res.status_code == 401
            assert res.json()["detail"] == "Invalid email or password"

    @pytest.mark.parametrize("idx", range(25))
    def test_forgot_and_verify_otp_flow(self, idx):
        DB.reset()
        email = f"otp{idx}@spendagent.io"
        if idx < 5:
            res = client.post("/api/auth/forgot-password", json={"email": email})
            assert res.status_code == 404
        else:
            client.post("/api/auth/register", json={"name": f"OTP {idx}", "email": email, "password": "OldPassword@1"})
            fp = client.post("/api/auth/forgot-password", json={"email": email})
            assert fp.status_code == 200
            with DB.get_connection() as conn, conn.cursor() as cur:
                cur.execute("SELECT otp_code FROM otps WHERE email = %s ORDER BY id DESC LIMIT 1", (email,))
                otp = cur.fetchone()["otp_code"]
            if idx < 20:
                vr = client.post("/api/auth/verify-otp", json={"email": email, "otp": otp})
                assert vr.status_code == 200
                assert vr.json()["reset_token"]
            else:
                vr = client.post("/api/auth/verify-otp", json={"email": email, "otp": "000000" if otp != "000000" else "999999"})
                assert vr.status_code == 400

    @pytest.mark.parametrize("idx", range(25))
    def test_reset_password_flow(self, idx):
        DB.reset()
        email = f"rst{idx}@spendagent.io"
        client.post("/api/auth/register", json={"name": f"Rst {idx}", "email": email, "password": "OldPassword@1"})
        if idx < 15:
            tok = auth.create_access_token({"sub": email, "type": "reset"}, timedelta(minutes=10))
            new_pw = f"NewPassword@{idx:02d}"
            rr = client.post("/api/auth/reset-password", json={"reset_token": tok, "new_password": new_pw})
            assert rr.status_code == 200
            lg = client.post("/api/auth/login", json={"email": email, "password": new_pw})
            assert lg.status_code == 200
        else:
            bad_tok = auth.create_access_token({"sub": email}, timedelta(minutes=10)) if idx % 2 == 0 else "not.a.jwt"
            rr = client.post("/api/auth/reset-password", json={"reset_token": bad_tok, "new_password": "NewPassword@99"})
            assert rr.status_code == 401


# =============================================================================
# 4. Personal Finance API (100 tests)
# =============================================================================
class TestPersonalFinanceAPI:
    @pytest.mark.parametrize("idx", range(30))
    def test_add_expense_endpoint(self, idx):
        headers = _auth_headers("exp_shared@spendagent.io")
        cats = ["Food", "Transport", "Shopping", "Entertainment", "Health", "Education", "Other"]
        res = client.post(
            "/api/personal/add-expense",
            headers=headers,
            json={
                "amount": round(1.25 + idx * 3.5, 2),
                "category": cats[idx % len(cats)],
                "description": f"Expense note {idx}",
                "date": f"2026-12-{(idx % 28) + 1:02d}",
            },
        )
        assert res.status_code == 200
        assert isinstance(res.json()["id"], int)

    @pytest.mark.parametrize("idx", range(25))
    def test_get_expenses_endpoint(self, idx):
        headers = _auth_headers("exp_shared@spendagent.io")
        count = idx % 4
        for j in range(count):
            client.post(
                "/api/personal/add-expense",
                headers=headers,
                json={"amount": 10.0 + j, "category": "Food", "description": f"Item {j}", "date": f"2026-12-{10 + j:02d}"},
            )
        res = client.get("/api/personal/expenses", headers=headers)
        assert res.status_code == 200
        assert len(res.json()["expenses"]) == count

    @pytest.mark.parametrize("idx", range(25))
    def test_delete_expense_endpoint(self, idx):
        headers = _auth_headers("exp_shared@spendagent.io")
        added = client.post(
            "/api/personal/add-expense",
            headers=headers,
            json={"amount": 15.0, "category": "Food", "description": "Lunch", "date": "2026-12-12"},
        ).json()
        if idx < 15:
            d = client.delete(f"/api/personal/expense/{added['id']}", headers=headers)
            assert d.status_code == 200
        else:
            d = client.delete(f"/api/personal/expense/{added['id'] + 999}", headers=headers)
            assert d.status_code == 404

    @pytest.mark.parametrize("idx", range(20))
    def test_analyze_expenses_endpoint(self, idx):
        headers = _auth_headers("exp_shared@spendagent.io")
        if idx % 2 == 1:
            client.post(
                "/api/personal/add-expense",
                headers=headers,
                json={"amount": 42.0, "category": "Transport", "description": "Cab", "date": "2026-12-12"},
            )
        res = client.get("/api/personal/analyze", headers=headers)
        assert res.status_code == 200
        assert isinstance(res.json()["analysis"], str) and len(res.json()["analysis"]) > 5


# =============================================================================
# 5. Friend Ledger & AI Governance API (100 tests)
# =============================================================================
class TestGovernanceAndLedgerAPI:
    @pytest.mark.parametrize("idx", range(25))
    def test_add_ledger_entry_endpoint(self, idx):
        headers = _auth_headers("led_shared@spendagent.io")
        kind = "lent" if idx % 2 == 0 else "borrowed"
        res = client.post(
            "/api/ledger/add",
            headers=headers,
            json={
                "friend_name": f"Friend {idx}",
                "amount": round(5.0 + idx * 2.5, 2),
                "type": kind,
                "description": f"Split {idx}",
                "date": "2026-12-12",
                "expected_return_date": "2026-12-30" if idx % 3 == 0 else "",
            },
        )
        assert res.status_code == 200
        assert isinstance(res.json()["id"], int)

    @pytest.mark.parametrize("idx", range(25))
    def test_ledger_records_settle_delete(self, idx):
        headers = _auth_headers("led_shared@spendagent.io")
        eid = client.post(
            "/api/ledger/add",
            headers=headers,
            json={"friend_name": "Alex", "amount": 25.0, "type": "lent", "description": "Lunch", "date": "2026-12-12"},
        ).json()["id"]
        recs = client.get("/api/ledger/records", headers=headers)
        assert recs.status_code == 200 and len(recs.json()["records"]) == 1
        if idx < 15:
            assert client.patch(f"/api/ledger/settle/{eid}", headers=headers).status_code == 200
            assert client.delete(f"/api/ledger/delete/{eid}", headers=headers).status_code == 200
        else:
            assert client.patch(f"/api/ledger/settle/{eid + 500}", headers=headers).status_code == 404

    @pytest.mark.parametrize("idx", range(25))
    def test_receipt_policy_xai_chat_routes(self, idx):
        kind = idx % 4
        if kind == 0:
            res = client.post(
                "/api/submit-receipt",
                files={"file": (f"receipt_{idx}.png", b"\x89PNG\r\n\x1a\nfakeimg", "image/png")},
            )
            assert res.status_code == 200
            assert res.json()["status"] in {"approved", "flagged"}
        elif kind == 1:
            sub = client.post(
                "/api/submit-receipt",
                files={"file": (f"receipt_{idx}.jpg", b"\xff\xd8\xff\xe0fakejpg", "image/jpeg")},
            ).json()
            trace = client.get(f"/api/get-xai-reasoning/{sub['transaction_id']}")
            assert trace.status_code == 200
            assert trace.json()["transaction_id"] == sub["transaction_id"]
        elif kind == 2:
            res = client.post(
                "/api/upload-policy",
                files={"file": (f"policy_{idx}.pdf", b"%PDF-1.4\n%test", "application/pdf")},
            )
            assert res.status_code == 200
            assert "indexed" in res.json()["message"].lower()
        else:
            res = client.post("/api/chat", json={"message": f"What is the meal limit? #{idx}"})
            assert res.status_code == 200
            assert isinstance(res.json()["response"], str)

    @pytest.mark.parametrize("idx", range(25))
    def test_health_and_compliance_evaluation(self, idx):
        hc = client.get("/")
        assert hc.status_code == 200
        assert hc.json()["status"] == "ok"
        amt = 20.0 + idx * 5.0
        res = agent_orchestrator.evaluate_compliance(
            {"merchant": f"Shop {idx}", "amount": amt, "date": "2026-12-12", "description": "Supplies"},
            "Section 4.2: Meals under $50 approved.",
        )
        assert res["status"] == ("approved" if amt <= 50.0 else "flagged")
        assert len(res["reasoning_steps"]) >= 1
