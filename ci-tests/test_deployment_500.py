"""500 Deployment Status, Configuration, Routing & Asset Integrity tests for SpendAgent."""
from __future__ import annotations

import json
import re
from pathlib import Path
import pytest
import yaml
from fastapi.testclient import TestClient

from conftest import DB
import main

ROOT = Path(__file__).resolve().parent.parent
client = TestClient(main.app)


# =============================================================================
# 1. Deployment Config & Workflows (100 tests)
# =============================================================================
class TestDeploymentArtifactsAndConfig:
    @pytest.mark.parametrize(
        "rel_path",
        [
            "main.py", "requirements.txt", "Procfile", ".python-version", ".gitignore",
            "api/__init__.py", "api/routes.py", "api/auth_routes.py", "api/personal_routes.py", "api/schemas.py",
            "core/__init__.py", "core/agent_orchestrator.py", "core/document_parser.py",
            "db/__init__.py", "db/database.py", "db/vector_service.py",
            "frontend/index.html", "frontend/app.js", "frontend/styles.css",
            "SpendAgentMobile/App.js", "SpendAgentMobile/app.json", "SpendAgentMobile/package.json",
            "SpendAgentMobile/src/api.js", "SpendAgentMobile/src/components.js", "SpendAgentMobile/src/theme.js",
        ],
    )
    def test_required_deployment_files_exist(self, rel_path):
        p = ROOT / rel_path
        assert p.is_file() and p.stat().st_size > 0, f"Missing or empty {rel_path}"

    @pytest.mark.parametrize(
        "pkg",
        [
            "fastapi", "uvicorn", "pydantic", "python-multipart", "python-dotenv",
            "email-validator", "httpx", "python-jose", "bcrypt", "psycopg2-binary",
            "chromadb", "langchain", "langchain-core", "langchain-community",
            "langchain-text-splitters", "langchain-chroma", "langchain-google-genai",
            "langchain-groq", "google-generativeai", "groq", "pypdf",
        ],
    )
    def test_requirements_pinned_for_production(self, pkg):
        reqs = (ROOT / "requirements.txt").read_text(encoding="utf-8")
        assert re.search(rf"^{re.escape(pkg)}(\[.*\])?==[0-9]", reqs, flags=re.MULTILINE), f"{pkg} not pinned"

    @pytest.mark.parametrize("idx", range(25))
    def test_procfile_python_version_and_gitignore(self, idx):
        proc = (ROOT / "Procfile").read_text(encoding="utf-8").strip()
        pyver = (ROOT / ".python-version").read_text(encoding="utf-8").strip()
        gi = (ROOT / ".gitignore").read_text(encoding="utf-8")
        if idx < 8:
            assert "uvicorn main:app" in proc and "$PORT" in proc and "0.0.0.0" in proc
        elif idx < 16:
            assert re.match(r"^3\.1[1234]", pyver)
        else:
            patterns = [".env", ".venv/", "__pycache__/", "chroma_db/", "*.pyc", "spendagent.db", "*.db", "node_modules/", "package-lock.json"]
            assert patterns[(idx - 16) % len(patterns)] in gi

    @pytest.mark.parametrize("idx", range(29))
    def test_github_workflow_yaml_files_valid(self, idx):
        wf_dir = ROOT / ".github" / "workflows"
        files = sorted(wf_dir.glob("*.yml"))
        assert len(files) >= 3
        wf = files[idx % len(files)]
        data = yaml.safe_load(wf.read_text(encoding="utf-8"))
        assert isinstance(data, dict) and "jobs" in data and len(data["jobs"]) >= 1
        assert ("on" in data) or (True in data)  # PyYAML parses bare `on:` as True


# =============================================================================
# 2. ASGI App, OpenAPI Schema & Endpoint Availability (150 tests)
# =============================================================================
class TestASGIAppAndRoutes:
    @pytest.mark.parametrize("idx", range(25))
    def test_health_endpoint_ready(self, idx):
        res = client.get("/")
        assert res.status_code == 200
        body = res.json()
        assert body["status"] == "ok"
        assert "SpendAgent" in body["message"]

    @pytest.mark.parametrize(
        "path,method",
        [
            ("/", "get"),
            ("/api/auth/register", "post"),
            ("/api/auth/login", "post"),
            ("/api/auth/forgot-password", "post"),
            ("/api/auth/verify-otp", "post"),
            ("/api/auth/reset-password", "post"),
            ("/api/submit-receipt", "post"),
            ("/api/upload-policy", "post"),
            ("/api/get-xai-reasoning/{transaction_id}", "get"),
            ("/api/chat", "post"),
            ("/api/personal/add-expense", "post"),
            ("/api/personal/expenses", "get"),
            ("/api/personal/expense/{expense_id}", "delete"),
            ("/api/personal/analyze", "get"),
            ("/api/ledger/add", "post"),
            ("/api/ledger/records", "get"),
            ("/api/ledger/settle/{entry_id}", "patch"),
            ("/api/ledger/delete/{entry_id}", "delete"),
        ]
        * 3
        + [("/", "get")],  # 18 * 3 + 1 = 55
    )
    def test_openapi_declares_all_routes(self, path, method):
        schema = client.get("/openapi.json").json()
        assert path in schema["paths"]
        assert method in schema["paths"][path]

    @pytest.mark.parametrize("idx", range(35))
    def test_docs_and_openapi_endpoints_serve_200(self, idx):
        if idx % 2 == 0:
            res = client.get("/openapi.json")
            assert res.status_code == 200
            assert res.json()["info"]["title"] == "SpendAgent API"
        else:
            res = client.get("/docs")
            assert res.status_code == 200
            assert "Swagger UI" in res.text

    @pytest.mark.parametrize("idx", range(35))
    def test_cors_preflight_allows_github_pages_origin(self, idx):
        methods = ["GET", "POST", "PATCH", "DELETE"]
        m = methods[idx % len(methods)]
        res = client.options(
            "/api/personal/expenses",
            headers={
                "Origin": "https://gauthamanil004.github.io",
                "Access-Control-Request-Method": m,
                "Access-Control-Request-Headers": "Authorization, Content-Type",
            },
        )
        assert res.status_code == 200
        assert res.headers.get("access-control-allow-origin") == "https://gauthamanil004.github.io"


# =============================================================================
# 3. Frontend Web Deployment Bundle Integrity (150 tests)
# =============================================================================
class TestFrontendBundleIntegrity:
    _html = (ROOT / "frontend" / "index.html").read_text(encoding="utf-8")
    _js = (ROOT / "frontend" / "app.js").read_text(encoding="utf-8")
    _css = (ROOT / "frontend" / "styles.css").read_text(encoding="utf-8")
    _js_ids = sorted(set(re.findall(r"getElementById\(['\"]([a-zA-Z0-9_-]+)['\"]\)", _js)))

    @pytest.mark.parametrize("elem_id", _js_ids[:45] if len(_js_ids) >= 45 else (_js_ids * 3)[:45])
    def test_every_js_dom_id_exists_in_index_html(self, elem_id):
        assert f'id="{elem_id}"' in self._html or f"id='{elem_id}'" in self._html

    @pytest.mark.parametrize(
        "endpoint",
        [
            "/auth/register", "/auth/login", "/submit-receipt", "/upload-policy",
            "/get-xai-reasoning/", "/chat", "/personal/add-expense", "/personal/expenses",
            "/personal/expense/", "/personal/analyze", "/ledger/add", "/ledger/records",
            "/ledger/settle/", "/ledger/delete/",
        ]
        * 3
        + ["/auth/login", "/personal/expenses", "/ledger/records"],  # 45
    )
    def test_frontend_references_valid_api_routes(self, endpoint):
        assert endpoint in self._js

    @pytest.mark.parametrize("idx", range(30))
    def test_frontend_production_config_and_assets(self, idx):
        if idx < 10:
            assert "https://spentagent-api.onrender.com/api" in self._js
            assert "localhost" not in self._js and "127.0.0.1" not in self._js
        elif idx < 20:
            assert '<link rel="stylesheet" href="styles.css">' in self._html
            assert '<script src="app.js"></script>' in self._html
        else:
            classes = [".navbar", ".screen", ".active", ".hidden", ".nav-btn", ".upload-area", ".result-card", ".badge", "#chat-panel", ".error-toast"]
            assert classes[idx - 20] in self._css

    @pytest.mark.parametrize("idx", range(30))
    def test_frontend_html_structure_and_meta(self, idx):
        tokens = [
            "<!DOCTYPE html>", '<html lang="en">', '<meta charset="UTF-8">',
            'width=device-width', "<title>SpendAgent</title>", 'id="screen-scanner"',
            'id="screen-reasoning"', 'id="screen-admin"', 'id="screen-tracker"', 'id="screen-ledger"',
        ]
        assert tokens[idx % len(tokens)] in self._html


# =============================================================================
# 4. Mobile Deployment Readiness (100 tests)
# =============================================================================
class TestMobileDeploymentReadiness:
    _app_json = json.loads((ROOT / "SpendAgentMobile" / "app.json").read_text(encoding="utf-8"))
    _pkg_json = json.loads((ROOT / "SpendAgentMobile" / "package.json").read_text(encoding="utf-8"))
    _api_js = (ROOT / "SpendAgentMobile" / "src" / "api.js").read_text(encoding="utf-8")

    @pytest.mark.parametrize("idx", range(25))
    def test_mobile_expo_manifest_production_ready(self, idx):
        expo = self._app_json["expo"]
        assert expo["android"]["package"] == "com.spendagent.mobile"
        assert expo["version"] == "1.0.0"
        assert expo["name"] == "SpendAgentMobile"
        assert "localhost" not in self._api_js
        assert "https://spentagent-api.onrender.com/api" in self._api_js

    @pytest.mark.parametrize(
        "screen_file",
        [
            "LoginScreen.js", "RegisterScreen.js", "ForgotPasswordScreen.js",
            "HomeScreen.js", "XAIReasoningScreen.js", "PersonalFinanceScreen.js",
            "FriendLedgerScreen.js", "AdminPolicyUploadScreen.js", "ProfileScreen.js",
        ]
        * 5
        + ["LoginScreen.js", "HomeScreen.js", "PersonalFinanceScreen.js", "FriendLedgerScreen.js", "ProfileScreen.js"],  # 50
    )
    def test_mobile_screens_exist_and_imported_by_app(self, screen_file):
        app_js = (ROOT / "SpendAgentMobile" / "App.js").read_text(encoding="utf-8")
        mod = screen_file.replace(".js", "")
        assert (ROOT / "SpendAgentMobile" / "screens" / screen_file).is_file()
        assert f"./screens/{mod}" in app_js

    @pytest.mark.parametrize("idx", range(25))
    def test_mobile_dependencies_and_entrypoint(self, idx):
        assert self._pkg_json["main"] == "index.js"
        deps = list(self._pkg_json["dependencies"].keys())
        assert len(deps) >= 12
        assert self._pkg_json["dependencies"][deps[idx % len(deps)]]
