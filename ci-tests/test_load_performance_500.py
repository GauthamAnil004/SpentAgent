"""500 Load & Performance SLA tests against a live local Uvicorn SpendAgent server."""
from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
import socket
import threading
import time
import httpx
import pytest
import uvicorn

from conftest import DB
import main


def _free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


@pytest.fixture(scope="module")
def live_server():
    port = _free_port()
    config = uvicorn.Config(main.app, host="127.0.0.1", port=port, log_level="error")
    server = uvicorn.Server(config)
    thread = threading.Thread(target=server.run, daemon=True)
    thread.start()

    base = f"http://127.0.0.1:{port}"
    for _ in range(50):
        try:
            r = httpx.get(f"{base}/", timeout=1.0)
            if r.status_code == 200:
                break
        except Exception:
            time.sleep(0.1)
    else:
        raise RuntimeError("Local Uvicorn server failed to start")

    DB.reset()
    with httpx.Client(base_url=base, timeout=5.0) as c:
        c.post("/api/auth/register", json={"name": "Load Tester", "email": "load@spendagent.io", "password": "LoadPassword@1"})
        tok = c.post("/api/auth/login", json={"email": "load@spendagent.io", "password": "LoadPassword@1"}).json()["access_token"]

    yield base, {"Authorization": f"Bearer {tok}"}

    server.should_exit = True
    thread.join(timeout=5)


@pytest.fixture(scope="module")
def http_client(live_server):
    base, _ = live_server
    limits = httpx.Limits(max_connections=25, max_keepalive_connections=25)
    with httpx.Client(base_url=base, timeout=5.0, limits=limits) as client:
        yield client


# =============================================================================
# 1. Health Endpoint Latency SLA (100 tests)
# =============================================================================
class TestHealthLatencySLA:
    @pytest.mark.parametrize("idx", range(100))
    def test_health_check_under_250ms(self, live_server, http_client, idx):
        t0 = time.perf_counter()
        res = http_client.get("/")
        elapsed_ms = (time.perf_counter() - t0) * 1000.0
        assert res.status_code == 200
        assert res.json()["status"] == "ok"
        assert elapsed_ms < 250.0, f"Health latency {elapsed_ms:.1f}ms exceeded 250ms"


# =============================================================================
# 2. Authenticated Read Endpoints Performance (100 tests)
# =============================================================================
class TestAuthenticatedReadLoad:
    @pytest.mark.parametrize("idx", range(100))
    def test_authenticated_reads_under_300ms(self, live_server, http_client, idx):
        _, headers = live_server
        path = "/api/personal/expenses" if idx % 2 == 0 else "/api/ledger/records"
        t0 = time.perf_counter()
        res = http_client.get(path, headers=headers)
        elapsed_ms = (time.perf_counter() - t0) * 1000.0
        assert res.status_code == 200
        assert elapsed_ms < 300.0, f"Read latency on {path} was {elapsed_ms:.1f}ms"


# =============================================================================
# 3. Authenticated Write Endpoints Performance (100 tests)
# =============================================================================
class TestAuthenticatedWriteLoad:
    @pytest.mark.parametrize("idx", range(100))
    def test_authenticated_writes_under_300ms(self, live_server, http_client, idx):
        _, headers = live_server
        t0 = time.perf_counter()
        if idx % 2 == 0:
            res = http_client.post(
                "/api/personal/add-expense",
                headers=headers,
                json={"amount": 10.0 + (idx % 50), "category": "Food", "description": f"Load #{idx}", "date": "2026-12-12"},
            )
        else:
            res = http_client.post(
                "/api/ledger/add",
                headers=headers,
                json={"friend_name": f"Friend {idx}", "amount": 15.5, "type": "lent", "description": "Load", "date": "2026-12-12"},
            )
        elapsed_ms = (time.perf_counter() - t0) * 1000.0
        assert res.status_code == 200
        assert elapsed_ms < 300.0


# =============================================================================
# 4. AI Governance & Upload Endpoints Performance (100 tests)
# =============================================================================
class TestGovernanceEndpointsLoad:
    @pytest.mark.parametrize("idx", range(100))
    def test_governance_routes_under_300ms(self, live_server, http_client, idx):
        t0 = time.perf_counter()
        if idx % 3 == 0:
            res = http_client.post(
                "/api/submit-receipt",
                files={"file": (f"r_{idx}.png", b"\x89PNG\r\n\x1a\npayload", "image/png")},
            )
        elif idx % 3 == 1:
            res = http_client.post("/api/chat", json={"message": f"Policy question {idx}"})
        else:
            res = http_client.get("/openapi.json")
        elapsed_ms = (time.perf_counter() - t0) * 1000.0
        assert res.status_code == 200
        assert elapsed_ms < 300.0


# =============================================================================
# 5. Concurrent Multi-Worker Burst Throughput (100 tests)
# =============================================================================
class TestConcurrentBurstThroughput:
    @pytest.mark.parametrize("idx", range(100))
    def test_concurrent_10_worker_burst_zero_errors(self, live_server, http_client, idx):
        _, headers = live_server

        def _worker(w: int) -> tuple[int, float]:
            t_start = time.perf_counter()
            if (idx + w) % 3 == 0:
                r = http_client.get("/")
            elif (idx + w) % 3 == 1:
                r = http_client.get("/api/personal/expenses", headers=headers)
            else:
                r = http_client.get("/api/ledger/records", headers=headers)
            return r.status_code, (time.perf_counter() - t_start) * 1000.0

        t0 = time.perf_counter()
        with ThreadPoolExecutor(max_workers=10) as pool:
            results = list(pool.map(_worker, range(10)))
        total_sec = time.perf_counter() - t0

        statuses = [s for s, _ in results]
        latencies = sorted(ms for _, ms in results)
        p95 = latencies[int(len(latencies) * 0.95) - 1]
        rps = len(results) / max(total_sec, 1e-6)

        assert all(s == 200 for s in statuses), f"Unexpected statuses: {statuses}"
        assert p95 < 1000.0, f"p95 latency too high: {p95:.1f}ms"
        assert rps >= 10.0, f"Throughput too low: {rps:.1f} RPS"
