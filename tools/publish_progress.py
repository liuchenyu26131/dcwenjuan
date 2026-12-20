#!/usr/bin/env python3
"""Validate a sanitized daily aggregate CSV and publish dashboard JSON files."""

from __future__ import annotations

import argparse
import csv
import json
import re
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path


SHANGHAI = timezone(timedelta(hours=8), name="Asia/Shanghai")
REQUIRED_TEXT = {
    "source_label",
    "forecast_method",
}
OPTIONAL_TEXT = {
    "scope_label",
    "area_note",
    "forecast_people_note",
    "forecast_area_note",
}
REQUIRED_NUMBERS = {
    "registration_submitted",
    "registration_verified",
    "registration_eligible_total",
    "awareness_effective_count",
    "candidate_list_known",
    "candidate_review_known",
    "attendance_in_person",
    "attendance_proxy_intent",
    "attendance_proxy_verified",
    "attendance_help_needed",
    "attendance_undecided",
    "forecast_people_low",
    "forecast_people_high",
    "forecast_people_required",
    "forecast_area_low",
    "forecast_area_high",
    "forecast_area_required",
}
OPTIONAL_NUMBERS = {
    "assistance_materials",
    "assistance_proxy",
    "assistance_onsite",
    "assistance_home",
    "assistance_phone",
    "area_reported_count",
    "area_matched_roster_count",
}
PRIVATE_VALUE_PATTERNS = (
    re.compile(r"(?<!\d)1[3-9]\d{9}(?!\d)"),
    re.compile(r"(?<![0-9Xx])\d{17}[0-9Xx](?![0-9Xx])"),
    re.compile(r"\b\d{15,}\b"),
)


class InputError(ValueError):
    pass


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input", required=True, help="脱敏日汇总 CSV")
    parser.add_argument("--repo-root", default=".", help="仓库根目录")
    parser.add_argument("--dry-run", action="store_true", help="只校验并输出 JSON，不写文件")
    return parser.parse_args()


def read_metrics(path: Path) -> dict[str, str]:
    if not path.is_file():
        raise InputError(f"找不到输入文件：{path}")
    with path.open("r", encoding="utf-8-sig", newline="") as handle:
        reader = csv.DictReader(handle)
        if reader.fieldnames != ["metric", "value"]:
            raise InputError("CSV 首行必须是 metric,value")
        metrics: dict[str, str] = {}
        for line_number, row in enumerate(reader, start=2):
            key = (row.get("metric") or "").strip()
            value = (row.get("value") or "").strip()
            if not key:
                if value:
                    raise InputError(f"第 {line_number} 行有数值但缺少字段名")
                continue
            if key in metrics:
                raise InputError(f"字段重复：{key}")
            metrics[key] = value
    return metrics


def parse_number(metrics: dict[str, str], key: str, default: int | None = None) -> int:
    raw = metrics.get(key, "")
    if raw == "" and default is not None:
        return default
    if raw == "":
        raise InputError(f"缺少必填数字字段：{key}")
    if not re.fullmatch(r"\d+(?:\.\d{1,2})?", raw):
        raise InputError(f"{key} 必须是非负数字，且最多两位小数")
    return float(raw) if "." in raw else int(raw)


def validate_text(metrics: dict[str, str], key: str, default: str | None = None) -> str:
    value = metrics.get(key, "").strip()
    if not value and default is not None:
        return default
    if not value:
        raise InputError(f"缺少必填文本字段：{key}")
    for pattern in PRIVATE_VALUE_PATTERNS:
        if pattern.search(value):
            raise InputError(f"{key} 疑似包含手机号、身份证号或长编号；公开说明不得包含个人信息")
    return value


def build_payload(metrics: dict[str, str]) -> dict:
    allowed = REQUIRED_TEXT | OPTIONAL_TEXT | REQUIRED_NUMBERS | OPTIONAL_NUMBERS
    unknown = sorted(set(metrics) - allowed)
    if unknown:
        raise InputError("发现未允许字段（可能误填个人数据）：" + "、".join(unknown))

    text = {
        key: validate_text(metrics, key)
        for key in REQUIRED_TEXT
    }
    text["scope_label"] = validate_text(metrics, "scope_label", "和喜御南台一二期")
    for key in ("area_note", "forecast_people_note", "forecast_area_note"):
        text[key] = validate_text(metrics, key, "")

    values = {
        key: parse_number(metrics, key)
        for key in REQUIRED_NUMBERS
    }
    for key in OPTIONAL_NUMBERS:
        values[key] = parse_number(metrics, key, 0)

    submitted = values["registration_submitted"]
    verified = values["registration_verified"]
    eligible = values["registration_eligible_total"]
    if eligible <= 0:
        raise InputError("registration_eligible_total 必须大于 0")
    if verified > submitted:
        raise InputError("已核验登记数不能大于已提交数")
    if verified > eligible:
        raise InputError("已核验登记数不能大于应联系业主代表数")

    bounded_by_verified = (
        "awareness_effective_count",
        "candidate_list_known",
        "candidate_review_known",
        "attendance_in_person",
        "attendance_proxy_intent",
        "attendance_proxy_verified",
        "attendance_help_needed",
        "attendance_undecided",
    )
    for key in bounded_by_verified:
        if values[key] > verified:
            raise InputError(f"{key} 不能大于已核验登记数")

    if values["area_matched_roster_count"] > values["area_reported_count"]:
        raise InputError("面积清册匹配数不能大于自报面积提交数")
    if values["area_reported_count"] > submitted:
        raise InputError("自报面积提交数不能大于问卷提交数")

    if values["forecast_people_low"] > values["forecast_people_high"]:
        raise InputError("人数预测下限不能大于上限")
    if values["forecast_people_high"] > eligible:
        raise InputError("人数预测上限不能大于应联系业主代表数")
    if values["forecast_area_low"] > values["forecast_area_high"]:
        raise InputError("面积预测下限不能大于上限")

    now = datetime.now(SHANGHAI)
    updated_at = now.isoformat(timespec="seconds")

    return {
        "schemaVersion": 1,
        "dataMode": "live",
        "updatedAt": updated_at,
        "sourceLabel": text["source_label"],
        "scopeLabel": text["scope_label"],
        "registration": {
            "submitted": submitted,
            "verified": verified,
            "eligibleTotal": eligible,
            "coverageRate": round(verified / eligible, 6),
        },
        "awareness": {
            "effectiveCount": values["awareness_effective_count"],
            "effectiveRate": round(values["awareness_effective_count"] / eligible, 6),
        },
        "candidateAwareness": {
            "listKnown": values["candidate_list_known"],
            "listRate": round(values["candidate_list_known"] / eligible, 6),
            "reviewKnown": values["candidate_review_known"],
            "reviewRate": round(values["candidate_review_known"] / eligible, 6),
        },
        "attendance": {
            "inPerson": values["attendance_in_person"],
            "proxyIntent": values["attendance_proxy_intent"],
            "proxyVerified": values["attendance_proxy_verified"],
            "helpNeeded": values["attendance_help_needed"],
            "undecided": values["attendance_undecided"],
        },
        "assistance": {
            "materials": values["assistance_materials"],
            "proxy": values["assistance_proxy"],
            "onsite": values["assistance_onsite"],
            "home": values["assistance_home"],
            "phone": values["assistance_phone"],
        },
        "area": {
            "reportedCount": values["area_reported_count"],
            "matchedRosterCount": values["area_matched_roster_count"],
            "note": text["area_note"] or "自报面积仅作初步比对，不是法定表决面积。",
        },
        "forecast": {
            "method": text["forecast_method"],
            "people": {
                "low": values["forecast_people_low"],
                "high": values["forecast_people_high"],
                "required": values["forecast_people_required"],
                "note": text["forecast_people_note"],
            },
            "area": {
                "low": values["forecast_area_low"],
                "high": values["forecast_area_high"],
                "required": values["forecast_area_required"],
                "note": text["forecast_area_note"],
            },
        },
        "_snapshotDate": now.date().isoformat(),
    }


def main() -> int:
    args = parse_args()
    input_path = Path(args.input)
    repo_root = Path(args.repo_root).resolve()
    try:
        payload = build_payload(read_metrics(input_path))
    except InputError as error:
        print(f"输入校验失败：{error}", file=sys.stderr)
        return 2

    snapshot_date = payload.pop("_snapshotDate")
    rendered = json.dumps(payload, ensure_ascii=False, indent=2) + "\n"
    if args.dry_run:
        print(rendered, end="")
        return 0

    dashboard_dir = repo_root / "dashboard"
    history_dir = dashboard_dir / "history"
    history_dir.mkdir(parents=True, exist_ok=True)
    progress_path = dashboard_dir / "progress.json"
    history_path = history_dir / f"{snapshot_date}.json"
    progress_path.write_text(rendered, encoding="utf-8", newline="\n")
    history_path.write_text(rendered, encoding="utf-8", newline="\n")
    print(f"已发布：{progress_path}")
    print(f"当日快照：{history_path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
