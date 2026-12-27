import { ProblemPanel } from "./ProblemPanel";
import { useEffect, useRef, useState, type ComponentType, type ReactNode } from "react";
import { ErrorNotice, InfoNotice } from "../../components/Notice";
import { run, type ApiClient, type Schemas } from "../../lib/api";
import { useI18n } from "../../i18n";
import { MockLiveness } from "./MockLiveness";
import { livenessErrorCode } from "./liveness/credentials";
import type { AmplifyLivenessProps } from "./liveness/AmplifyLiveness";
import { TOKEN_INVALID_CODES } from "./session";

type Guest = Schemas["Guest"];
type LivenessSession = Schemas["LivenessSession"];
type MatchResult = Schemas["GuestFaceMatchResult"];

const MOCK = import.meta.env.VITE_MOCK_LIVENESS === "1";
const DOCUMENT_PROBLEMS = new Set(["DOCUMENT_UNREADABLE", "DOCUMENT_NOT_UPLOADED"]);

type LivenessComponent = ComponentType<AmplifyLivenessProps>;
let loader: Promise<LivenessComponent> | null = null;
/** 活体组件的分块按需加载；加载失败下次重新加载 */
function loadLiveness(): Promise<LivenessComponent> {
  loader ??= import("./liveness/AmplifyLiveness").then(
    (m) => m.default,
    (e: unknown) => {
      loader = null;
      throw e;
    },
  );
  return loader;
}

type Phase =
  | { kind: "intro" }
  | { kind: "starting" }
  | { kind: "capture"; session: LivenessSession; real: { Detector: LivenessComponent; identityPoolId: string } | null }
  | { kind: "checking" }
  | { kind: "retry"; attemptsLeft: number | undefined }
  | { kind: "failed" };

/** 活体自拍 → 和证件照比对（90 以上通过；不到 90 重拍；两次不过提示联系运营方）。页面不存自拍；平台送终端那张退房后 90 天删（T3） */
export function SelfieStep({
  client,
  guest,
  onFinished,
  onPassed,
  onRetakeDocument,
  onTokenInvalid,
  onOtherDevice,
}: {
  client: ApiClient;
  guest: Guest;
  onFinished: () => void;
  /** 比对通过（平台回的这位住客）。没给就和 onFinished 一样 */
  onPassed?: (g: Guest) => void;
  /** 证件那边的问题（证件上找不到人脸、证件没被接受）：回到拍证件这一步 */
  onRetakeDocument: (code: string) => void;
  onTokenInvalid: () => void;
  /** 这位住客已经在别的端末上开始登记（平台回 404） */
  onOtherDevice: () => void;
}) {
  const { t, tError, lang } = useI18n();
  const [phase, setPhase] = useState<Phase>(guest.faceMatch === "FAILED" ? { kind: "failed" } : { kind: "intro" });
  const [error, setError] = useState<string | null>(null);

  const fail = (code: string, status: number, back: Phase) => {
    if (TOKEN_INVALID_CODES.has(code) || status === 401) return onTokenInvalid();
    // 开会话或比对时说证件有问题（契约：DOCUMENT_UNREADABLE = 证件上没找到人脸，不扣次数；DOCUMENT_NOT_UPLOADED = 证件没被接受）
    if (DOCUMENT_PROBLEMS.has(code)) return onRetakeDocument(code);
    if (code === "NOT_FOUND") return onOtherDevice();
    setError(code);
    setPhase(back);
  };

  async function start() {
    setError(null);
    setPhase({ kind: "starting" });
    // 会话 3 分钟内要开始：先建会话，同时下载活体组件
    const [r, Detector] = await Promise.all([
      run<LivenessSession>(client.POST("/public/guest/guests/{guestId}/liveness", { params: { path: { guestId: guest.id } } })),
      MOCK ? Promise.resolve(null) : loadLiveness().catch(() => null),
    ]);
    if (!r.ok) return fail(r.code, r.status, { kind: "intro" });
    const pool = r.data.credentialsProvider;
    if (pool) {
      const D = Detector ?? (await loadLiveness().catch(() => null));
      if (!D) return fail("LIVENESS_UNAVAILABLE", 0, { kind: "intro" });
      setPhase({ kind: "capture", session: r.data, real: { Detector: D, identityPoolId: pool } });
    } else if (MOCK) {
      setPhase({ kind: "capture", session: r.data, real: null });
    } else {
      fail("LIVENESS_UNAVAILABLE", 0, { kind: "intro" });
    }
  }

  async function complete(sessionId: string) {
    setPhase({ kind: "checking" });
    const r = await run<MatchResult>(
      client.POST("/public/guest/guests/{guestId}/liveness/{sessionId}/complete", { params: { path: { guestId: guest.id, sessionId } } }),
    );
    if (!r.ok) return fail(r.code, r.status, { kind: "intro" });
    if (r.data.result === "PASS") {
      if (onPassed && r.data.guest) onPassed(r.data.guest);
      else onFinished();
    }
    else if (r.data.result === "RETRY") setPhase({ kind: "retry", attemptsLeft: r.data.attemptsLeft });
    else setPhase({ kind: "failed" });
  }

  if (phase.kind === "failed") {
    return (
      // E5：比对不过（T20 1b）
      <ProblemPanel
        testId="problem-face-mismatch"
        icon="face"
        title={t("guest.problem.faceMismatch.title")}
        body={t("guest.problem.faceMismatch.body")}
        next={t("guest.problem.faceMismatch.next")}
        actions={
          <button className="secondary" type="button" onClick={onFinished}>
            {t("guest.problem.otherGuests")}
          </button>
        }
      />
    );
  }

  // 第二屏（T20 1521 A2）：按了「撮影を始める」以后整屏只剩「‹ 戻る」、一行字、相机框；准备中、照合中也在同一个框里
  if (phase.kind === "starting" || phase.kind === "capture" || phase.kind === "checking") {
    const checking = phase.kind === "checking";
    return (
      <SelfieCameraScreen
        title={t(checking ? "guest.selfie.checkingTitle" : "guest.selfie.fitFace")}
        backLabel={t("guest.selfie.back")}
        // 照合中不能退（比对的请求已经发出去了）
        onBack={checking ? undefined : () => setPhase({ kind: "intro" })}
        upright={t("guest.selfie.holdUpright")}
      >
        {phase.kind === "starting" ? (
          <div className="selfie-wait" role="status">
            <span className="spinner" aria-hidden="true" />
            <strong>{t("guest.selfie.preparing")}</strong>
          </div>
        ) : checking ? (
          <div className="selfie-wait" role="status">
            <span className="spinner" aria-hidden="true" />
            <strong>{t("guest.selfie.comparing")}</strong>
            <span>{t("guest.selfie.comparingWait")}</span>
          </div>
        ) : phase.real ? (
          <div className="liveness">
            <phase.real.Detector
              sessionId={phase.session.sessionId}
              region={phase.session.region}
              identityPoolId={phase.real.identityPoolId}
              lang={lang}
              onComplete={() => void complete(phase.session.sessionId)}
              onCancel={() => setPhase({ kind: "intro" })}
              // 出错后这个会话不能再用：回到开始，重新建会话
              onError={(state) => fail(livenessErrorCode(state), 0, { kind: "intro" })}
            />
          </div>
        ) : MOCK ? (
          // 只在 VITE_MOCK_LIVENESS=1 的构建里有；上线构建会整个去掉
          <MockLiveness onComplete={() => void complete(phase.session.sessionId)} onCancel={() => setPhase({ kind: "intro" })} />
        ) : null}
      </SelfieCameraScreen>
    );
  }

  // 第一屏：说明都在这里（明亮的地方、摘帽子、黄框变色、保存 90 天）；没通过要再来时最上面写剩几次
  return (
    <div>
      <h1 className="screen-title">{t("guest.selfie.title")}</h1>
      {phase.kind === "retry" ? (
        <InfoNotice>
          {t("guest.selfie.retry")}
          {phase.attemptsLeft !== undefined ? ` ${t("guest.selfie.attemptsLeft", { n: phase.attemptsLeft })}` : ""}
        </InfoNotice>
      ) : null}
      {/* 横着拿时圆框在屏幕外面（T20 12/25 ISSUE-0725）：只在横屏、矮屏时出 */}
      <p className="landscape-only notice notice-warn" data-testid="hold-upright">
        {t("guest.selfie.holdUpright")}
      </p>
      <ul className="tips">
        <li>{t("guest.selfie.tip.light")}</li>
        <li>{t("guest.selfie.tip.face")}</li>
      </ul>
      {/* 闪光提醒：AWS 要求开始以前一定让人看到，不折起来（第二屏关掉了 AWS 自己的那块） */}
      <div className="notice notice-warn selfie-flash" data-testid="selfie-flash">
        <strong>{t("guest.selfie.flash.title")}</strong>
        <span>{t("guest.selfie.flash.body")}</span>
      </div>
      <p className="muted small">{t("guest.privacy.selfie")}</p>
      {error ? <ErrorNotice>{tError(error)}</ErrorNotice> : null}
      <button className="primary" type="button" onClick={() => void start()}>
        {t(phase.kind === "retry" ? "guest.selfie.again" : "guest.selfie.start")}
      </button>
    </div>
  );
}

/**
 * 拍脸的第二屏：盖住整页、回到最上面、后面不能滚；相机框的高＝能看到的高度（100svh）减去上面一行，
 * 最矮的 iPhone（375×667，去掉浏览器的条约 550）也整个看得到。横着拿时盖一层「縦に持ってください」。
 */
function SelfieCameraScreen({ title, backLabel, onBack, upright, children }: { title: string; backLabel: string; onBack?: () => void; upright: string; children: ReactNode }) {
  const titleRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    window.scrollTo(0, 0);
    // 读屏的人知道换了一屏
    titleRef.current?.focus({ preventScroll: true });
    const root = document.documentElement;
    const before = root.style.overflow;
    root.style.overflow = "hidden";
    return () => {
      root.style.overflow = before;
    };
  }, []);
  return (
    <div className="selfie-screen" role="dialog" aria-modal="true" aria-labelledby="selfie-screen-title" data-testid="selfie-screen">
      <div className="selfie-screen-top">
        {onBack ? (
          <button type="button" className="selfie-back" onClick={onBack} aria-label={backLabel}>
            <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="2.25" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M15 5l-7 7 7 7" />
            </svg>
          </button>
        ) : (
          <span className="selfie-back" aria-hidden="true" />
        )}
        <h1 id="selfie-screen-title" ref={titleRef} tabIndex={-1}>
          {title}
        </h1>
        <span className="selfie-back" aria-hidden="true" />
      </div>
      <div className="selfie-box">{children}</div>
      <p className="selfie-upright" aria-hidden="true">
        {upright}
      </p>
    </div>
  );
}
