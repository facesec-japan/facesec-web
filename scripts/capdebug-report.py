#!/usr/bin/env python3
"""证件实时取景：把开发者模式（capdebug=1）复制出来的 CSV 汇总成表，给出阈值建议（ISSUE-20261222-1619）。

用法：
  python3 scripts/capdebug-report.py 护照.csv [在留卡.csv ...]
  python3 scripts/capdebug-report.py -          # 从标准输入读（直接粘贴）

CSV 只有数字、场景名（平置き／手持ち／遠い／近い／反射／指）和证件种类（最后一列 doc），没有图。
一次复制了护照和在留卡两种时，按 doc 分开汇总。
建议值只是起点：合格场景（平置き、手持ち）和故意做坏的场景之间取中间，
最后由 T7 看着表定，写进 src/pages/guest/capture/metrics.ts 的 DEFAULT_THRESHOLDS。
"""
from __future__ import annotations

import csv
import io
import re
import sys
from collections import Counter, defaultdict
from pathlib import Path

OK_SCENES = ("平置き", "手持ち")
METRICS = [
    "size", "overflow", "offset", "sharp", "mrzSharp", "glare",
    "glarePortrait", "glareNumber", "glareMrz", "occPortrait", "occNumber", "occMrz",
    "shake", "diff", "presence", "detail", "sides",
]


def read_rows(paths: list[str]) -> list[dict]:
    rows: list[dict] = []
    for p in paths:
        text = sys.stdin.read() if p == "-" else Path(p).read_text(encoding="utf-8")
        for r in csv.DictReader(io.StringIO(text.strip())):
            r["_file"] = p
            rows.append(r)
    return rows


def num(v: str) -> float | None:
    try:
        return float(v)
    except (TypeError, ValueError):
        return None


def pct(xs: list[float], q: float) -> float | None:
    if not xs:
        return None
    xs = sorted(xs)
    k = (len(xs) - 1) * q
    lo, hi = int(k), min(int(k) + 1, len(xs) - 1)
    return xs[lo] + (xs[hi] - xs[lo]) * (k - lo)


def fmt(v: float | None) -> str:
    if v is None:
        return "—"
    return f"{v:.3f}" if abs(v) < 10 else f"{v:.0f}"


def current_thresholds() -> dict[str, float]:
    src = Path(__file__).resolve().parent.parent / "src/pages/guest/capture/metrics.ts"
    try:
        s = src.read_text(encoding="utf-8")
    except OSError:
        return {}
    block = s[s.index("export const DEFAULT_THRESHOLDS") :]
    block = block[: block.index("};")]
    return {k: float(v) for k, v in re.findall(r"^\s*(\w+):\s*([0-9.]+),", block, flags=re.M)}


def values(rows: list[dict], scenes: tuple[str, ...] | str, key: str) -> list[float]:
    if isinstance(scenes, str):
        scenes = (scenes,)
    out = []
    for r in rows:
        if r.get("scene") in scenes:
            v = num(r.get(key, ""))
            if v is not None:
                out.append(v)
    return out


def between(ok_side: float | None, bad_side: float | None, bigger_is_bad: bool = True) -> float | None:
    """合格的一边和做坏的一边取中间；两边分不开（做坏的不比合格的更坏）就不给建议"""
    if ok_side is None or bad_side is None:
        return None
    if (bad_side <= ok_side) if bigger_is_bad else (bad_side >= ok_side):
        return None
    return (ok_side + bad_side) / 2


def main(argv: list[str]) -> int:
    if not argv:
        print(__doc__)
        return 2
    rows = read_rows(argv)
    if not rows:
        print("没有数据行")
        return 1
    # 1/1 起 CSV 多了最后一列 doc（PASSPORT／RESIDENCE_CARD…）：一次复制了两种证件时分开汇总
    docs = sorted({r.get("doc") or "" for r in rows})
    if len(docs) > 1:
        for d in docs:
            print(f"\n# ===== 证件：{d or '（没记）'} =====\n")
            summarize([r for r in rows if (r.get("doc") or "") == d])
        return 0
    return summarize(rows)


def summarize(rows: list[dict]) -> int:
    by_scene: dict[str, list[dict]] = defaultdict(list)
    for r in rows:
        by_scene[r.get("scene") or "（没选）"].append(r)

    print(f"# capdebug 汇总：{len(rows)} 帧，{len(by_scene)} 个场景\n")
    print("## 每个场景页面说了什么（hint）\n")
    print("| 场景 | 帧数 | hint 分布 |")
    print("| --- | --- | --- |")
    for sc, rs in by_scene.items():
        c = Counter(r["hint"] + (f"/{r['zone']}" if r.get("zone") else "") for r in rs)
        print(f"| {sc} | {len(rs)} | " + "、".join(f"{k} {v}" for k, v in c.most_common()) + " |")

    print("\n## 度量（p10 / p50 / p90）\n")
    print("| 度量 | " + " | ".join(by_scene) + " |")
    print("| --- |" + " --- |" * len(by_scene))
    for m in METRICS:
        cells = []
        for sc in by_scene:
            xs = values(rows, sc, m)
            cells.append(" / ".join(fmt(pct(xs, q)) for q in (0.1, 0.5, 0.9)) if xs else "—")
        print(f"| {m} | " + " | ".join(cells) + " |")

    cur = current_thresholds()
    ok = lambda k, q: pct(values(rows, OK_SCENES, k), q)  # noqa: E731
    sc = lambda s, k, q: pct(values(rows, s, k), q)  # noqa: E731
    zone_glare_ok = max([x for x in (ok("glarePortrait", 0.95), ok("glareNumber", 0.95), ok("glareMrz", 0.95)) if x is not None], default=None)
    zone_glare_bad = max([x for x in (sc("反射", "glarePortrait", 0.5), sc("反射", "glareNumber", 0.5), sc("反射", "glareMrz", 0.5)) if x is not None], default=None)
    occ_ok = max([x for x in (ok("occNumber", 0.95), ok("occMrz", 0.95)) if x is not None], default=None)
    occ_bad = max([x for x in (sc("指", "occNumber", 0.5), sc("指", "occMrz", 0.5)) if x is not None], default=None)
    sugg = {
        "sizeMin": between(ok("size", 0.05), sc("遠い", "size", 0.9), bigger_is_bad=False),
        "sizeMax": between(ok("size", 0.95), sc("近い", "size", 0.1)),
        "zoneGlare": between(zone_glare_ok, zone_glare_bad),
        "occlusion": between(occ_ok, occ_bad),
        "portraitOcclusion": between(ok("occPortrait", 0.95), sc("指", "occPortrait", 0.5)),
        "sharpness": (ok("sharp", 0.1) or 0) * 0.8 if ok("sharp", 0.1) else None,
        "mrzSharpness": (ok("mrzSharp", 0.1) or 0) * 0.8 if ok("mrzSharp", 0.1) else None,
        "shake": (ok("shake", 0.9) or 0) * 1.5 if ok("shake", 0.9) is not None else None,
    }
    print("\n## 阈值建议（合格场景和做坏场景取中间；只是起点）\n")
    print("| 阈值 | 现在 | 建议 | 依据 |")
    print("| --- | --- | --- | --- |")
    why = {
        "sizeMin": "合格 p5 和 遠い p90 的中间",
        "sizeMax": "合格 p95 和 近い p10 的中间",
        "zoneGlare": "合格分区反光 p95 和 反射 p50 的中间",
        "occlusion": "合格号码/MRZ 遮挡 p95 和 指 p50 的中间",
        "portraitOcclusion": "合格人像遮挡 p95 和 指 p50 的中间",
        "sharpness": "合格 p10 × 0.8",
        "mrzSharpness": "合格 p10 × 0.8",
        "shake": "合格 p90 × 1.5",
    }
    for k, v in sugg.items():
        note = why[k] if v is not None else why[k] + "（数据分不开或没有这个场景，不给建议）"
        print(f"| {k} | {fmt(cur.get(k))} | {fmt(v)} | {note} |")
    okn = sum(len(by_scene.get(s, [])) for s in OK_SCENES)
    if okn:
        okhint = sum(1 for s in OK_SCENES for r in by_scene.get(s, []) if r["hint"] in ("ok", "hold"))
        print(f"\n合格场景里页面说 ok/hold 的帧：{okhint}/{okn}（{okhint / okn:.0%}）——太低说明阈值太严。")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
