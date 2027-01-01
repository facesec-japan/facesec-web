import { useEffect, useRef, useState } from "react";
import { useI18n, type MessageKey } from "../../../i18n";
import { CaptureDebug, debugEnabled, debugStore } from "./CaptureDebug";
import { assess, BestFrame, DEFAULT_THRESHOLDS, LAYOUTS, SteadyTimer, toGray, type Assessment, type DocKind, type Gray, type Hint, type Quad, type Rect, type Zone } from "./metrics";

/**
 * 证件实时取景 + 自动拍（ISSUE-20261210-1520 A 段；ISSUE-20261222-1619 远近、分区反光、拿在手里）。
 * 打开就是后置相机；每 150ms 在“取景框＋外面一圈”里找证件四条边、算远近、反光（人像、号码、MRZ 分开）、手指、拿稳没有、清晰度，
 * 底下只出一句提示；连续合格约 0.6 秒自动拍：合格的那几帧里挑最清楚的一帧（当场画成全分辨率），
 * 按“框 ∪ 证件实际外框”再留一点边裁，交给上层上传、识别；识别期间相机不关，画面显示“確認中”。
 * 帧只在内存里算，不存、不传；只上传自动拍的那一张。地址里有 capdebug=1 时显示每帧的度量（只有数字，定阈值用）。
 * 自动拍只在“读不出”之后接着来（那边有次数上限）；轻微问题、其他错误之后，或连续 3 次不是 ok，就停自动拍、出快门（T11 12/14）。
 * 页面切到后台就关相机，回来再开（相机灯不一直亮着）。
 */

/** 取景框占画面宽度的比例 */
const FRAME_WIDTH = 0.88;
/** 分析图里取景框的宽度（像素） */
const ANALYSIS_FRAME_WIDTH = 400;
/** 分析时框外四边各看多少（相对框宽、高）：找证件的边、看出没出框 */
const LOOK_OUTSIDE = 0.18;
/** 拍下的图在“框 ∪ 证件外框”外再留多少边（相对框宽、高） */
const MARGIN = 0.06;
/** 多久没自动拍就出快门按钮 */
const MANUAL_AFTER_MS = 15_000;
const TICK_MS = 150;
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

const HINT_KEY: Record<Exclude<Hint, "glare">, MessageKey> = {
  fitFrame: "guest.capture.hint.fitFrame",
  closer: "guest.capture.hint.closer",
  farther: "guest.capture.hint.farther",
  occluded: "guest.capture.hint.occluded",
  blur: "guest.capture.hint.blur",
  hold: "guest.capture.hint.hold",
  ok: "guest.capture.hint.ok",
};
const GLARE_KEY: Record<Zone, MessageKey> = {
  portrait: "guest.capture.hint.glare.portrait",
  number: "guest.capture.hint.glare.number",
  mrz: "guest.capture.hint.glare.mrz",
};

export function hintKey(hint: Hint, zone: Zone | null): MessageKey {
  if (hint === "glare") return zone ? GLARE_KEY[zone] : "guest.capture.hint.glare";
  return HINT_KEY[hint];
}

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface Geometry {
  /** 取景框在视频原始像素里的位置 */
  frame: Box;
  /** 取景框在画面（CSS 像素）里的位置，用来画框 */
  view: Box;
  /** 视频像素 → 画面像素：x * scale − ox */
  scale: number;
  ox: number;
  oy: number;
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
  return { frame, view, scale, ox, oy };
}

/** 分析图的范围（视频像素）：框外四边各看 LOOK_OUTSIDE，不超出视频 */
function analysisCrop(g: Geometry, vw: number, vh: number): Box {
  const x = Math.max(0, g.frame.x - g.frame.w * LOOK_OUTSIDE);
  const y = Math.max(0, g.frame.y - g.frame.h * LOOK_OUTSIDE);
  return { x, y, w: Math.min(vw, g.frame.x + g.frame.w * (1 + LOOK_OUTSIDE)) - x, h: Math.min(vh, g.frame.y + g.frame.h * (1 + LOOK_OUTSIDE)) - y };
}

/** 拍下的范围（视频像素）：框 ∪ 证件外框，再留 MARGIN */
function shotCrop(g: Geometry, quadVideo: Quad | null, vw: number, vh: number): Box {
  let x0 = g.frame.x;
  let y0 = g.frame.y;
  let x1 = g.frame.x + g.frame.w;
  let y1 = g.frame.y + g.frame.h;
  if (quadVideo) {
    x0 = Math.min(x0, ...quadVideo.map((p) => p.x));
    y0 = Math.min(y0, ...quadVideo.map((p) => p.y));
    x1 = Math.max(x1, ...quadVideo.map((p) => p.x));
    y1 = Math.max(y1, ...quadVideo.map((p) => p.y));
  }
  const mx = g.frame.w * MARGIN;
  const my = g.frame.h * MARGIN;
  const sx = Math.max(0, x0 - mx);
  const sy = Math.max(0, y0 - my);
  return { x: sx, y: sy, w: Math.min(vw, x1 + mx) - sx, h: Math.min(vh, y1 + my) - sy };
}

export function LiveCapture({
  docType,
  onCapture,
  onUnavailable,
  onUseFile,
}: {
  docType: DocKind;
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
  const [hint, setHint] = useState<{ hint: Hint; zone: Zone | null }>({ hint: "fitFrame", zone: null });
  const [serverHint, setServerHint] = useState<MessageKey | null>(null);
  const [checking, setChecking] = useState(false);
  // 拍到那一下框闪一次绿（T20 1521 A1）
  const [flash, setFlash] = useState(false);
  const [debug] = useState(debugEnabled);
  // 开发者模式：一开始就出快门（默认不自动拍）
  const [manual, setManual] = useState(debug);
  const [dbg, setDbg] = useState<{ a: Assessment; count: number; toView: (p: { x: number; y: number }) => { x: number; y: number } } | null>(null);
  const busy = useRef(false);
  // 开发者模式默认不自动拍（一直量）；面板上可以打开
  const auto = useRef(!debug);
  const captureRef = useRef<() => void>(() => {});
  const aspect = LAYOUTS[docType].aspect;

  useEffect(() => {
    let stream: MediaStream | null = null;
    let timer: number | undefined;
    let manualTimer: number | undefined;
    let stopped = false;
    let starting = false;
    let fails = 0;
    const steady = new SteadyTimer();
    const best = new BestFrame();
    let prev: { gray: Gray; quad: Quad | null } | null = null;
    let lastQuadVideo: Quad | null = null;
    const small = document.createElement("canvas");
    const sctx = small.getContext("2d", { willReadFrequently: true });
    // 最清楚那一帧的全分辨率画面（只在内存里）
    const bestCanvas = document.createElement("canvas");

    const geo = (): Geometry | null => {
      const v = videoRef.current;
      const box = boxRef.current;
      if (!v || !box || !v.videoWidth) return null;
      return geometry(box.clientWidth, box.clientHeight, v.videoWidth, v.videoHeight, aspect);
    };

    /** 把当前视频帧按 crop 画到 canvas */
    const grab = (target: HTMLCanvasElement, crop: Box) => {
      const v = videoRef.current!;
      target.width = Math.round(crop.w);
      target.height = Math.round(crop.h);
      target.getContext("2d")?.drawImage(v, crop.x, crop.y, crop.w, crop.h, 0, 0, target.width, target.height);
    };

    /** useBest：自动拍用挑好的那帧；快门拍当前这帧 */
    const snap = async (useBest: boolean) => {
      const v = videoRef.current;
      const g = geo();
      if (!v || !g || busy.current) return;
      busy.current = true;
      setChecking(true);
      setServerHint(null);
      // 人盯着证件看，不一定看得到字：框闪绿，能震的手机震一下（iPhone 没有 vibrate，就不震）
      setFlash(true);
      window.setTimeout(() => setFlash(false), 600);
      try {
        navigator.vibrate?.(60);
      } catch {
        /* 有的浏览器不让震，算了 */
      }
      if (!useBest || !best.has) grab(bestCanvas, shotCrop(g, lastQuadVideo, v.videoWidth, v.videoHeight));
      const blob = await new Promise<Blob | null>((r) => bestCanvas.toBlob(r, "image/jpeg", 0.92));
      bestCanvas.width = 0;
      bestCanvas.height = 0;
      best.reset();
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
    captureRef.current = () => void snap(false);

    const tick = () => {
      const v = videoRef.current;
      const g = geo();
      if (!v || !g || !sctx || busy.current) return;
      setView((old) => (old && old.w === g.view.w && old.h === g.view.h && old.x === g.view.x ? old : g.view));
      const crop = analysisCrop(g, v.videoWidth, v.videoHeight);
      const k = ANALYSIS_FRAME_WIDTH / g.frame.w;
      const w = Math.max(1, Math.round(crop.w * k));
      const h = Math.max(1, Math.round(crop.h * k));
      if (small.width !== w || small.height !== h) {
        small.width = w;
        small.height = h;
      }
      sctx.drawImage(v, crop.x, crop.y, crop.w, crop.h, 0, 0, w, h);
      const rgba = sctx.getImageData(0, 0, w, h).data;
      const gray = toGray(rgba, w, h);
      const inner: Rect = { x: (g.frame.x - crop.x) / crop.w, y: (g.frame.y - crop.y) / crop.h, w: g.frame.w / crop.w, h: g.frame.h / crop.h };
      const a = assess({ gray, rgba }, prev, docType, inner, DEFAULT_THRESHOLDS);
      prev = { gray, quad: a.quad };
      // 分析图像素 → 视频像素
      const toVideo = (p: { x: number; y: number }) => ({ x: crop.x + (p.x / w) * crop.w, y: crop.y + (p.y / h) * crop.h });
      lastQuadVideo = a.quad ? (a.quad.map(toVideo) as Quad) : null;
      setHint((o) => (o.hint === a.hint && o.zone === a.zone ? o : { hint: a.hint, zone: a.zone }));
      const ok = a.hint === "ok";
      // 合格帧里更清楚的，当场画成全分辨率
      if (ok && auto.current && best.offer(a)) grab(bestCanvas, shotCrop(g, lastQuadVideo, v.videoWidth, v.videoHeight));
      const ready = steady.push(ok, performance.now());
      if (!steady.running) best.reset();
      if (debug) {
        const toView = (p: { x: number; y: number }) => {
          const q = toVideo(p);
          return { x: q.x * g.scale - g.ox, y: q.y * g.scale - g.oy };
        };
        const log = debugStore.log;
        log.push({ t: Math.round(performance.now()), scene: debugStore.scene, doc: docType, a });
        if (log.length > 3000) log.splice(0, log.length - 3000);
        setDbg({ a, count: log.length, toView });
      }
      if (ready && auto.current) void snap(true);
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
      best.reset();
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
      bestCanvas.width = 0;
      bestCanvas.height = 0;
    };
    // 相机只在进入这一步时开一次；回调变了也不重开
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [docType]);

  // 快门出来时要看得到（矮屏、工具栏多的浏览器上可能在下面）
  const shutterRef = useRef<HTMLButtonElement>(null);
  const showShutter = manual && !checking;
  useEffect(() => {
    if (showShutter) shutterRef.current?.scrollIntoView?.({ block: "nearest" });
  }, [showShutter]);

  const message: MessageKey = checking ? "guest.capture.checking" : (serverHint ?? hintKey(hint.hint, hint.zone));

  return (
    <div className="live-capture">
      {/* 相机框正上方固定一行：会自动拍；快门出来以后换成第二句（T20 民宿_老板1227下午三件 A1，ISSUE-1521） */}
      <p className="live-lead" data-testid="live-lead">
        {t(manual ? "guest.capture.lead.manual" : "guest.capture.lead.auto")}
      </p>
      <div className="live-box" ref={boxRef} data-testid="live-capture">
        <video ref={videoRef} playsInline muted autoPlay />
        {view ? (
          <div
            className={`live-frame${hint.hint === "ok" || checking ? " good" : ""}${flash ? " flash" : ""}`}
            style={{ left: view.x, top: view.y, width: view.w, height: view.h }}
            aria-hidden="true"
          />
        ) : null}
        {debug && dbg ? <CaptureDebug.Overlay a={dbg.a} toView={dbg.toView} docType={docType} /> : null}
        <p className="live-hint" role="status" aria-live="polite" data-testid="live-hint">
          {t(message)}
        </p>
      </div>
      <div className="row">
        {manual && !checking ? (
          <button className="primary" type="button" ref={shutterRef} onClick={() => captureRef.current()}>
            {t("guest.capture.shutter")}
          </button>
        ) : null}
        <button className="link" type="button" onClick={onUseFile}>
          {t("guest.capture.useFile")}
        </button>
      </div>
      {debug ? <CaptureDebug.Panel a={dbg?.a ?? null} count={dbg?.count ?? 0} autoRef={auto} /> : null}
    </div>
  );
}
