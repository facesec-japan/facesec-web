import { useEffect, useRef, useState } from "react";
import { ErrorNotice, InfoNotice, Loading } from "../../components/Notice";
import { run, type ApiClient, type Schemas } from "../../lib/api";
import { toUploadJpeg } from "../../lib/image";
import { useI18n, type MessageKey } from "../../i18n";
import { TOKEN_INVALID_CODES } from "./session";
import { addUnreadable, resetUnreadable, UNREADABLE_LIMIT } from "./unreadable";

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
};


type Phase = { kind: "pick" } | { kind: "preview"; file: File; url: string } | { kind: "working"; label: MessageKey };

/** 拍证件 → 直传 → 识别。照片只在内存里，处理完就丢掉 */
export function DocumentStep({
  client,
  guest,
  onAnalyzed,
  onUnreadableLimit,
  onTokenInvalid,
  onOtherDevice,
  reason,
}: {
  client: ApiClient;
  guest: Guest;
  /** 连续读不出到了上限：改成请联系运营方 */
  onUnreadableLimit: () => void;
  /** 从自拍那一步退回来的原因（错误码） */
  reason?: string;
  onAnalyzed: (docType: DocType, analysis: DocAnalysis | null) => void;
  onTokenInvalid: () => void;
  /** 这位住客已经在别的端末上开始登记（平台回 404） */
  onOtherDevice: () => void;
}) {
  const { t, tError } = useI18n();
  const resident = guest.residesInJapan === true;
  const [docType, setDocType] = useState<DocType | null>(resident ? null : "PASSPORT");
  const [phase, setPhase] = useState<Phase>({ kind: "pick" });
  // 识别成功但有轻微问题（反光、模糊、分辨率低）：平台已接受证件，住客可以重拍，也可以就用这张（T4 #78）
  const [soft, setSoft] = useState<DocAnalysis | null>(null);
  const issues: Issue[] = soft?.issues ?? [];
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // 预览用的地址用完就释放
  useEffect(() => {
    return () => {
      if (phase.kind === "preview") URL.revokeObjectURL(phase.url);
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
    if (TOKEN_INVALID_CODES.has(code) || status === 401) {
      onTokenInvalid();
      return;
    }
    if (code === "NOT_FOUND") {
      onOtherDevice();
      return;
    }
    setError(code);
    retake();
  }

  async function send(file: File, type: DocType) {
    setPhase({ kind: "working", label: "guest.doc.uploading" });
    let jpeg: Blob;
    try {
      jpeg = await toUploadJpeg(file);
    } catch {
      failed("IMAGE_UNSUPPORTED", 0);
      return;
    }
    const created = await run<{ documentId: string; upload: Schemas["UploadTarget"] }>(
      client.POST("/public/guest/guests/{guestId}/documents", {
        params: { path: { guestId: guest.id } },
        body: { docType: type, contentType: "image/jpeg" },
      }),
    );
    if (!created.ok) return failed(created.code, created.status);
    const { documentId, upload } = created.data;
    try {
      const put = await fetch(upload.url, { method: upload.method, headers: upload.headers, body: jpeg });
      if (!put.ok) return failed("UPLOAD_FAILED", 0);
    } catch {
      return failed("NETWORK_ERROR", 0);
    }
    setPhase({ kind: "working", label: "guest.doc.analyzing" });
    const analyzed = await run<DocAnalysis>(
      client.POST("/public/guest/documents/{documentId}/analyze", { params: { path: { documentId } } }),
    );
    if (!analyzed.ok) {
      if (analyzed.code === "DOCUMENT_UNREADABLE") {
        // 两路都读不出：再拍一次；连续到上限就请住客联系运营方（服务端这时不接受证件，手填也走不完）
        if (addUnreadable(guest.id) >= UNREADABLE_LIMIT) {
          onUnreadableLimit();
          return;
        }
        setError("DOCUMENT_UNREADABLE_RETAKE");
        retake();
        return;
      }
      return failed(analyzed.code, analyzed.status);
    }
    resetUnreadable(guest.id);
    if (analyzed.data.issues.length > 0) {
      setSoft(analyzed.data);
      retake();
      return;
    }
    onAnalyzed(type, analyzed.data);
  }

  if (resident && !docType) {
    return (
      <div>
        <h2>{t("guest.doc.chooseTitle")}</h2>
        <div className="choice-list">
          {JAPAN_DOCS.map((d) => (
            <button key={d} className="choice" type="button" onClick={() => setDocType(d)}>
              <strong>{t(DOC_LABEL[d])}</strong>
              <span>{t(d === "MY_NUMBER_FRONT" ? "guest.doc.MY_NUMBER_FRONT.hint" : "guest.doc.japanese.hint")}</span>
            </button>
          ))}
        </div>
      </div>
    );
  }
  const type = docType ?? "PASSPORT";

  return (
    <div>
      <h2>{t("guest.doc.title", { doc: t(DOC_LABEL[type]) })}</h2>
      <ul className="tips">
        <li>{t(type === "PASSPORT" ? "guest.doc.tip.passport" : "guest.doc.tip.card")}</li>
        <li>{t("guest.doc.tip.light")}</li>
        <li>{t("guest.doc.tip.corners")}</li>
      </ul>
      {type === "MY_NUMBER_FRONT" ? <InfoNotice>{t("guest.doc.myNumberWarning")}</InfoNotice> : null}
      <p className="muted small">{t(type === "PASSPORT" ? "guest.privacy.passport" : "guest.privacy.japaneseId")}</p>

      {soft && phase.kind === "pick" ? (
        <InfoNotice>
          <p>{t("guest.doc.softIssues")}</p>
          <ul>
            {issues.map((i) => (
              <li key={i}>{t(ISSUE_KEY[i])}</li>
            ))}
          </ul>
          <button className="link" type="button" onClick={() => onAnalyzed(type, soft)}>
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

      {phase.kind === "pick" ? (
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
