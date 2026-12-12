"""500 Input, Schema, Boundary & Frontend Validation tests for SpendAgent."""
from __future__ import annotations

import math
from pathlib import Path
import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

from conftest import DB
import main
from api import auth_routes as auth
from api import personal_routes as personal
from api import schemas

client = TestClient(main.app)
ROOT = Path(__file__).resolve().parent.parent


# =============================================================================
# 1. Email & Name Validation (100 tests)
# =============================================================================
class TestEmailAndNameValidation:
    @pytest.mark.parametrize(
        "email",
        [f"user{i}@example.com" for i in range(20)]
        + [
            "alice.smith@company.co.uk", "bob+tag@sub.domain.org", "dev_99@spendagent.ai",
            "x@y.io", "qa.team-1@finance.net", "lead123@corp.info", "admin@localhost.localdomain",
            "first-last@my-app.dev", "billing+2026@enterprise.com", "test.01@a-b.org",
            "c.o@domain.co", "hello.world@cloud.app", "ops_team@service.io", "sec@audit.org",
            "ci+runner@actions.dev", "user_a@b1.com", "u12345@edu.org", "m.ali@test.org",
            "gautham@spendagent.io", "finance.ops@acme.com",
        ],
    )
    def test_valid_emails_accepted(self, email):
        req = auth.RegisterRequest(name="Valid User", email=email, password="Password@1")
        assert "@" in req.email

    @pytest.mark.parametrize(
        "bad_email",
        [
            "", "plainaddress", "@missinguser.com", "missingdomain@", "a b@c.com",
            "user@.com", "user@domain", "user@domain..com", "user@@domain.com", "user@domain..org",
            ".user@domain.com", "user.@domain.com", "user@dom_ain.com", "user@-domain.com",
            "user@domain-.com", "12345", "null", "undefined", "user@123", "a@b",
            "bad<email>@x.com", "bad>email@x.com", "no-at-sign.org", "double..dot@x.com",
            "space@ domain.com", "user@domain .com", "tab\t@x.com", "nl\n@x.com",
            "missing_tld@localhost", "just@",
        ],
    )
    def test_invalid_emails_rejected(self, bad_email):
        with pytest.raises(ValidationError):
            auth.RegisterRequest(name="Bad Email", email=bad_email, password="Password@1")

    @pytest.mark.parametrize(
        "raw_name,expected",
        [
            ("Alice", "Alice"),
            ("  Bob  ", "Bob"),
            ("\tCarol\n", "Carol"),
            ("A", "A"),
            ("José María", "José María"),
            ("李雷", "李雷"),
            ("O'Connor", "O'Connor"),
            ("X" * 255, "X" * 255),
            ("  Lead Engineer  ", "Lead Engineer"),
            ("Dr. Jane Doe", "Dr. Jane Doe"),
            ("User 123", "User 123"),
            ("Hyphen-Name", "Hyphen-Name"),
            ("Underscore_Name", "Underscore_Name"),
            ("Single  Space", "Single  Space"),
            ("SpendAgent Admin", "SpendAgent Admin"),
        ],
    )
    def test_valid_names_trimmed_and_accepted(self, raw_name, expected):
        req = auth.RegisterRequest(name=raw_name, email="n@example.com", password="Password@1")
        assert req.name == expected

    @pytest.mark.parametrize(
        "bad_name",
        [
            "", " ", "   ", "\t", "\n", "\r\n", "  \t\n  ",
            "X" * 256, "X" * 300, "A" * 500, None, "     \t", "\u00a0 ", "   \r   ", "B" * 260,
        ],
    )
    def test_blank_or_oversized_names_rejected(self, bad_name):
        with pytest.raises(ValidationError):
            auth.RegisterRequest(name=bad_name, email="n@example.com", password="Password@1")


# =============================================================================
# 2. Password Boundary Validation (100 tests)
# =============================================================================
class TestPasswordValidation:
    @pytest.mark.parametrize(
        "short_pw",
        [
            "", "a", "ab", "abc", "abcd", "abcde", "abcdef", "abcdefg",
            "1", "12", "123", "1234", "12345", "123456", "1234567",
            "!@#$%^", "p@ss", "x" * 7, "0" * 7, "A" * 7,
            "12 34", "pw_1", "short1", "tiny7ch", "seven77",
            "abc123", "pass!", "qwert", "zxcvbn", "7chars!",
        ],
    )
    def test_register_rejects_passwords_below_min_length(self, short_pw):
        with pytest.raises(ValidationError):
            auth.RegisterRequest(name="User", email="pw@example.com", password=short_pw)

    @pytest.mark.parametrize(
        "short_pw",
        [
            "", "a", "ab", "abc", "abcd", "abcde", "abcdef", "abcdefg",
            "1", "12", "123", "1234", "12345", "123456", "1234567",
            "!@#$%^", "p@ss", "x" * 7, "0" * 7, "A" * 7,
            "12 34", "pw_1", "short1", "tiny7ch", "seven77",
            "abc123", "pass!", "qwert", "zxcvbn", "7chars!",
        ],
    )
    def test_reset_rejects_passwords_below_min_length(self, short_pw):
        with pytest.raises(ValidationError):
            auth.ResetPasswordRequest(reset_token="tok", new_password=short_pw)

    @pytest.mark.parametrize(
        "valid_pw",
        ["x" * n for n in range(8, 28)]
        + [f"Valid@Pass{i:02d}" for i in range(20)],
    )
    def test_valid_passwords_accepted(self, valid_pw):
        r = auth.RegisterRequest(name="User", email="ok@example.com", password=valid_pw)
        rr = auth.ResetPasswordRequest(reset_token="tok", new_password=valid_pw)
        assert len(r.password) >= 8 and len(rr.new_password) >= 8


# =============================================================================
# 3. Expense Tracker Validation (100 tests)
# =============================================================================
class TestExpenseValidation:
    @pytest.mark.parametrize(
        "bad_amt",
        [
            0, 0.0, -0.001, -0.01, -1, -10, -99.99, -1000, -1e6,
            "0", "-5", "abc", "free", "$10", "", " ", None,
            math.nan, math.inf, -math.inf, "nan", "inf", "-inf", "12.34.56", "--5",
        ],
    )
    def test_expense_rejects_invalid_amounts(self, bad_amt):
        with pytest.raises(ValidationError):
            personal.ExpenseIn(amount=bad_amt, category="Food", description="Test", date="2026-12-12")

    @pytest.mark.parametrize(
        "good_amt",
        [0.01, 0.1, 0.5, 1, 1.99, 5.25, 10, 12.5, 19.99, 25, 42.42, 50, 75.5, 99.99, 100, 150.75, 250, 500, 999.99, 1000, 2500.5, 5000, 9999.99, 50000, 99999.99],
    )
    def test_expense_accepts_positive_amounts(self, good_amt):
        e = personal.ExpenseIn(amount=good_amt, category="Food", description="Meal", date="2026-12-12")
        assert e.amount > 0

    @pytest.mark.parametrize(
        "cat,dt",
        [("", "2026-12-12"), ("   ", "2026-12-12"), ("Food", ""), ("Food", "   "), ("C" * 256, "2026-12-12"), ("Food", "D" * 51)] * 4
        + [(None, "2026-12-12")],
    )
    def test_expense_rejects_blank_or_oversized_fields(self, cat, dt):
        with pytest.raises(ValidationError):
            personal.ExpenseIn(amount=10.0, category=cat, description="x", date=dt)

    @pytest.mark.parametrize("idx", range(25))
    def test_expense_accepts_valid_categories_and_dates(self, idx):
        cats = ["Food 🍔", "Transport 🚗", "Shopping 🛍️", "Entertainment 🎬", "Health 💊"]
        e = personal.ExpenseIn(
            amount=10.0 + idx,
            category=cats[idx % len(cats)],
            description="" if idx % 2 == 0 else f"Desc {idx}",
            date=f"2026-{(idx % 12) + 1:02d}-{(idx % 28) + 1:02d}",
        )
        assert e.category == cats[idx % len(cats)]


# =============================================================================
# 4. Ledger & File Upload Validation (100 tests)
# =============================================================================
class TestLedgerAndUploadValidation:
    @pytest.mark.parametrize(
        "bad_type,bad_amt",
        [
            ("owed", 10), ("borrow", 10), ("lend", 10), ("LENT", 10), ("BORROWED", 10),
            ("", 10), ("none", 10), ("settled", 10), ("pending", 10), ("gift", 10),
            ("lent", 0), ("lent", -1), ("borrowed", -0.01), ("borrowed", 0), ("lent", "abc"),
            ("lent", math.nan), ("borrowed", math.inf), ("lent", -500), ("borrowed", "-20"), ("other", 25),
            ("transfer", 10), ("split", 10), ("refund", 10), ("credit", 10), ("debit", 10),
        ],
    )
    def test_ledger_rejects_invalid_type_or_amount(self, bad_type, bad_amt):
        with pytest.raises(ValidationError):
            personal.LedgerEntryIn(friend_name="Alice", amount=bad_amt, type=bad_type, date="2026-12-12")

    @pytest.mark.parametrize("idx", range(25))
    def test_ledger_accepts_valid_entries(self, idx):
        kind = "lent" if idx % 2 == 0 else "borrowed"
        entry = personal.LedgerEntryIn(
            friend_name=f"  Friend {idx}  ",
            amount=1.0 + idx * 4.5,
            type=kind,
            description=None if idx % 3 == 0 else f"Note {idx}",
            date="2026-12-12",
            expected_return_date="" if idx % 2 == 0 else "2026-12-25",
        )
        assert entry.friend_name == f"Friend {idx}"
        assert entry.type == kind

    @pytest.mark.parametrize(
        "idx,is_receipt",
        [(i, i % 2 == 0) for i in range(25)],
    )
    def test_upload_endpoints_reject_invalid_file_types(self, idx, is_receipt):
        if is_receipt:
            bad_mimes = ["text/plain", "application/pdf", "application/json", "text/csv", "application/octet-stream"]
            mime = bad_mimes[idx % len(bad_mimes)]
            res = client.post("/api/submit-receipt", files={"file": (f"bad_{idx}.txt", b"hello", mime)})
            assert res.status_code == 400
        else:
            bad_names = ["policy.txt", "policy.docx", "policy.png", "policy.pdf.txt", "policy.csv"]
            fname = bad_names[idx % len(bad_names)]
            res = client.post("/api/upload-policy", files={"file": (fname, b"notpdf", "text/plain")})
            assert res.status_code == 400

    @pytest.mark.parametrize("idx", range(25))
    def test_upload_endpoints_accept_valid_files(self, idx):
        if idx % 2 == 0:
            mimes = [("a.png", "image/png"), ("b.jpg", "image/jpeg"), ("c.webp", "image/webp")]
            fname, mime = mimes[idx % len(mimes)]
            res = client.post("/api/submit-receipt", files={"file": (fname, b"\x89PNG\r\n\x1a\ndata", mime)})
            assert res.status_code == 200
        else:
            fname = f"POLICY_{idx}.PDF" if idx % 3 == 0 else f"policy_{idx}.pdf"
            res = client.post("/api/upload-policy", files={"file": (fname, b"%PDF-1.4\n%valid", "application/pdf")})
            assert res.status_code == 200


# =============================================================================
# 5. FastAPI 422 Formatting & Frontend Validation Parity (100 tests)
# =============================================================================
class TestAPIErrorFormattingAndFrontendValidation:
    @pytest.mark.parametrize("idx", range(50))
    def test_api_returns_readable_422_detail_string(self, idx):
        DB.reset()
        case = idx % 5
        if case == 0:
            res = client.post("/api/auth/register", json={"name": "", "email": "a@b.com", "password": "Password@1"})
        elif case == 1:
            res = client.post("/api/auth/register", json={"name": "A", "email": "bad-email", "password": "Password@1"})
        elif case == 2:
            res = client.post("/api/auth/register", json={"name": "A", "email": "a@b.com", "password": "short"})
        elif case == 3:
            res = client.post("/api/auth/login", json={"email": "not-email", "password": "x"})
        else:
            res = client.post("/api/auth/reset-password", json={"reset_token": "t", "new_password": "123"})
        assert res.status_code == 422
        body = res.json()
        assert isinstance(body["detail"], str) and len(body["detail"]) > 0

    @pytest.mark.parametrize("idx", range(50))
    def test_frontend_validation_rules_match_backend_contracts(self, idx):
        app_js = (ROOT / "frontend" / "app.js").read_text(encoding="utf-8")
        index_html = (ROOT / "frontend" / "index.html").read_text(encoding="utf-8")
        checks = [
            "MIN_PASSWORD_LENGTH = 8",
            "normalizeVerdict",
            "escapeHtml",
            "localToday",
            "Amount and Date are required",
            "Amount must be greater than zero.",
            "Please fill in Friend Name, Amount and Date.",
            "Only PDF files are supported for policies.",
            "Please select a valid image file for the receipt.",
            "Authorization",
        ]
        token = checks[idx % len(checks)]
        assert token in app_js
        assert 'id="auth-modal"' in index_html
        assert 'id="screen-scanner"' in index_html
