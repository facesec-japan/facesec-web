import { lawKey, usePortal } from "./portalContext";
import { ProblemPanel } from "./ProblemPanel";
import { useEffect, useRef, useState } from "react";
import { ErrorNotice, InfoNotice, Loading } from "../../components/Notice";
import { run, type ApiClient, type Schemas } from "../../lib/api";
import { toUploadJpeg } from "../../lib/image";
import { useI18n, type MessageKey } from "../../i18n";
import { TOKEN_INVALID_CODES } from "./session";
import { addUnreadable, resetUnreadable, UNREADABLE_LIMIT } from "./unreadable";
import { HoldGuide } from "./capture/HoldGuide";
import { LiveCapture, type CaptureResult } from "./capture/LiveCapture";

type Guest = Schemas["Guest"];
type DocType = Schemas["DocType"];
type DocAnalysis = Schemas["DocAnalysis"];
type Issue = DocAnalysis["issues"][number];

const JAPAN_DOCS: DocType[] = ["DRIVERS_LICENSE", "MY_NUMBER_FRONT", "RESIDENCE_CARD"];

export const DOC_LABEL: Record<DocType, MessageKey> = {
  PASSPORT: "guest.doc.PASSPORT",
  DRIVERS_LICENSE: "guest.doc.DRIVERS_LICENSE",
  MY_NUMBER_FRONT: "guest.doc.MY_NUMBER_FRONT",
  RESIDENCE_CARD: "guest.doc.RESIDENCE_CARD",
};

const ISSUE_KEY: Record<Issue, MessageKey> = {
  GLARE: "guest.doc.issue.GLARE",
  BLUR: "guest.doc.issue.BLUR",
  CUT_OFF: "guest.doc.issue.CUT_OFF",
  SCREEN_PHOTO: "guest.doc.issue.SCREEN_PHOTO",
  NO_FACE: "guest.doc.issue.NO_FACE",
  WRONG_SIDE: "guest.doc.issue.WRONG_SIDE",
  WRONG_TYPE: "guest.doc.issue.WRONG_TYPE",
  LOW_RESOLUTION: "guest.doc.issue.LOW_RESOLUTION",
  // 1.35.0（CR-20261222-1631）：手指挡住人像、号码、机读区；只作提示，可以就用这张
  OCCLUDED: "guest.doc.issue.OCCLUDED",
};


type Phase =
  | { kind: "pick" }
  | { kind: "preview"; file: File; url: string }
  | { kind: "working"; label: MessageKey }
  // E7：断网送不出去，照片留着能再送（T20 1b）
  | { kind: "offline"; file: File; url: string };

/** 识别一次的结果：过了、过了但有轻微问题、要重拍（带原因）、已交给上层处理（令牌失效、别的端末、到上限） */
type Outcome =
  | { kind: "ok"; guest: Guest; analysis: DocAnalysis }
  | { kind: "soft"; guest: Guest; analysis: DocAnalysis }
  | { kind: "retry"; code: string }
  | { kind: "handled" };

/** 实时取景时读不出的次数上限：自动拍的次数多，比手动拍多给一次（ISSUE-1520：两到三次不过再联系运营方） */
const LIVE_UNREADABLE_LIMIT = UNREADABLE_LIMIT + 1;

/** 浏览器能开相机就先用实时取景；不能（老浏览器、没给权限）就回到拍照/选图 */
const canLive = () => typeof navigator !== "undefined" && !!navigator.mediaDevices?.getUserMedia;

/** 拍证件 → 直传 → 识别。照片只在内存里，处理完就丢掉 */
export function DocumentStep({
  client,
  guest,
  residesInJapan,
  ensureGuest,
  onAnalyzed,
  onUnreadableLimit,
  onTokenInvalid,
  onOtherDevice,
  reason,
}: {
  client: ApiClient;
  /** null：住客还没建（第一张证件传之前才建，见 GuestWizard） */
  guest: Guest | null;
  residesInJapan: boolean;
  /** 建住客（出错时上层已经显示了，回 null） */
  /** 第一次送证件时才建住客；null＝上层已经处理了，{code}＝照常显示（断网时出「もう一度送る」，ISSUE-20261225-0437） */
  ensureGuest: () => Promise<Guest | { code: string; status: number } | null>;
  /** 连续读不出到了上限：改成请联系运营方 */
  onUnreadableLimit: () => void;
  /** 从自拍那一步退回来的原因（错误码） */
  reason?: string;
  onAnalyzed: (guest: Guest, docType: DocType, analysis: DocAnalysis | null) => void;
  onTokenInvalid: () => void;
  /** 这位住客已经在别的端末上开始登记（平台回 404） */
  onOtherDevice: () => void;
}) {
  const { t, tError } = useI18n();
  const portal = usePortal();
  const resident = residesInJapan;
  const [docType, setDocType] = useState<DocType | null>(resident ? null : "PASSPORT");
  const [phase, setPhase] = useState<Phase>({ kind: "pick" });
  // 识别成功但有轻微问题（反光、模糊、分辨率低）：平台已接受证件，住客可以重拍，也可以就用这张（T4 #78）
  const [soft, setSoft] = useState<DocAnalysis | null>(null);
  const issues: Issue[] = soft?.issues ?? [];
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [live, setLive] = useState(canLive);

  // 预览用的地址用完就释放
  useEffect(() => {
    return () => {
      if (phase.kind === "preview" || phase.kind === "offline") URL.revokeObjectURL(phase.url);
    };
  }, [phase]);

  function pickFile(f: File | undefined) {
    if (!f) return;
    setSoft(null);
    setError(null);
    setPhase({ kind: "preview", file: f, url: URL.createObjectURL(f) });
  }

  function retake() {
    setPhase({ kind: "pick" });
    if (inputRef.current) inputRef.current.value = "";
  }

  function failed(code: string, status: number) {
    if (stop(code, status).kind === "handled") return;
    setError(code);
    retake();
  }

  /** 缩图、直传、识别。不动页面状态，结果交给调用方（拍照/选图、实时取景各自处理） */
  async function submit(file: Blob, type: DocType, limit: number): Promise<Outcome> {
    let jpeg: Blob;
    try {
      jpeg = await toUploadJpeg(file);
    } catch {
      return { kind: "retry", code: "IMAGE_UNSUPPORTED" };
    }
    const made = guest ?? (await ensureGuest());
    if (!made) return { kind: "handled" };
    if ("code" in made) return stop(made.code, made.status);
    const g = made;
    const created = await run<{ documentId: string; upload: Schemas["UploadTarget"] }>(
      client.POST("/public/guest/guests/{guestId}/documents", {
        params: { path: { guestId: g.id } },
        body: { docType: type, contentType: "image/jpeg" },
      }),
    );
    if (!created.ok) return stop(created.code, created.status);
    const { documentId, upload } = created.data;
    try {
      const put = await fetch(upload.url, { method: upload.method, headers: upload.headers, body: jpeg });
      if (!put.ok) return { kind: "retry", code: "UPLOAD_FAILED" };
    } catch {
      return { kind: "retry", code: "NETWORK_ERROR" };
    }
    const analyzed = await run<DocAnalysis>(
      client.POST("/public/guest/documents/{documentId}/analyze", { params: { path: { documentId } } }),
    );
    if (!analyzed.ok) {
      if (analyzed.code === "DOCUMENT_UNREADABLE") {
        // 两路都读不出：再拍一次；连续到上限就请住客联系运营方（服务端这时不接受证件，手填也走不完）
        if (addUnreadable(g.id) >= limit) {
          onUnreadableLimit();
          return { kind: "handled" };
        }
        return { kind: "retry", code: "DOCUMENT_UNREADABLE_RETAKE" };
      }
      return stop(analyzed.code, analyzed.status);
    }
    resetUnreadable(g.id);
    return analyzed.data.issues.length > 0 ? { kind: "soft", guest: g, analysis: analyzed.data } : { kind: "ok", guest: g, analysis: analyzed.data };
  }

  /** 令牌失效、别的端末：交给上层；其他错误要重拍 */
  function stop(code: string, status: number): Outcome {
    if (TOKEN_INVALID_CODES.has(code) || status === 401) {
      onTokenInvalid();
      return { kind: "handled" };
    }
    if (code === "NOT_FOUND") {
      onOtherDevice();
      return { kind: "handled" };
    }
    return { kind: "retry", code };
  }

  /** 拍照/选图：送出时整页显示进度 */
  async function send(file: File, type: DocType) {
    setPhase({ kind: "working", label: "guest.doc.analyzing" });
    const o = await submit(file, type, UNREADABLE_LIMIT);
    if (o.kind === "handled") return;
    if (o.kind === "retry" && (o.code === "NETWORK_ERROR" || o.code === "UPLOAD_FAILED")) {
      setPhase({ kind: "offline", file, url: URL.createObjectURL(file) });
      return;
    }
    if (o.kind === "retry") return failed(o.code, 0);
    if (o.kind === "soft") {
      setSoft(o.analysis);
      retake();
      return;
    }
    onAnalyzed(o.guest, type, o.analysis);
  }

  /** 实时取景：相机不关，结果变成画面上的一句提示 */
  async function sendLive(jpeg: Blob, type: DocType): Promise<CaptureResult> {
    setError(null);
    const o = await submit(jpeg, type, LIVE_UNREADABLE_LIMIT);
    if (o.kind === "handled") return { ok: true };
    if (o.kind === "ok") {
      onAnalyzed(o.guest, type, o.analysis);
      return { ok: true };
    }
    if (o.kind === "soft") {
      // 平台已接受，只是有轻微问题：留在相机，可以按快门再拍，也可以就用这张（不再自动拍，免得顶掉已接受的这张）
      setSoft(o.analysis);
      return { ok: false, hint: ISSUE_KEY[o.analysis.issues[0]!] };
    }
    if (o.code === "DOCUMENT_UNREADABLE_RETAKE") {
      // 读不出：可以接着自动拍（连续读不出到上限就请联系运营方）
      return { ok: false, hint: type === "PASSPORT" ? "guest.capture.retry.mrz" : "guest.capture.retry.card", auto: true };
    }
    setError(o.code);
    return { ok: false, hint: "guest.capture.hint.retry" };
  }

  if (resident && !docType) {
    return (
      <div>
        <h1 className="screen-title">{t("guest.doc.chooseTitle")}</h1>
        <div className="choice-list">
          {JAPAN_DOCS.map((d) => (
            <button key={d} className="choice" type="button" onClick={() => setDocType(d)}>
              <strong>{t(DOC_LABEL[d])}</strong>
              <span>{t(d === "MY_NUMBER_FRONT" ? "guest.doc.MY_NUMBER_FRONT.hint" : "guest.doc.japanese.hint")}</span>
            </button>
          ))}
        </div>
        {/* 选了就开相机、对准了自动拍（T20 1521 A1）；不能开实时相机的手机不写这句 */}
        {live ? <p className="small muted">{t("guest.doc.chooseNote")}</p> : null}
      </div>
    );
  }
  const type = docType ?? "PASSPORT";
  const tips = (
    <>
      <ul className="tips">
        <li>{t(type === "PASSPORT" ? "guest.doc.tip.passport" : "guest.doc.tip.card")}</li>
        <li>{t("guest.doc.tip.light")}</li>
        <li>{t("guest.doc.tip.corners")}</li>
      </ul>
      <p className="muted small">{(type === "PASSPORT" ? t("guest.privacy.passport", { law: t(lawKey(portal)) }) : t("guest.privacy.japaneseId"))}</p>
    </>
  );

  if (phase.kind === "offline") {
    const { file, url } = phase;
    return (
      <ProblemPanel
        testId="problem-offline"
        icon="offline"
        title={t("guest.problem.offline.title")}
        body={t("guest.problem.offline.body")}
        next={t("guest.problem.offline.next")}
        actions={
          <>
            <button className="primary" type="button" onClick={() => void send(file, type)}>
              {t("guest.problem.offline.resend")}
            </button>
            <button className="secondary" type="button" onClick={retake}>
              {t("guest.doc.retake")}
            </button>
          </>
        }
      >
        <img className="problem-photo" src={url} alt={t("guest.doc.previewAlt")} />
      </ProblemPanel>
    );
  }

  return (
    <div>
      <h1 className="screen-title">{t("guest.doc.title", { doc: t(DOC_LABEL[type]) })}</h1>
      {type === "MY_NUMBER_FRONT" ? <InfoNotice>{t("guest.doc.myNumberWarning")}</InfoNotice> : null}
      {/* 实时取景时画面上有提示，说明放到相机下面，让相机在手机首屏里 */}
      {!(live && phase.kind === "pick") ? tips : null}

      {soft && phase.kind === "pick" ? (
        <InfoNotice>
          <p>{t("guest.doc.softIssues")}</p>
          <ul>
            {issues.map((i) => (
              <li key={i}>{t(ISSUE_KEY[i])}</li>
            ))}
          </ul>
          <button className="link" type="button" onClick={() => guest && onAnalyzed(guest, type, soft)}>
            {t("guest.doc.useAnyway")}
          </button>
        </InfoNotice>
      ) : null}
      {error ? <ErrorNotice>{tError(error)}</ErrorNotice> : null}
      {reason && !error && !soft && phase.kind === "pick" ? (
        <ErrorNotice>{reason === "DOCUMENT_UNREADABLE" ? t("guest.doc.retakeForFace") : t("guest.doc.retakeAgain")}</ErrorNotice>
      ) : null}

      {phase.kind === "working" ? <Loading label={t(phase.label)} /> : null}

      {phase.kind === "preview" ? (
        <div className="preview">
          <img src={phase.url} alt={t("guest.doc.previewAlt")} />
          <div className="row">
            <button className="secondary" type="button" onClick={retake}>
              {t("guest.doc.retake")}
            </button>
            <button className="primary" type="button" onClick={() => void send(phase.file, type)}>
              {t("guest.doc.use")}
            </button>
          </div>
        </div>
      ) : null}

      {phase.kind === "pick" && live ? (
        <>
          <LiveCapture
            key={type}
            docType={type}
            onCapture={(jpeg) => sendLive(jpeg, type)}
            onUnavailable={() => setLive(false)}
            onUseFile={() => setLive(false)}
          />
          <HoldGuide docType={type} />
          {tips}
          {resident ? (
            <button className="link" type="button" onClick={() => setDocType(null)}>
              {t("guest.doc.changeType")}
            </button>
          ) : null}
        </>
      ) : null}

      {phase.kind === "pick" && !live ? (
        <>
          <label className="primary button-like capture">
            {t("guest.doc.capture")}
            <input
              ref={inputRef}
              className="visually-hidden"
              type="file"
              accept="image/jpeg,image/png,image/*"
              capture="environment"
              onChange={(e) => pickFile(e.target.files?.[0])}
              data-testid="doc-input"
            />
          </label>
          {resident ? (
            <button className="link" type="button" onClick={() => setDocType(null)}>
              {t("guest.doc.changeType")}
            </button>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
