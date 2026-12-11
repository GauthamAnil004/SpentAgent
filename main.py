from dotenv import load_dotenv
load_dotenv()

import os
from contextlib import asynccontextmanager
from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from db.database import init_db, close_pool
from api.routes import router
from api.personal_routes import router as personal_router
from api.auth_routes import router as auth_router

# Browsers may only call the API from these origins (comma-separated).
# The mobile app is not a browser, so CORS does not apply to it.
DEFAULT_CORS_ORIGINS = "https://gauthamanil004.github.io"
CORS_ALLOW_ORIGINS = [
    o.strip().rstrip("/")
    for o in os.getenv("CORS_ALLOW_ORIGINS", DEFAULT_CORS_ORIGINS).split(",")
    if o.strip()
]

@asynccontextmanager
async def lifespan(app: FastAPI):
    # Create the Postgres tables on startup; release pooled connections on shutdown
    init_db()
    yield
    close_pool()

app = FastAPI(
    title="SpendAgent API",
    description="Autonomous Enterprise Expense Governance Application",
    version="1.0.0",
    lifespan=lifespan
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=CORS_ALLOW_ORIGINS,
    allow_methods=["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type"],
)


@app.exception_handler(RequestValidationError)
async def validation_error_handler(request: Request, exc: RequestValidationError):
    # Clients show `detail` as text, so return one readable sentence instead of
    # FastAPI's list of error objects, e.g. "password: String should have at least 8 characters".
    messages = []
    for err in exc.errors():
        field = next((str(p) for p in reversed(err.get("loc", ())) if p not in ("body", "query", "path")), "")
        messages.append(f"{field}: {err.get('msg')}" if field else err.get("msg", "Invalid request"))
    return JSONResponse(status_code=422, content={"detail": "; ".join(messages) or "Invalid request"})


app.include_router(router, prefix="/api")
app.include_router(personal_router, prefix="/api")
app.include_router(auth_router, prefix="/api")

@app.get("/")
def health_check():
    return {"status": "ok", "message": "SpendAgent is running"}
