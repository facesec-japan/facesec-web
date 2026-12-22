import { useState, type MutableRefObject } from "react";
import { docPoint, LAYOUTS, type Assessment, type DocKind, type Rect } from "./metrics";

/**
 * 定阈值用的开发者模式（ISSUE-20261222-1619 第 4 条）：住客页地址加 capdebug=1 才出。
 * 画面上画出找到的证件四边和人像／号码／MRZ 区，下面列每帧的度量；可以标场景，「コピー」把记录复制成 CSV。
 * **只有数字**：不存图、不传图，帧照旧只在手机内存里算（T11）。记录也只在内存里，关掉页面就没了。
 */

export type DebugLog = { t: number; scene: string; a: Assessment }[];

export function debugEnabled(): boolean {
  try {
    return new URLSearchParams(window.location.search).get("capdebug") === "1";
  } catch {
    return false;
  }
}

const n = (x: number | null | undefined, d = 3) => (x === null || x === undefined ? "" : x.toFixed(d));

export const CSV_HEADER = "t,scene,hint,zone,sides,size,overflow,offset,sharp,mrzSharp,glare,glarePortrait,glareNumber,glareMrz,occPortrait,occNumber,occMrz,shake,diff,presence,detail";

export function toCsvLine(e: DebugLog[number]): string {
  const a = e.a;
  return [
    e.t,
    e.scene,
    a.hint,
    a.zone ?? "",
    a.sides,
    n(a.size),
    n(a.overflow),
    n(a.offset),
    n(a.sharpness, 0),
    n(a.mrzSharpness, 0),
    n(a.glare, 4),
    n(a.zoneGlare.portrait, 4),
    n(a.zoneGlare.number, 4),
    n(a.zoneGlare.mrz, 4),
    n(a.occlusion.portrait),
    n(a.occlusion.number),
    n(a.occlusion.mrz),
    n(a.shake, 4),
    n(a.motion, 2),
    n(a.presence, 2),
    n(a.detail, 1),
  ].join(",");
}

function Overlay({ a, toView, docType }: { a: Assessment; toView: (p: { x: number; y: number }) => { x: number; y: number }; docType: DocKind }) {
  const q = a.quad;
  if (!q) return null;
  const pts = (ps: { x: number; y: number }[]) => ps.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");
  const zone = (r: Rect) => pts([docPoint(q, r.x, r.y), docPoint(q, r.x + r.w, r.y), docPoint(q, r.x + r.w, r.y + r.h), docPoint(q, r.x, r.y + r.h)].map(toView));
  const l = LAYOUTS[docType];
  return (
    <svg className="cap-debug-overlay" aria-hidden="true" data-testid="cap-debug-overlay">
      <polygon points={pts(q.map(toView))} fill="none" stroke="#00e5ff" strokeWidth={2} />
      <polygon points={zone(l.portrait)} fill="none" stroke="#ffd600" strokeWidth={1.5} />
      {l.number ? <polygon points={zone(l.number)} fill="none" stroke="#ff6d00" strokeWidth={1.5} /> : null}
      {l.mrz ? <polygon points={zone(l.mrz)} fill="none" stroke="#e040fb" strokeWidth={1.5} /> : null}
    </svg>
  );
}

const SCENES = ["", "平置き", "手持ち", "遠い", "近い", "反射", "指"];

function Panel({ a, count, logRef, sceneRef }: { a: Assessment | null; count: number; logRef: MutableRefObject<DebugLog>; sceneRef: MutableRefObject<string> }) {
  const [sc, setSc] = useState("");
  const [copied, setCopied] = useState<number | null>(null);
  const copy = async () => {
    const text = [CSV_HEADER, ...logRef.current.map(toCsvLine)].join("\n");
    try {
      await navigator.clipboard.writeText(text);
      setCopied(logRef.current.length);
    } catch {
      setCopied(-1);
    }
  };
  return (
    <div className="cap-debug" data-testid="cap-debug">
      <div className="row">
        <label>
          場面{" "}
          <select
            value={sc}
            onChange={(e) => {
              sceneRef.current = e.target.value;
              setSc(e.target.value);
            }}
          >
            {SCENES.map((s) => (
              <option key={s} value={s}>
                {s || "—"}
              </option>
            ))}
          </select>
        </label>
        <button type="button" className="link" onClick={() => void copy()}>
          コピー（{count}）
        </button>
        <button
          type="button"
          className="link"
          onClick={() => {
            logRef.current = [];
            setCopied(null);
          }}
        >
          クリア
        </button>
        {copied !== null ? <span className="small">{copied < 0 ? "コピーできませんでした" : `${copied} 行コピー`}</span> : null}
      </div>
      {a ? (
        <pre className="small" data-testid="cap-debug-metrics">
          {`hint=${a.hint}${a.zone ? `/${a.zone}` : ""} sides=${a.sides} size=${n(a.size, 2)} ovf=${n(a.overflow, 2)} off=${n(a.offset, 2)}
sharp=${n(a.sharpness, 0)} mrz=${n(a.mrzSharpness, 0)} glare=${n(a.glare, 3)} p/n/m=${n(a.zoneGlare.portrait, 3)}/${n(a.zoneGlare.number, 3)}/${n(a.zoneGlare.mrz, 3)}
occ p/n/m=${n(a.occlusion.portrait, 2)}/${n(a.occlusion.number, 2)}/${n(a.occlusion.mrz, 2)} shake=${n(a.shake, 3)} diff=${n(a.motion, 1)} pres=${n(a.presence, 1)}`}
        </pre>
      ) : null}
    </div>
  );
}

export const CaptureDebug = { Overlay, Panel };
