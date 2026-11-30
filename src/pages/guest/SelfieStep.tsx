import { useState } from "react";
import { ErrorNotice, InfoNotice, Loading } from "../../components/Notice";
import { run, type ApiClient, type Schemas } from "../../lib/api";
import { useI18n } from "../../i18n";
import { MockLiveness } from "./MockLiveness";
import { TOKEN_INVALID_CODES } from "./session";

type Guest = Schemas["Guest"];
type LivenessSession = Schemas["LivenessSession"];
type MatchResult = Schemas["GuestFaceMatchResult"];

const MOCK = import.meta.env.VITE_MOCK_LIVENESS === "1";

type Phase =
  | { kind: "intro" }
  | { kind: "starting" }
  | { kind: "capture"; session: LivenessSession }
  | { kind: "checking" }
  | { kind: "retry"; attemptsLeft: number | undefined }
  | { kind: "failed" };

/** 活体自拍 → 和证件照比对（90 以上通过；不到 90 重拍；两次不过提示联系运营方）。自拍不保存 */
export function SelfieStep({
  client,
  guest,
  onFinished,
  onTokenInvalid,
}: {
  client: ApiClient;
  guest: Guest;
  onFinished: () => void;
  onTokenInvalid: () => void;
}) {
  const { t, tError } = useI18n();
  const [phase, setPhase] = useState<Phase>(guest.faceMatch === "FAILED" ? { kind: "failed" } : { kind: "intro" });
  const [error, setError] = useState<string | null>(null);

  const fail = (code: string, status: number, back: Phase) => {
    if (TOKEN_INVALID_CODES.has(code) || status === 401) return onTokenInvalid();
    setError(code);
    setPhase(back);
  };

  async function start() {
    setError(null);
    setPhase({ kind: "starting" });
    const r = await run<LivenessSession>(client.POST("/public/guest/guests/{guestId}/liveness", { params: { path: { guestId: guest.id } } }));
    if (!r.ok) return fail(r.code, r.status, { kind: "intro" });
    if (!MOCK && !r.data.credentialsProvider) return fail("LIVENESS_UNAVAILABLE", 0, { kind: "intro" });
    setPhase({ kind: "capture", session: r.data });
  }

  async function complete(sessionId: string) {
    setPhase({ kind: "checking" });
    const r = await run<MatchResult>(
      client.POST("/public/guest/guests/{guestId}/liveness/{sessionId}/complete", { params: { path: { guestId: guest.id, sessionId } } }),
    );
    if (!r.ok) return fail(r.code, r.status, { kind: "intro" });
    if (r.data.result === "PASS") onFinished();
    else if (r.data.result === "RETRY") setPhase({ kind: "retry", attemptsLeft: r.data.attemptsLeft });
    else setPhase({ kind: "failed" });
  }

  if (phase.kind === "failed") {
    return (
      <div>
        <h2>{t("guest.selfie.title")}</h2>
        <ErrorNotice>{t("guest.selfie.failed")}</ErrorNotice>
        <p>{t("guest.contactOperator")}</p>
        <button className="secondary" type="button" onClick={onFinished}>
          {t("guest.wizard.back")}
        </button>
      </div>
    );
  }

  return (
    <div>
      <h2>{t("guest.selfie.title")}</h2>
      <ul className="tips">
        <li>{t("guest.selfie.tip.light")}</li>
        <li>{t("guest.selfie.tip.face")}</li>
        <li>{t("guest.selfie.tip.flash")}</li>
      </ul>
      <p className="muted small">{t("guest.privacy.selfie")}</p>
      {phase.kind === "retry" ? (
        <InfoNotice>
          {t("guest.selfie.retry")}
          {phase.attemptsLeft !== undefined ? ` ${t("guest.selfie.attemptsLeft", { n: phase.attemptsLeft })}` : ""}
        </InfoNotice>
      ) : null}
      {error ? <ErrorNotice>{tError(error)}</ErrorNotice> : null}
      {phase.kind === "starting" || phase.kind === "checking" ? (
        <Loading label={t(phase.kind === "starting" ? "common.loading" : "guest.selfie.checking")} />
      ) : null}
      {phase.kind === "capture" ? (
        MOCK ? (
          <MockLiveness onComplete={() => void complete(phase.session.sessionId)} onCancel={() => setPhase({ kind: "intro" })} />
        ) : (
          // 真正的活体组件（Amplify FaceLivenessDetector）下一步接入；接入前不会走到这里（见 start()）
          <ErrorNotice>{tError("LIVENESS_UNAVAILABLE")}</ErrorNotice>
        )
      ) : null}
      {phase.kind === "intro" || phase.kind === "retry" ? (
        <button className="primary" type="button" onClick={() => void start()}>
          {t(phase.kind === "retry" ? "guest.selfie.again" : "guest.selfie.start")}
        </button>
      ) : null}
    </div>
  );
}
