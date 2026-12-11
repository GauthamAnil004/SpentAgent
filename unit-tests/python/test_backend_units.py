import time
from datetime import timedelta

import pytest
from jose import jwt, JWTError
from pydantic import ValidationError

from api import schemas
from api import auth_routes as auth


# ---------------- Schemas ----------------
def receipt(**kw):
    base = dict(merchant="Uber", amount=12.5, date="2026-01-01", description="Ride")
    base.update(kw)
    return base

def test_ut_be_01_parsed_receipt_accepts_valid_data():
    r = schemas.ParsedReceiptData(**receipt())
    assert r.merchant == "Uber" and r.amount == 12.5 and r.category is None

def test_ut_be_02_parsed_receipt_requires_merchant():
    d = receipt(); del d["merchant"]
    with pytest.raises(ValidationError):
        schemas.ParsedReceiptData(**d)

def test_ut_be_03_parsed_receipt_coerces_numeric_string_amount():
    assert schemas.ParsedReceiptData(**receipt(amount="45.5")).amount == 45.5

def test_ut_be_04_parsed_receipt_rejects_non_numeric_amount():
    with pytest.raises(ValidationError):
        schemas.ParsedReceiptData(**receipt(amount="abc"))

def test_ut_be_05_parsed_receipt_accepts_each_category():
    for c in ("travel", "meals", "software", "office_supplies", "other"):
        assert schemas.ParsedReceiptData(**receipt(category=c)).category.value == c

def test_ut_be_06_parsed_receipt_rejects_unknown_category():
    with pytest.raises(ValidationError):
        schemas.ParsedReceiptData(**receipt(category="gambling"))

def test_ut_be_07_upload_response_allows_missing_extracted_data_when_null():
    r = schemas.ReceiptUploadResponse(transaction_id="t", status="ok", extracted_data=None, message="m")
    assert r.extracted_data is None

def test_ut_be_08_upload_response_requires_transaction_id():
    with pytest.raises(ValidationError):
        schemas.ReceiptUploadResponse(status="ok", extracted_data=None, message="m")

def test_ut_be_09_compliance_verdict_has_only_approved_and_flagged():
    assert {v.value for v in schemas.ComplianceVerdict} == {"approved", "flagged"}

def test_ut_be_10_audit_trace_accepts_approved_status():
    t = schemas.AuditTraceResponse(transaction_id="t", status="approved", policy_citation="c",
        reasoning="r", reasoning_steps=[], confidence_score=0.9)
    assert t.status is schemas.ComplianceVerdict.APPROVED

def test_ut_be_11_audit_trace_rejects_status_rejected():
    # The web UI has a "rejected" badge, but the API model can never produce that status.
    with pytest.raises(ValidationError):
        schemas.AuditTraceResponse(transaction_id="t", status="rejected", policy_citation="c",
            reasoning="r", reasoning_steps=[], confidence_score=0.9)

def test_ut_be_12_reasoning_step_requires_integer_step_number():
    with pytest.raises(ValidationError):
        schemas.ReasoningStep(step_number="one", observation="o", conclusion="c")

def test_ut_be_13_audit_trace_keeps_step_order():
    steps = [dict(step_number=i, observation=f"o{i}", conclusion=f"c{i}") for i in (1, 2, 3)]
    t = schemas.AuditTraceResponse(transaction_id="t", status="flagged", policy_citation="c",
        reasoning="r", reasoning_steps=steps, confidence_score=0.5)
    assert [s.step_number for s in t.reasoning_steps] == [1, 2, 3]

def test_ut_be_14_compliance_request_requires_all_fields():
    with pytest.raises(ValidationError):
        schemas.ComplianceRequest(transaction_id="t", merchant="m", amount=1.0, date="d")


# ---------------- Password hashing ----------------
def test_ut_be_15_hash_is_not_the_plain_password():
    assert auth.get_password_hash("Secret@123") != "Secret@123"

def test_ut_be_16_correct_password_verifies():
    h = auth.get_password_hash("Secret@123")
    assert auth.verify_password("Secret@123", h) is True

def test_ut_be_17_wrong_password_does_not_verify():
    h = auth.get_password_hash("Secret@123")
    assert auth.verify_password("secret@123", h) is False

def test_ut_be_18_same_password_gives_different_salted_hashes():
    assert auth.get_password_hash("same") != auth.get_password_hash("same")

def test_ut_be_19_passwords_over_72_bytes_work_and_are_fully_checked():
    long_pw = "a" * 100
    h = auth.get_password_hash(long_pw)
    assert auth.verify_password(long_pw, h)
    assert not auth.verify_password("a" * 99 + "b", h)   # bcrypt alone would ignore bytes past 72

def test_ut_be_20_unicode_password_round_trips():
    h = auth.get_password_hash("пароль日本語🔒")
    assert auth.verify_password("пароль日本語🔒", h)


# ---------------- Access tokens ----------------
def test_ut_be_21_token_carries_the_subject_claim():
    tok = auth.create_access_token({"sub": "a@b.com", "name": "A"}, timedelta(minutes=5))
    p = jwt.decode(tok, auth.JWT_SECRET_KEY, algorithms=[auth.ALGORITHM])
    assert p["sub"] == "a@b.com" and p["name"] == "A"

def test_ut_be_22_token_default_lifetime_is_15_minutes():
    tok = auth.create_access_token({"sub": "a@b.com"})
    p = jwt.decode(tok, auth.JWT_SECRET_KEY, algorithms=[auth.ALGORITHM])
    assert 14 * 60 <= p["exp"] - time.time() <= 15 * 60 + 5

def test_ut_be_23_token_honours_a_custom_lifetime():
    tok = auth.create_access_token({"sub": "a@b.com"}, timedelta(hours=2))
    p = jwt.decode(tok, auth.JWT_SECRET_KEY, algorithms=[auth.ALGORITHM])
    assert 2 * 3600 - 60 <= p["exp"] - time.time() <= 2 * 3600 + 5

def test_ut_be_24_expired_token_is_rejected():
    tok = auth.create_access_token({"sub": "a@b.com"}, timedelta(seconds=-5))
    with pytest.raises(JWTError):
        jwt.decode(tok, auth.JWT_SECRET_KEY, algorithms=[auth.ALGORITHM])

def test_ut_be_25_token_signed_with_another_key_is_rejected():
    tok = jwt.encode({"sub": "a@b.com"}, "some-other-key", algorithm=auth.ALGORITHM)
    with pytest.raises(JWTError):
        jwt.decode(tok, auth.JWT_SECRET_KEY, algorithms=[auth.ALGORITHM])

def test_ut_be_26_login_token_lifetime_setting_is_24_hours():
    assert auth.ACCESS_TOKEN_EXPIRE_MINUTES == 24 * 60

def test_ut_be_27_create_access_token_does_not_modify_its_input():
    d = {"sub": "a@b.com"}
    auth.create_access_token(d, timedelta(minutes=1))
    assert d == {"sub": "a@b.com"}


# ---------------- Request models ----------------
def test_ut_be_28_register_rejects_an_invalid_email():
    with pytest.raises(ValidationError):
        auth.RegisterRequest(name="A", email="not-an-email", password="Secret@123")

def test_ut_be_29_register_accepts_a_valid_request():
    r = auth.RegisterRequest(name="A", email="a@example.com", password="Secret@123")
    assert r.email == "a@example.com"

def test_ut_be_30_login_requires_a_password():
    with pytest.raises(ValidationError):
        auth.LoginRequest(email="a@example.com")

def test_ut_be_31_verify_otp_requires_email_and_code():
    with pytest.raises(ValidationError):
        auth.VerifyOtpRequest(email="a@example.com")

def test_ut_be_32_reset_password_requires_token_and_new_password():
    with pytest.raises(ValidationError):
        auth.ResetPasswordRequest(reset_token="t")

def test_ut_be_33_register_enforces_a_minimum_password_length():
    # Expected rule: weak passwords such as a single character should be rejected.
    with pytest.raises(ValidationError):
        auth.RegisterRequest(name="A", email="a@example.com", password="x")


# ---------------- Rules added with the D-06 / D-02 fixes ----------------
def test_ut_be_34_register_accepts_exactly_the_minimum_password_length():
    r = auth.RegisterRequest(name="A", email="a@example.com", password="x" * auth.MIN_PASSWORD_LENGTH)
    assert len(r.password) == 8

def test_ut_be_35_register_rejects_a_blank_name():
    with pytest.raises(ValidationError):
        auth.RegisterRequest(name="   ", email="a@example.com", password="Secret@123")

def test_ut_be_36_register_strips_surrounding_spaces_from_the_name():
    assert auth.RegisterRequest(name="  Alex  ", email="a@example.com", password="Secret@123").name == "Alex"

def test_ut_be_37_reset_password_enforces_the_minimum_length():
    with pytest.raises(ValidationError):
        auth.ResetPasswordRequest(reset_token="t", new_password="short")

def test_ut_be_38_protected_routes_reject_a_missing_authorization_header():
    with pytest.raises(auth.HTTPException) as e:
        auth.get_current_user_id(None)
    assert e.value.status_code == 401

def test_ut_be_39_protected_routes_reject_a_password_reset_token():
    tok = auth.create_access_token({"sub": "a@b.com", "type": "reset"}, timedelta(minutes=5))
    with pytest.raises(auth.HTTPException) as e:
        auth.get_current_user_id(f"Bearer {tok}")
    assert e.value.status_code == 401

def test_ut_be_40_stored_hash_scheme_matches_the_deployed_service():
    # Hashes are bcrypt(sha256(password).hexdigest()); a different scheme would lock out existing users.
    import bcrypt, hashlib
    legacy = bcrypt.hashpw(hashlib.sha256(b"Secret@123").hexdigest().encode(), bcrypt.gensalt()).decode()
    assert auth.verify_password("Secret@123", legacy)
