from fastapi import APIRouter, HTTPException, Header
from pydantic import BaseModel, EmailStr, Field, StringConstraints
from typing import Annotated
from jose import jwt, JWTError
import os
import hashlib
import logging
import secrets
import string
from datetime import datetime, timedelta, timezone
import bcrypt
from db.database import get_connection

logger = logging.getLogger(__name__)

router = APIRouter(tags=["auth"])

JWT_SECRET_KEY = os.getenv("JWT_SECRET_KEY") or "spendagent_jwt_2026_xK9mP3qR7vL"
if not os.getenv("JWT_SECRET_KEY"):
    logger.warning("JWT_SECRET_KEY is not set; falling back to the default key in the source code. "
                   "Set JWT_SECRET_KEY in the environment so tokens cannot be forged.")
ALGORITHM = "HS256"
ACCESS_TOKEN_EXPIRE_MINUTES = 24 * 60
MIN_PASSWORD_LENGTH = 8

Password = Annotated[str, Field(min_length=MIN_PASSWORD_LENGTH)]


class RegisterRequest(BaseModel):
    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=255)]
    email: EmailStr
    password: Password

class LoginRequest(BaseModel):
    email: EmailStr
    password: str

class ForgotPasswordRequest(BaseModel):
    email: EmailStr

class VerifyOtpRequest(BaseModel):
    email: EmailStr
    otp: str

class ResetPasswordRequest(BaseModel):
    reset_token: str
    new_password: Password


def _prehash(password: str) -> bytes:
    """SHA-256 hex digest (64 ASCII bytes) of the password, so bcrypt's 72-byte
    input limit never truncates long passwords. This is the scheme the deployed
    service stores; changing it would lock out every existing user."""
    return hashlib.sha256(password.encode("utf-8")).hexdigest().encode("ascii")


def get_password_hash(password: str) -> str:
    return bcrypt.hashpw(_prehash(password), bcrypt.gensalt()).decode("utf-8")


def verify_password(plain_password: str, hashed_password: str) -> bool:
    try:
        return bcrypt.checkpw(_prehash(plain_password), hashed_password.encode("utf-8"))
    except ValueError:
        # Malformed stored hash
        return False


def create_access_token(data: dict, expires_delta: timedelta | None = None):
    to_encode = data.copy()
    expire = datetime.now(timezone.utc) + (expires_delta or timedelta(minutes=15))
    to_encode.update({"exp": expire})
    return jwt.encode(to_encode, JWT_SECRET_KEY, algorithm=ALGORITHM)


def get_current_user_id(authorization: str = Header(None)) -> int:
    """
    FastAPI dependency: validates the "Authorization: Bearer <token>" header
    and returns the id of the logged-in user. Raises 401 if the header is
    missing or malformed, the token is invalid, expired or a password-reset
    token, or the user no longer exists.
    """
    if not authorization:
        raise HTTPException(status_code=401, detail="Authorization header missing")

    parts = authorization.split()
    if len(parts) != 2 or parts[0].lower() != "bearer":
        raise HTTPException(status_code=401, detail="Invalid Authorization header format. Expected 'Bearer <token>'")

    try:
        payload = jwt.decode(parts[1], JWT_SECRET_KEY, algorithms=[ALGORITHM])
    except JWTError:
        raise HTTPException(status_code=401, detail="Invalid or expired token")

    email = payload.get("sub")
    if not email or payload.get("type") == "reset":
        raise HTTPException(status_code=401, detail="Invalid token")

    with get_connection() as conn, conn.cursor() as cursor:
        cursor.execute("SELECT id FROM users WHERE email = %s", (email,))
        user = cursor.fetchone()

    if not user:
        raise HTTPException(status_code=401, detail="Authenticated user not found")

    return user["id"]


@router.post("/auth/register")
def register(req: RegisterRequest):
    hashed_password = get_password_hash(req.password)
    with get_connection() as conn, conn.cursor() as cursor:
        cursor.execute(
            "INSERT INTO users (name, email, password_hash) VALUES (%s, %s, %s) "
            "ON CONFLICT (email) DO NOTHING RETURNING id",
            (req.name, req.email, hashed_password)
        )
        created = cursor.fetchone()

    if not created:
        raise HTTPException(status_code=400, detail="Email already registered")
    return {"message": "Account created successfully"}


@router.post("/auth/login")
def login(req: LoginRequest):
    with get_connection() as conn, conn.cursor() as cursor:
        cursor.execute("SELECT name, email, password_hash FROM users WHERE email = %s", (req.email,))
        user = cursor.fetchone()

    if not user or not verify_password(req.password, user["password_hash"]):
        raise HTTPException(status_code=401, detail="Invalid email or password")

    access_token = create_access_token(
        data={"sub": user["email"], "name": user["name"]},
        expires_delta=timedelta(minutes=ACCESS_TOKEN_EXPIRE_MINUTES)
    )
    return {"access_token": access_token, "token_type": "bearer", "name": user["name"]}


async def send_otp_email(email: str, otp: str):
    # Render blocks outbound SMTP, so mail goes through the Resend HTTP API.
    api_key = os.getenv("RESEND_API_KEY")
    if not api_key:
        logger.warning("RESEND_API_KEY not set; OTP email to %s was not sent.", email)
        return

    import httpx
    try:
        async with httpx.AsyncClient(timeout=15) as client:
            response = await client.post(
                "https://api.resend.com/emails",
                headers={
                    "Authorization": f"Bearer {api_key}",
                    "Content-Type": "application/json",
                },
                json={
                    "from": "SpendAgent <onboarding@resend.dev>",
                    "to": [email],
                    "subject": "SpendAgent - Your OTP Code",
                    "text": f"Your OTP is: {otp}. Valid for 10 minutes.",
                },
            )
        if response.status_code >= 400:
            logger.error("Failed to send OTP email: %s %s", response.status_code, response.text)
    except Exception:
        logger.exception("Failed to send OTP email")


@router.post("/auth/forgot-password")
async def forgot_password(req: ForgotPasswordRequest):
    otp = "".join(secrets.choice(string.digits) for _ in range(6))
    expiry = datetime.now() + timedelta(minutes=10)

    with get_connection() as conn, conn.cursor() as cursor:
        cursor.execute("SELECT id FROM users WHERE email = %s", (req.email,))
        if not cursor.fetchone():
            raise HTTPException(status_code=404, detail="User not found")
        cursor.execute(
            "INSERT INTO otps (email, otp_code, expiry) VALUES (%s, %s, %s)",
            (req.email, otp, expiry)
        )

    await send_otp_email(req.email, otp)
    return {"message": "OTP sent to your email"}


@router.post("/auth/verify-otp")
def verify_otp(req: VerifyOtpRequest):
    with get_connection() as conn, conn.cursor() as cursor:
        cursor.execute(
            "SELECT id, expiry FROM otps WHERE email = %s AND otp_code = %s AND used = 0 ORDER BY created_at DESC LIMIT 1",
            (req.email, req.otp)
        )
        otp_record = cursor.fetchone()
        if not otp_record:
            raise HTTPException(status_code=400, detail="Invalid OTP")

        expiry_time = otp_record["expiry"]
        if isinstance(expiry_time, str):
            expiry_time = datetime.strptime(expiry_time, "%Y-%m-%d %H:%M:%S")
        now = datetime.now(expiry_time.tzinfo) if expiry_time.tzinfo else datetime.now()
        if now > expiry_time:
            raise HTTPException(status_code=400, detail="OTP expired")

        cursor.execute("UPDATE otps SET used = 1 WHERE id = %s", (otp_record["id"],))

    reset_token = create_access_token(
        data={"sub": req.email, "type": "reset"}, expires_delta=timedelta(minutes=15)
    )
    return {"message": "OTP verified", "reset_token": reset_token}


@router.post("/auth/reset-password")
def reset_password(req: ResetPasswordRequest):
    try:
        payload = jwt.decode(req.reset_token, JWT_SECRET_KEY, algorithms=[ALGORITHM])
    except JWTError:
        raise HTTPException(status_code=401, detail="Invalid or expired token")

    email = payload.get("sub")
    if email is None or payload.get("type") != "reset":
        raise HTTPException(status_code=401, detail="Invalid token")

    hashed_password = get_password_hash(req.new_password)
    with get_connection() as conn, conn.cursor() as cursor:
        cursor.execute("UPDATE users SET password_hash = %s WHERE email = %s", (hashed_password, email))

    return {"message": "Password reset successfully"}
