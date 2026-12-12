"""Shared Excel (.xlsx) test report generator for SpendAgent CI suites."""
from __future__ import annotations

from collections import OrderedDict
from datetime import datetime, timezone
import json
from pathlib import Path
import subprocess
import tempfile
from typing import Iterable

try:
    from openpyxl import Workbook
    from openpyxl.styles import Alignment, Font, PatternFill
    HAS_OPENPYXL = True
except ImportError:
    HAS_OPENPYXL = False

GREEN = "FF2E7D32"
RED = "FFC62828"
GREY = "FF616161"
HEAD = "FF1F3864"
ALT_ROW = "FFF7F9FC"


def _fill(argb: str) -> PatternFill:
    return PatternFill(start_color=argb, end_color=argb, fill_type="solid")


def _style_header_row(ws, values: list[str]) -> None:
    ws.append(values)
    row = ws[ws.max_row]
    for cell in row:
        cell.font = Font(bold=True, color="FFFFFFFF")
        cell.fill = _fill(HEAD)
        cell.alignment = Alignment(vertical="center", horizontal="center", wrap_text=True)


def write_suite_excel(
    *,
    output_path: str | Path,
    title: str,
    suite_name: str,
    tc_prefix: str,
    rows: Iterable[dict],
    env_info: list[tuple[str, str]],
    total_duration_sec: float | None = None,
) -> Path:
    """Write a 3-sheet Excel report (Executive Dashboard, Test Case Details, Module Analysis)."""
    out = Path(output_path)
    out.parent.mkdir(parents=True, exist_ok=True)

    normalized = []
    for idx, r in enumerate(rows, start=1):
        status = str(r.get("status", "PASSED")).upper()
        dur_ms = round(float(r.get("duration_ms", 0.0)), 2)
        normalized.append(
            {
                "id": r.get("id") or f"{tc_prefix}_{idx:03d}",
                "module": str(r.get("module") or suite_name),
                "group": str(r.get("group") or "General"),
                "name": str(r.get("name") or f"Test Case {idx}"),
                "status": status,
                "duration_ms": dur_ms,
                "error": str(r.get("error") or ""),
            }
        )

    total = len(normalized)
    passed = sum(1 for r in normalized if r["status"] == "PASSED")
    failed = sum(1 for r in normalized if r["status"] == "FAILED")
    skipped = total - passed - failed
    pass_rate = f"{(passed / total * 100):.1f}%" if total else "0.0%"
    if total_duration_sec is None:
        total_duration_sec = sum(r["duration_ms"] for r in normalized) / 1000.0
    full_env = list(env_info) + [
        ("Execution Timestamp (UTC)", datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S UTC")),
        ("Report Format", "Microsoft Excel (.xlsx)"),
    ]
    if not HAS_OPENPYXL:
        with tempfile.NamedTemporaryFile("w", suffix=".json", delete=False, encoding="utf-8") as tmp:
            json.dump(
                {
                    "output_path": str(out),
                    "title": title,
                    "rows": normalized,
                    "env_info": full_env,
                    "total_duration_sec": total_duration_sec,
                },
                tmp,
            )
            tmp_path = tmp.name
        try:
            subprocess.run(
                ["node", str(Path(__file__).resolve().parent / "excel_bridge.js"), tmp_path],
                check=True,
            )
        finally:
            Path(tmp_path).unlink(missing_ok=True)
        return out

    overall_status = "ALL PASSED" if (total > 0 and failed == 0) else "ACTION REQ."

    wb = Workbook()

    # 1. Executive Dashboard
    dash = wb.active
    dash.title = "Executive Dashboard"
    dash.views.sheetView[0].showGridLines = False
    widths = [3, 30, 24, 24, 14, 14, 16, 18]
    for i, w in enumerate(widths, start=1):
        dash.column_dimensions[chr(64 + i)].width = w

    dash["B2"] = title
    dash["B2"].font = Font(bold=True, size=16, color=HEAD)
    dash["B5"] = "EXECUTION KPI METRICS"
    dash["B5"].font = Font(bold=True, size=12)

    kpi_labels = ["TOTAL TESTS", "PASSED", "FAILED", "SKIPPED", "PASS RATE", "DURATION", "STATUS"]
    kpi_values = [total, passed, failed, skipped, pass_rate, f"{total_duration_sec:.2f}s", overall_status]
    for idx, (label, val) in enumerate(zip(kpi_labels, kpi_values), start=2):
        val_cell = dash.cell(row=7, column=idx, value=val)
        val_cell.font = Font(bold=True, size=14)
        val_cell.alignment = Alignment(horizontal="center")

        lab_cell = dash.cell(row=8, column=idx, value=label)
        lab_cell.font = Font(bold=True, color="FFFFFFFF")
        lab_cell.fill = _fill(HEAD)
        lab_cell.alignment = Alignment(horizontal="center")

    dash["C7"].font = Font(bold=True, size=14, color=GREEN)
    dash["D7"].font = Font(bold=True, size=14, color=RED if failed else GREY)
    dash["H7"].font = Font(bold=True, size=14, color=RED if failed else GREEN)

    dash["B11"] = "TEST ENVIRONMENT & CONFIGURATION"
    dash["B11"].font = Font(bold=True, size=12)
    for offset, (k, v) in enumerate(full_env):
        k_cell = dash.cell(row=13 + offset, column=2, value=k)
        k_cell.font = Font(bold=True)
        dash.cell(row=13 + offset, column=3, value=str(v))

    # 2. Test Case Details
    det = wb.create_sheet("Test Case Details")
    det.views.sheetView[0].state = "frozen"
    det.freeze_panes = "A2"
    det_widths = [16, 30, 30, 68, 12, 15, 60]
    for i, w in enumerate(det_widths, start=1):
        det.column_dimensions[chr(64 + i)].width = w

    _style_header_row(det, ["TC ID", "Module", "Group", "Test Case", "Status", "Duration (ms)", "Details / Error (if any)"])
    for idx, r in enumerate(normalized):
        det.append([r["id"], r["module"], r["group"], r["name"], r["status"], r["duration_ms"], r["error"]])
        row_obj = det[det.max_row]
        if idx % 2 == 1:
            for col_i in (1, 2, 3, 4, 6, 7):
                row_obj[col_i - 1].fill = _fill(ALT_ROW)
        status_cell = row_obj[4]
        status_cell.font = Font(bold=True, color="FFFFFFFF")
        status_cell.fill = _fill(GREEN if r["status"] == "PASSED" else RED if r["status"] == "FAILED" else GREY)
        status_cell.alignment = Alignment(horizontal="center", vertical="center")
        row_obj[3].alignment = Alignment(wrap_text=True, vertical="top")
    det.auto_filter.ref = f"A1:G{max(1, det.max_row)}"

    # 3. Module Analysis
    mod = wb.create_sheet("Module Analysis")
    mod_widths = [36, 12, 12, 12, 14, 18]
    for i, w in enumerate(mod_widths, start=1):
        mod.column_dimensions[chr(64 + i)].width = w

    _style_header_row(mod, ["Module", "Total", "Passed", "Failed", "Pass Rate", "Avg Duration (ms)"])
    by_mod: OrderedDict[str, dict] = OrderedDict()
    for r in normalized:
        bucket = by_mod.setdefault(r["module"], {"total": 0, "passed": 0, "failed": 0, "ms": 0.0})
        bucket["total"] += 1
        bucket["ms"] += r["duration_ms"]
        if r["status"] == "PASSED":
            bucket["passed"] += 1
        elif r["status"] == "FAILED":
            bucket["failed"] += 1

    for name, b in by_mod.items():
        rate = f"{(b['passed'] / b['total'] * 100):.1f}%" if b["total"] else "0.0%"
        avg = round(b["ms"] / b["total"], 2) if b["total"] else 0.0
        mod.append([name, b["total"], b["passed"], b["failed"], rate, avg])

    avg_all = round(sum(r["duration_ms"] for r in normalized) / total, 2) if total else 0.0
    mod.append(["TOTAL", total, passed, failed, pass_rate, avg_all])
    for cell in mod[mod.max_row]:
        cell.font = Font(bold=True)

    wb.save(out)
    return out
