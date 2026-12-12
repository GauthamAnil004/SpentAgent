"""Pytest configuration for ci-tests: installs deterministic stubs before collection."""
from __future__ import annotations

import sys
from pathlib import Path

CI_DIR = Path(__file__).resolve().parent
if str(CI_DIR) not in sys.path:
    sys.path.insert(0, str(CI_DIR))

from stubs import install_stubs  # noqa: E402

DB = install_stubs()


def pytest_configure(config):
    # Ensure FastAPI TestClient and route modules share the same stubbed DB.
    install_stubs()
