import { useEffect, useState, type MutableRefObject } from "react";
import { docPoint, LAYOUTS, type Assessment, type DocKind, type Rect } from "./metrics";

/**
 * 定阈值用的开发者模式（ISSUE-20261222-1619 第 4 条）：住客页地址加 capdebug=1 才出。
 * 画面上画出找到的证件四边和人像／号码／MRZ 区，下面列每帧的度量；可以标场景，「コピー」把记录复制成 CSV。
 * 这个模式下**默认不自动拍**（一直量，合格的场景也记得下）；要给服务端看就勾「自動撮影」或按快门。
 * **只有数字**：不存图、不传图，帧照旧只在手机内存里算（T11）。记录在这个页面的内存里，换步骤、重拍都还在，关掉页面就没了。
 */

export type DebugLog = { t: number; scene: string; doc?: DocKind; a: Assessment }[];

/** 这一页里的记录和场景（取景组件重建也不丢） */
/**
 * 记录放在模块里（只在内存、只有数字），离开拍照那页也不丢：老板拍完顺手走到完成页，也还能在
 * 页面下面的「調査ログ」条里复制（1/1、12/30 两次都是走完了才发现拿不到，ISSUE-20261222-1619）。刷新页面就没了。
 */
export const debugStore: { log: DebugLog; scene: string; panelOpen: number } = { log: [], scene: "", panelOpen: 0 };

export { debugEnabled } from "./debugFlag";

const n = (x: number | null | undefined, d = 3) => (x === null || x === undefined ? "" : x.toFixed(d));

export const CSV_HEADER = "t,scene,hint,zone,sides,size,overflow,offset,sharp,mrzSharp,glare,glarePortrait,glareNumber,glareMrz,occPortrait,occNumber,occMrz,shake,diff,presence,detail,doc";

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
    e.doc ?? "",
  ].join(",");
}

/** 记录复制成 CSV；返回行数，复制不了返回 -1 */
async function copyLog(): Promise<number> {
  const text = [CSV_HEADER, ...debugStore.log.map(toCsvLine)].join("\n");
  try {
    await navigator.clipboard.writeText(text);
    return debugStore.log.length;
  } catch {
    return -1;
  }
}

/**
 * 拍照那页以外（证件确认、自拍、完成页……）：有记录就在页面最下面留一条「調査ログ N 行 コピー」。
 * 只在 debugEnabled() 时由 GuestApp 放进来；prod 构建（VITE_CAPDEBUG=off）整个不进包。
 */
function Carry() {
  const [count, setCount] = useState(debugStore.log.length);
  const [hidden, setHidden] = useState(debugStore.panelOpen > 0);
  const [copied, setCopied] = useState<number | null>(null);
  useEffect(() => {
    const id = window.setInterval(() => {
      setCount(debugStore.log.length);
      setHidden(debugStore.panelOpen > 0);
    }, 1000);
    return () => window.clearInterval(id);
  }, []);
  if (hidden || count === 0) return null;
  return (
    <div className="cap-debug cap-debug-carry" data-testid="cap-debug-carry">
      <span className="small">調査ログ {count} 行</span>{" "}
      <button type="button" className="link" onClick={() => void copyLog().then(setCopied)}>
        コピー
      </button>
      {copied !== null ? <span className="small">{copied < 0 ? "コピーできませんでした" : `${copied} 行コピー`}</span> : null}
    </div>
  );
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

function Panel({ a, count, autoRef }: { a: Assessment | null; count: number; autoRef: MutableRefObject<boolean> }) {
  const [sc, setSc] = useState(debugStore.scene);
  const [autoOn, setAutoOn] = useState(false);
  const [copied, setCopied] = useState<number | null>(null);
  const copy = async () => setCopied(await copyLog());
  // 拍照那页开着时，页面下面的「調査ログ」条不出（这里已经有「コピー」）
  useEffect(() => {
    debugStore.panelOpen += 1;
    return () => {
      debugStore.panelOpen -= 1;
    };
  }, []);
  return (
    <div className="cap-debug" data-testid="cap-debug">
      <div className="row">
        <label>
          場面{" "}
          <select
            value={sc}
            onChange={(e) => {
              debugStore.scene = e.target.value;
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
            debugStore.log = [];
            setCopied(null);
          }}
        >
          クリア
        </button>
        {copied !== null ? <span className="small">{copied < 0 ? "コピーできませんでした" : `${copied} 行コピー`}</span> : null}
      </div>
      <label className="small">
        <input
          type="checkbox"
          checked={autoOn}
          onChange={(e) => {
            autoRef.current = e.target.checked;
            setAutoOn(e.target.checked);
          }}
        />{" "}
        自動撮影（オフの間は測るだけ。送るときは「撮影する」）
      </label>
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

export const CaptureDebug = { Overlay, Panel, Carry };
