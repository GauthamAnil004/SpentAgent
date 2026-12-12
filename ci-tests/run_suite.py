"""Runner for 500-case SpendAgent Python CI suites with Excel report export."""
from __future__ import annotations

import argparse
import os
import platform
import sys
import time
from pathlib import Path

import pytest

CI_DIR = Path(__file__).resolve().parent
if str(CI_DIR) not in sys.path:
    sys.path.insert(0, str(CI_DIR))

from excel_reporter import write_suite_excel  # noqa: E402

SUITE_CONFIG = {
    "unit": {
        "file": "test_unit_api_500.py",
        "title": "SPENDAGENT - UNIT API TEST REPORT (500 CASES)",
        "suite_name": "Unit API Tests",
        "prefix": "TC_UNIT",
        "out": "unit-test-report.xlsx",
    },
    "validation": {
        "file": "test_validation_500.py",
        "title": "SPENDAGENT - VALIDATION TEST REPORT (500 CASES)",
        "suite_name": "Validation Tests",
        "prefix": "TC_VAL",
        "out": "validation-test-report.xlsx",
    },
    "deployment": {
        "file": "test_deployment_500.py",
        "title": "SPENDAGENT - DEPLOYMENT STATUS TEST REPORT (500 CASES)",
        "suite_name": "Deployment Status Tests",
        "prefix": "TC_DEP",
        "out": "deployment-test-report.xlsx",
    },
    "load": {
        "file": "test_load_performance_500.py",
        "title": "SPENDAGENT - LOAD PERFORMANCE TEST REPORT (500 CASES)",
        "suite_name": "Load Performance Tests",
        "prefix": "TC_LOAD",
        "out": "load-test-report.xlsx",
    },
    "vulnerability": {
        "file": "test_vulnerability_500.py",
        "title": "SPENDAGENT - VULNERABILITY TEST REPORT (500 CASES)",
        "suite_name": "Vulnerability Tests",
        "prefix": "TC_VULN",
        "out": "vulnerability-test-report.xlsx",
    },
    "full_e2e": {
        "file": "test_full_e2e_500.py",
        "title": "SPENDAGENT - FULL E2E TEST REPORT (500 CASES)",
        "suite_name": "Full E2E Tests",
        "prefix": "TC_E2E",
        "out": "full-e2e-report.xlsx",
    },
}


class _ExcelCollectorPlugin:
    def __init__(self, suite_name: str) -> None:
        self.suite_name = suite_name
        self.rows: list[dict] = []
        self._seen_nodeids: set[str] = set()

    def pytest_runtest_logreport(self, report):
        if report.when == "call":
            self._record(report)
        elif report.when == "setup" and report.failed:
            self._record(report)

    def _record(self, report):
        if report.nodeid in self._seen_nodeids:
            return
        self._seen_nodeids.add(report.nodeid)

        parts = report.nodeid.split("::")
        group = parts[1] if len(parts) >= 3 else self.suite_name
        test_name = parts[-1]
        if "[" in test_name and "]" in test_name:
            base, param = test_name.split("[", 1)
            param = param.rstrip("]")
            readable = f"{base.replace('_', ' ')} [{param}]"
        else:
            readable = test_name.replace("_", " ")

        module = group.replace("Test", "") if group.startswith("Test") else self.suite_name
        status = "PASSED" if report.passed else "FAILED" if report.failed else "SKIPPED"
        err = ""
        if report.failed and report.longrepr:
            err = str(report.longrepr).splitlines()[-1][:300]

        self.rows.append(
            {
                "module": module or self.suite_name,
                "group": group,
                "name": readable,
                "status": status,
                "duration_ms": round(report.duration * 1000.0, 2),
                "error": err,
            }
        )


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("suite", choices=sorted(SUITE_CONFIG.keys()))
    parser.add_argument("--out", default=None)
    args = parser.parse_args()

    cfg = SUITE_CONFIG[args.suite]
    out_path = Path(args.out or (CI_DIR / "reports" / cfg["out"]))

    plugin = _ExcelCollectorPlugin(cfg["suite_name"])
    t0 = time.perf_counter()
    exit_code = pytest.main(
        [str(CI_DIR / cfg["file"]), "-q", "--tb=short", "--disable-warnings"],
        plugins=[plugin],
    )
    elapsed = time.perf_counter() - t0

    env_info = [
        ("Target Application", "SpendAgent FastAPI + Web/Mobile Governance"),
        ("Suite", cfg["suite_name"]),
        ("Runner OS", f"{platform.system()} {platform.release()}"),
        ("Python Version", platform.python_version()),
        ("Test Engine", f"pytest {pytest.__version__}"),
        ("CI Environment", os.getenv("GITHUB_ACTIONS", "local")),
    ]

    write_suite_excel(
        output_path=out_path,
        title=cfg["title"],
        suite_name=cfg["suite_name"],
        tc_prefix=cfg["prefix"],
        rows=plugin.rows,
        env_info=env_info,
        total_duration_sec=elapsed,
    )

    total = len(plugin.rows)
    passed = sum(1 for r in plugin.rows if r["status"] == "PASSED")
    failed = sum(1 for r in plugin.rows if r["status"] == "FAILED")
    print(f"[{cfg['suite_name']}] {passed}/{total} passed, {failed} failed -> {out_path}")

    if exit_code != 0 or total != 500 or passed != 500 or failed != 0:
        print(f"ERROR: expected 500/500 passing tests, got {passed}/{total} (exit_code={exit_code})")
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
