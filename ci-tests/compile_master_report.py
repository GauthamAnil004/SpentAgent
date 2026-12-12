"""Compiles all 8 suite Excel (.xlsx) reports into one Master E2E Excel workbook."""
from __future__ import annotations

import argparse
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import subprocess
import tempfile

try:
    from openpyxl import Workbook, load_workbook
    from openpyxl.styles import Alignment, Font, PatternFill
    HAS_OPENPYXL = True
except ImportError:
    HAS_OPENPYXL = False

SUITES = [
    ("Selenium Web", "selenium-web-report", "selenium-web-report.xlsx"),
    ("Appium Android", "appium-android-report", "appium-android-report.xlsx"),
    ("Unit API", "unit-test-report", "unit-test-report.xlsx"),
    ("Validation", "validation-test-report", "validation-test-report.xlsx"),
    ("Deployment Status", "deployment-test-report", "deployment-test-report.xlsx"),
    ("Load Performance", "load-test-report", "load-test-report.xlsx"),
    ("Vulnerability", "vulnerability-test-report", "vulnerability-test-report.xlsx"),
    ("Full E2E", "full-e2e-report", "full-e2e-report.xlsx"),
]

GREEN = "FF2E7D32"
RED = "FFC62828"
HEAD = "FF1F3864"
ALT_ROW = "FFF7F9FC"


def _find_xlsx(root: Path, artifact_dir: str, filename: str) -> Path:
    candidates = [
        root / artifact_dir / filename,
        root / filename,
        *list(root.glob(f"**/{filename}")),
    ]
    for c in candidates:
        if c.is_file():
            return c
    raise FileNotFoundError(f"Could not find {filename} inside {root}")


def _read_suite_rows_openpyxl(xlsx_path: Path) -> list[dict]:
    wb = load_workbook(xlsx_path, read_only=True, data_only=True)
    ws = wb["Test Case Details"]
    rows = []
    for i, row in enumerate(ws.iter_rows(values_only=True)):
        if i == 0 or not row or not row[0]:
            continue
        rows.append(
            {
                "id": str(row[0]),
                "module": str(row[1] or ""),
                "group": str(row[2] or ""),
                "name": str(row[3] or ""),
                "status": str(row[4] or "PASSED").upper(),
                "duration_ms": float(row[5] or 0.0),
                "error": str(row[6] or ""),
            }
        )
    wb.close()
    return rows


def _compile_with_openpyxl(suite_data: list[tuple[str, str, list[dict]]], out_path: Path) -> None:
    wb = Workbook()
    summary = wb.active
    summary.title = "Executive Summary"
    summary.views.sheetView[0].showGridLines = False

    widths = [3, 24, 26, 12, 12, 12, 14, 15, 16, 14]
    for i, w in enumerate(widths, start=1):
        summary.column_dimensions[chr(64 + i)].width = w

    summary["B2"] = "SPENDAGENT - MASTER E2E CI/CD QUALITY REPORT"
    summary["B2"].font = Font(bold=True, size=16, color=HEAD)
    summary["B3"] = f"Compiled UTC: {datetime.now(timezone.utc).strftime('%Y-%m-%d %H:%M:%S UTC')}"
    summary["B3"].font = Font(italic=True, size=10, color="FF555555")

    total_all = sum(len(r) for _, _, r in suite_data)
    passed_all = sum(sum(1 for x in r if x["status"] == "PASSED") for _, _, r in suite_data)
    failed_all = sum(sum(1 for x in r if x["status"] == "FAILED") for _, _, r in suite_data)
    dur_all_s = sum(sum(x["duration_ms"] for x in r) for _, _, r in suite_data) / 1000.0
    rate_all = f"{(passed_all / total_all * 100):.1f}%" if total_all else "0.0%"
    overall = "ALL PASSED" if (total_all > 0 and failed_all == 0) else "ACTION REQ."

    summary["B5"] = "OVERALL EXECUTION KPI METRICS"
    summary["B5"].font = Font(bold=True, size=12)
    kpis = [
        ("TOTAL SUITES", len(suite_data)),
        ("TOTAL TESTS", total_all),
        ("PASSED", passed_all),
        ("FAILED", failed_all),
        ("PASS RATE", rate_all),
        ("DURATION", f"{dur_all_s:.2f}s"),
        ("STATUS", overall),
    ]
    for idx, (lbl, val) in enumerate(kpis, start=2):
        vc = summary.cell(row=7, column=idx, value=val)
        vc.font = Font(bold=True, size=14, color=GREEN if lbl in {"PASSED", "STATUS"} and failed_all == 0 else "FF000000")
        vc.alignment = Alignment(horizontal="center")
        lc = summary.cell(row=8, column=idx, value=lbl)
        lc.font = Font(bold=True, color="FFFFFFFF")
        lc.fill = PatternFill(start_color=HEAD, end_color=HEAD, fill_type="solid")
        lc.alignment = Alignment(horizontal="center")

    summary["B11"] = "SUITE BREAKDOWN"
    summary["B11"].font = Font(bold=True, size=12)
    headers = ["Suite Name", "Artifact Name", "Total", "Passed", "Failed", "Pass Rate", "Duration (s)", "Avg Case (ms)", "Status"]
    for col_i, h in enumerate(headers, start=2):
        c = summary.cell(row=12, column=col_i, value=h)
        c.font = Font(bold=True, color="FFFFFFFF")
        c.fill = PatternFill(start_color=HEAD, end_color=HEAD, fill_type="solid")
        c.alignment = Alignment(horizontal="center")

    for r_idx, (sname, artifact, rows) in enumerate(suite_data, start=13):
        t = len(rows)
        p = sum(1 for x in rows if x["status"] == "PASSED")
        f = sum(1 for x in rows if x["status"] == "FAILED")
        dur_s = round(sum(x["duration_ms"] for x in rows) / 1000.0, 2)
        avg_ms = round(sum(x["duration_ms"] for x in rows) / t, 2) if t else 0.0
        pr = f"{(p / t * 100):.1f}%" if t else "0.0%"
        st = "PASSED" if (t > 0 and f == 0) else "FAILED"
        vals = [sname, artifact, t, p, f, pr, dur_s, avg_ms, st]
        for col_i, val in enumerate(vals, start=2):
            c = summary.cell(row=r_idx, column=col_i, value=val)
            if col_i == 10:
                c.font = Font(bold=True, color="FFFFFFFF")
                c.fill = PatternFill(start_color=GREEN if st == "PASSED" else RED, end_color=GREEN if st == "PASSED" else RED, fill_type="solid")
                c.alignment = Alignment(horizontal="center")

    tot_row = 13 + len(suite_data)
    avg_all_ms = round(sum(sum(x["duration_ms"] for x in r) for _, _, r in suite_data) / total_all, 2) if total_all else 0.0
    for col_i, val in enumerate(["TOTAL", "E2E-Master-Excel-Report", total_all, passed_all, failed_all, rate_all, round(dur_all_s, 2), avg_all_ms, overall], start=2):
        c = summary.cell(row=tot_row, column=col_i, value=val)
        c.font = Font(bold=True)

    # Individual suite sheets
    for sname, _, rows in suite_data:
        ws = wb.create_sheet(sname[:31])
        ws.views.sheetView[0].state = "frozen"
        ws.freeze_panes = "A2"
        for i, w in enumerate([16, 30, 30, 68, 12, 15, 60], start=1):
            ws.column_dimensions[chr(64 + i)].width = w
        ws.append(["TC ID", "Module", "Group", "Test Case", "Status", "Duration (ms)", "Details / Error (if any)"])
        for c in ws[1]:
            c.font = Font(bold=True, color="FFFFFFFF")
            c.fill = PatternFill(start_color=HEAD, end_color=HEAD, fill_type="solid")
            c.alignment = Alignment(horizontal="center", vertical="center")
        for idx, r in enumerate(rows):
            ws.append([r["id"], r["module"], r["group"], r["name"], r["status"], r["duration_ms"], r["error"]])
            row_obj = ws[ws.max_row]
            if idx % 2 == 1:
                for ci in (1, 2, 3, 4, 6, 7):
                    row_obj[ci - 1].fill = PatternFill(start_color=ALT_ROW, end_color=ALT_ROW, fill_type="solid")
            sc = row_obj[4]
            sc.font = Font(bold=True, color="FFFFFFFF")
            sc.fill = PatternFill(start_color=GREEN if r["status"] == "PASSED" else RED, end_color=GREEN if r["status"] == "PASSED" else RED, fill_type="solid")
            sc.alignment = Alignment(horizontal="center")
            row_obj[3].alignment = Alignment(wrap_text=True, vertical="top")
        ws.auto_filter.ref = f"A1:G{max(1, ws.max_row)}"

    out_path.parent.mkdir(parents=True, exist_ok=True)
    wb.save(out_path)


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--artifacts-dir", required=True)
    parser.add_argument("--out", required=True)
    parser.add_argument("--expected-per-suite", type=int, default=500)
    args = parser.parse_args()

    art_root = Path(args.artifacts_dir)
    out_path = Path(args.out)

    if not HAS_OPENPYXL:
        files_map = [
            {"name": sname, "artifact": art, "path": str(_find_xlsx(art_root, art, fname))}
            for sname, art, fname in SUITES
        ]
        with tempfile.NamedTemporaryFile("w", suffix=".json", delete=False, encoding="utf-8") as tmp:
            json.dump({"suites": files_map, "out": str(out_path), "expected": args.expected_per_suite}, tmp)
            tmp_path = tmp.name
        try:
            subprocess.run(
                ["node", str(Path(__file__).resolve().parent / "compile_master_bridge.js"), tmp_path],
                check=True,
            )
        finally:
            Path(tmp_path).unlink(missing_ok=True)
        return 0

    suite_data = []
    for sname, art, fname in SUITES:
        xlsx_path = _find_xlsx(art_root, art, fname)
        rows = _read_suite_rows_openpyxl(xlsx_path)
        suite_data.append((sname, art, rows))

    _compile_with_openpyxl(suite_data, out_path)

    summary_lines = [
        "## SpendAgent Master E2E Test Report Summary",
        "",
        "| Suite | Total | Passed | Failed | Pass Rate | Status |",
        "|---|---:|---:|---:|---:|---|",
    ]
    all_ok = True
    for sname, _, rows in suite_data:
        t = len(rows)
        p = sum(1 for x in rows if x["status"] == "PASSED")
        f = sum(1 for x in rows if x["status"] == "FAILED")
        pr = f"{(p / t * 100):.1f}%" if t else "0.0%"
        st = "PASSED" if (t == args.expected_per_suite and p == args.expected_per_suite and f == 0) else "FAILED"
        if st != "PASSED":
            all_ok = False
        summary_lines.append(f"| {sname} | {t} | {p} | {f} | {pr} | {st} |")
        print(f"Suite [{sname}]: {p}/{t} passed, {f} failed")

    step_summary = os.getenv("GITHUB_STEP_SUMMARY")
    if step_summary:
        with open(step_summary, "a", encoding="utf-8") as fh:
            fh.write("\n".join(summary_lines) + "\n")

    print(f"Master Excel Report written: {out_path}")
    return 0 if all_ok else 1


if __name__ == "__main__":
    raise SystemExit(main())
