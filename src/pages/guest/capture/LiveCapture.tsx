import { useEffect, useRef, useState } from "react";
import { useI18n, type MessageKey } from "../../../i18n";
import { assess, DEFAULT_THRESHOLDS, LAYOUT, SteadyTimer, toGray, type DocShape, type Gray, type Hint, type Rect } from "./metrics";

/**
 * 证件实时取景 + 自动拍（ISSUE-20261210-1520 A 段）。
 * 打开就是后置相机；每 250ms 在取景框里算一次清晰度、反光、在不在框里、拿稳没有，底下只出一句提示；
 * 连续合格约 0.5 秒自动拍一张（框和四周留一点边），交给上层上传、识别；识别期间相机不关，画面显示“確認中”。
 * 帧只在内存里算，不存、不传；只上传自动拍的那一张。
 * 自动拍只在“读不出”之后接着来（那边有次数上限）；轻微问题、其他错误之后，或连续 3 次不是 ok，就停自动拍、出快门（T11 12/14）。
 * 页面切到后台就关相机，回来再开（相机灯不一直亮着）。
 */

/** 取景框占画面宽度的比例 */
const FRAME_WIDTH = 0.88;
/** 分析图的宽度（像素） */
const ANALYSIS_WIDTH = 480;
/** 框外上下各留多少（相对框高）给“框外边缘带” */
const BAND = 0.16;
/** 拍下的图在框外留多少边（相对框宽、框高） */
const MARGIN = 0.06;
/** 多久没自动拍就出快门按钮 */
const MANUAL_AFTER_MS = 15_000;
const TICK_MS = 250;
/** 连续几次不是 ok 就停自动拍，只出快门 */
const AUTO_FAIL_LIMIT = 3;

export type CaptureResult =
  | { ok: true }
  | {
      ok: false;
      hint: MessageKey;
      /** 下一张还能不能自动拍：读不出（有次数上限）可以；轻微问题、其他错误要住客自己按快门，免得拿着不动就一直拍、一直识别 */
      auto?: boolean;
    };

const HINT_KEY: Record<Hint, MessageKey> = {
  fitFrame: "guest.capture.hint.fitFrame",
  glare: "guest.capture.hint.glare",
  blur: "guest.capture.hint.blur",
  hold: "guest.capture.hint.hold",
  ok: "guest.capture.hint.ok",
};

interface Geometry {
  /** 取景框在视频原始像素里的位置 */
  frame: { x: number; y: number; w: number; h: number };
  /** 取景框在画面（CSS 像素）里的位置，用来画框 */
  view: { x: number; y: number; w: number; h: number };
}

/** 画面用 object-fit: cover 铺满容器；按容器尺寸算出框，再换算到视频像素 */
function geometry(cw: number, ch: number, vw: number, vh: number, aspect: number): Geometry {
  const fw = cw * FRAME_WIDTH;
  const fh = Math.min(fw / aspect, ch * 0.8);
  const fwAdj = fh * aspect;
  const view = { x: (cw - fwAdj) / 2, y: (ch - fh) / 2, w: fwAdj, h: fh };
  const scale = Math.max(cw / vw, ch / vh);
  const ox = (vw * scale - cw) / 2;
  const oy = (vh * scale - ch) / 2;
  const frame = { x: (view.x + ox) / scale, y: (view.y + oy) / scale, w: view.w / scale, h: view.h / scale };
  return { frame, view };
}

export function LiveCapture({
  shape,
  onCapture,
  onUnavailable,
  onUseFile,
}: {
  shape: DocShape;
  /** 上传、识别；返回 ok 就结束，不 ok 就带着提示接着扫 */
  onCapture: (jpeg: Blob) => Promise<CaptureResult>;
  /** 没有相机、没给权限：改用拍照/选图 */
  onUnavailable: () => void;
  onUseFile: () => void;
}) {
  const { t } = useI18n();
  const boxRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const [view, setView] = useState<Geometry["view"] | null>(null);
  const [hint, setHint] = useState<Hint>("fitFrame");
  const [serverHint, setServerHint] = useState<MessageKey | null>(null);
  const [checking, setChecking] = useState(false);
  const [manual, setManual] = useState(false);
  const busy = useRef(false);
  const auto = useRef(true);
  const captureRef = useRef<() => void>(() => {});
  const aspect = LAYOUT[shape].aspect;

  useEffect(() => {
    let stream: MediaStream | null = null;
    let timer: number | undefined;
    let manualTimer: number | undefined;
    let stopped = false;
    let starting = false;
    let fails = 0;
    const steady = new SteadyTimer();
    let prev: Gray | null = null;
    const small = document.createElement("canvas");
    const sctx = small.getContext("2d", { willReadFrequently: true });

    const geo = (): Geometry | null => {
      const v = videoRef.current;
      const box = boxRef.current;
      if (!v || !box || !v.videoWidth) return null;
      return geometry(box.clientWidth, box.clientHeight, v.videoWidth, v.videoHeight, aspect);
    };

    const snap = async () => {
      const v = videoRef.current;
      const g = geo();
      if (!v || !g || busy.current) return;
      busy.current = true;
      setChecking(true);
      setServerHint(null);
      const mx = g.frame.w * MARGIN;
      const my = g.frame.h * MARGIN;
      const sx = Math.max(0, g.frame.x - mx);
      const sy = Math.max(0, g.frame.y - my);
      const sw = Math.min(v.videoWidth - sx, g.frame.w + 2 * mx);
      const sh = Math.min(v.videoHeight - sy, g.frame.h + 2 * my);
      const c = document.createElement("canvas");
      c.width = Math.round(sw);
      c.height = Math.round(sh);
      c.getContext("2d")?.drawImage(v, sx, sy, sw, sh, 0, 0, c.width, c.height);
      const blob = await new Promise<Blob | null>((r) => c.toBlob(r, "image/jpeg", 0.92));
      c.width = 0;
      c.height = 0;
      const res: CaptureResult = blob ? await onCapture(blob) : { ok: false, hint: "guest.capture.hint.retry" };
      if (stopped) return;
      if (!res.ok) {
        setServerHint(res.hint);
        fails += 1;
        if (!res.auto || fails >= AUTO_FAIL_LIMIT) {
          auto.current = false;
          setManual(true);
        }
      }
      steady.reset();
      prev = null;
      busy.current = false;
      setChecking(false);
    };
    captureRef.current = () => void snap();

    const tick = () => {
      const v = videoRef.current;
      const g = geo();
      if (!v || !g || !sctx || busy.current) return;
      setView((old) => (old && old.w === g.view.w && old.h === g.view.h && old.x === g.view.x ? old : g.view));
      const bandPx = g.frame.h * BAND;
      const sy = Math.max(0, g.frame.y - bandPx);
      const sh = Math.min(v.videoHeight - sy, g.frame.h + 2 * bandPx);
      const w = ANALYSIS_WIDTH;
      const h = Math.max(1, Math.round((sh / g.frame.w) * w));
      if (small.width !== w || small.height !== h) {
        small.width = w;
        small.height = h;
      }
      sctx.drawImage(v, g.frame.x, sy, g.frame.w, sh, 0, 0, w, h);
      const gray = toGray(sctx.getImageData(0, 0, w, h).data, w, h);
      const inner: Rect = { x: 0, y: (g.frame.y - sy) / sh, w: 1, h: g.frame.h / sh };
      const a = assess(gray, prev, shape, inner, DEFAULT_THRESHOLDS);
      prev = gray;
      setHint(a.hint);
      if (steady.push(a.hint === "ok", performance.now()) && auto.current) void snap();
    };

    const startCamera = async () => {
      if (starting || stream) return;
      starting = true;
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error("no getUserMedia");
        const s = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { facingMode: { ideal: "environment" }, width: { ideal: 2560 }, height: { ideal: 1440 } },
        });
        // 等相机的时候离开了这一步、或切到了后台：马上关掉
        if (stopped || document.hidden) {
          s.getTracks().forEach((tr) => tr.stop());
          return;
        }
        stream = s;
        const v = videoRef.current;
        if (!v) return;
        v.srcObject = s;
        await v.play().catch(() => {});
        timer = window.setInterval(tick, TICK_MS);
        manualTimer ??= window.setTimeout(() => setManual(true), MANUAL_AFTER_MS);
      } catch {
        if (!stopped) onUnavailable();
      } finally {
        starting = false;
      }
    };

    const stopCamera = () => {
      window.clearInterval(timer);
      timer = undefined;
      stream?.getTracks().forEach((tr) => tr.stop());
      stream = null;
      const v = videoRef.current;
      if (v) v.srcObject = null;
      steady.reset();
      prev = null;
    };

    const onVisibility = () => {
      if (document.hidden) stopCamera();
      else if (!stopped) void startCamera();
    };
    document.addEventListener("visibilitychange", onVisibility);
    void startCamera();

    return () => {
      stopped = true;
      document.removeEventListener("visibilitychange", onVisibility);
      stopCamera();
      window.clearTimeout(manualTimer);
      small.width = 0;
      small.height = 0;
    };
    // 相机只在进入这一步时开一次；回调变了也不重开
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shape]);

  const message: MessageKey = checking ? "guest.capture.checking" : (serverHint ?? HINT_KEY[hint]);

  return (
    <div className="live-capture">
      <div className="live-box" ref={boxRef} data-testid="live-capture">
        <video ref={videoRef} playsInline muted autoPlay />
        {view ? (
          <div
            className={`live-frame${hint === "ok" || checking ? " good" : ""}`}
            style={{ left: view.x, top: view.y, width: view.w, height: view.h }}
            aria-hidden="true"
          />
        ) : null}
        <p className="live-hint" role="status" aria-live="polite" data-testid="live-hint">
          {t(message)}
        </p>
      </div>
      <div className="row">
        {manual && !checking ? (
          <button className="primary" type="button" onClick={() => captureRef.current()}>
            {t("guest.capture.shutter")}
          </button>
        ) : null}
        <button className="link" type="button" onClick={onUseFile}>
          {t("guest.capture.useFile")}
        </button>
      </div>
    </div>
  );
}
