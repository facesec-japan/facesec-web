import { useEffect, useRef, useState, type FormEvent, type InputHTMLAttributes, type ReactNode } from "react";
import { Field, type FieldControlProps } from "../../components/Field";
import { ErrorNotice, InfoNotice } from "../../components/Notice";
import { run, type ApiClient, type Schemas } from "../../lib/api";
import { isLocalDate } from "../../lib/dates";
import { focusFirstInvalid } from "../../lib/focusInvalid";
import { TERMINAL_LANGUAGES, terminalLanguageFor } from "../../lib/languages";
import { useI18n, type MessageKey } from "../../i18n";
import { DOC_LABEL } from "./DocumentStep";
import { TOKEN_INVALID_CODES } from "./session";

type Guest = Schemas["Guest"];
type DocType = Schemas["DocType"];
type DocAnalysis = Schemas["DocAnalysis"];
type Fields = Schemas["GuestRegistryFields"];

/** 「記載内容の確認」填到一半的内容：退回拍证件时留在内存里，「撮り直さずに、続きに戻る」时原样拿回来（T20 12/25 09:49） */
export interface FieldsDraft {
  form: FieldsForm;
  langTouched: boolean;
}

export interface FieldsForm {
  fullName: string;
  nationality: string;
  birthDate: string;
  sex: "" | "M" | "F" | "X";
  address: string;
  occupation: string;
  docNumber: string;
  docExpiryDate: string;
  previousStay: string;
  nextDestination: string;
  terminalLanguage: string;
}

type FieldName = keyof FieldsForm;

export function initialForm(guest: Guest, docType: DocType, analysis: DocAnalysis | null): FieldsForm {
  const f: Partial<Fields> = analysis?.fields ?? (guest.fields && "docType" in guest.fields ? guest.fields : {});
  const nationality = f.nationality ?? (docType === "DRIVERS_LICENSE" || docType === "MY_NUMBER_FRONT" ? "JPN" : "");
  return {
    fullName: f.fullName ?? "",
    nationality,
    birthDate: f.birthDate ?? "",
    sex: f.sex ?? "",
    address: f.address ?? "",
    occupation: f.occupation ?? "",
    docNumber: docType === "MY_NUMBER_FRONT" ? "" : f.docNumber ?? "",
    docExpiryDate: f.docExpiryDate ?? "",
    previousStay: f.previousStay ?? "",
    nextDestination: f.nextDestination ?? "",
    // 默认按证件国籍；国籍还不知道时用添加住客时的值
    terminalLanguage: f.terminalLanguage ?? (nationality ? terminalLanguageFor(nationality) : guest.terminalLanguage ?? "en"),
  };
}

export function validateFields(form: FieldsForm, docType: DocType, residesInJapan: boolean): FieldName[] {
  const bad: FieldName[] = [];
  if (!form.fullName.trim() || form.fullName.length > 100) bad.push("fullName");
  if (!/^[A-Z]{3}$/.test(form.nationality)) bad.push("nationality");
  if (!isLocalDate(form.birthDate)) bad.push("birthDate");
  if (residesInJapan && !form.address.trim()) bad.push("address");
  if (docType !== "MY_NUMBER_FRONT" && !form.docNumber.trim()) bad.push("docNumber");
  if (form.docExpiryDate && !isLocalDate(form.docExpiryDate)) bad.push("docExpiryDate");
  return bad;
}

export function toFields(form: FieldsForm, docType: DocType): Fields {
  const opt = (v: string) => (v.trim() ? v.trim() : null);
  return {
    fullName: form.fullName.trim(),
    nationality: form.nationality,
    birthDate: form.birthDate,
    ...(form.sex ? { sex: form.sex } : {}),
    address: opt(form.address),
    occupation: opt(form.occupation),
    docType,
    // 个人编号卡不收番号
    docNumber: docType === "MY_NUMBER_FRONT" ? null : form.docNumber.trim(),
    docExpiryDate: opt(form.docExpiryDate),
    terminalLanguage: form.terminalLanguage,
    previousStay: opt(form.previousStay),
    nextDestination: opt(form.nextDestination),
  };
}

/** 住客确认（或手填）名簿字段和终端语言。识别结果没把握的字段标出来 */
export function FieldsStep({
  client,
  guest,
  docType,
  analysis,
  docRead,
  draft,
  onDraft,
  onSaved,
  onRetake,
  onWrongChoice,
  onTokenInvalid,
  onOtherDevice,
}: {
  client: ApiClient;
  guest: Guest;
  docType: DocType;
  analysis: DocAnalysis | null;
  /**
   * 这次登记里证件读出来没有（从自拍退回来时 analysis 已经没了）：true 写「…から読み取った内容です」，
   * false 写「読み取れなかったため、手入力」，null＝不知道（重开页面接着做）就两句都不写（T20 第十次：读到了却说读不出，住客以为出错）
   */
  docRead?: boolean | null;
  /** 退回拍证件前填到一半的内容（有就照它，不再从识别结果重填） */
  draft?: FieldsDraft;
  /** 每改一处就告诉上层，退回拍证件时留着 */
  onDraft?: (d: FieldsDraft) => void;
  onSaved: (g: Guest) => void;
  onRetake: () => void;
  /** 「住所の答えや書類をまちがえたとき」→ G13 从头再来（T20 第 1 节） */
  onWrongChoice?: () => void;
  onTokenInvalid: () => void;
  /** 这位住客已经在别的端末上开始登记（平台回 404） */
  onOtherDevice: () => void;
}) {
  const { t, tError } = useI18n();
  const resident = guest.residesInJapan === true;
  const [form, setForm] = useState<FieldsForm>(() => draft?.form ?? initialForm(guest, docType, analysis));
  const [langTouched, setLangTouched] = useState(draft?.langTouched ?? false);
  useEffect(() => {
    onDraft?.({ form, langTouched });
  }, [form, langTouched, onDraft]);
  const [bad, setBad] = useState<FieldName[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // 识别没给国籍、页面按日本的证件先填了 JPN 时，也标出来请住客确认（外国居民也有驾照、个人编号卡）
  const uncertain = new Set<string>([...(analysis?.uncertainFields ?? []), ...(nationalityDefaulted(analysis, docType) ? ["nationality"] : [])]);

  const set = (k: FieldName, v: string) => {
    setBad((b) => b.filter((x) => x !== k));
    setForm((f) => {
      const next = { ...f, [k]: v } as FieldsForm;
      // 国籍改了、住客还没自己选过终端语言 → 跟着国籍变
      if (k === "nationality" && !langTouched) next.terminalLanguage = terminalLanguageFor(v);
      return next;
    });
  };

  // 有没填好的：红字画出来以后，光标放到第一个有问题的栏（ISSUE-20261225-0529）
  const formRef = useRef<HTMLFormElement>(null);
  const [focusTick, setFocusTick] = useState(0);
  useEffect(() => {
    if (focusTick) focusFirstInvalid(formRef.current);
  }, [focusTick]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const v = validateFields(form, docType, resident);
    setBad(v);
    if (v.length) {
      setFocusTick((n) => n + 1);
      return;
    }
    setBusy(true);
    setError(null);
    const r = await run<Guest>(
      client.PUT("/public/guest/guests/{guestId}", { params: { path: { guestId: guest.id } }, body: toFields(form, docType) }),
    );
    setBusy(false);
    if (r.ok) onSaved(r.data);
    else if (TOKEN_INVALID_CODES.has(r.code) || r.status === 401) onTokenInvalid();
    else if (r.code === "NOT_FOUND") onOtherDevice();
    else setError(r.code);
  }

  const field = (name: FieldName, label: MessageKey, render: (p: FieldControlProps) => ReactNode, hint?: MessageKey) => (
    <Field
      className={uncertain.has(name) ? "uncertain" : ""}
      label={t(label)}
      warn={uncertain.has(name) ? t("guest.fields.checkThis") : null}
      hint={hint ? t(hint) : null}
      error={bad.includes(name) ? t("guest.fields.invalid") : null}
    >
      {render}
    </Field>
  );
  const text =
    (name: FieldName, extra: InputHTMLAttributes<HTMLInputElement> = {}) =>
    (p: FieldControlProps) => <input {...p} name={name} value={form[name]} onChange={(e) => set(name, e.target.value)} {...extra} />;

  return (
    <form ref={formRef} onSubmit={submit} noValidate>
      <h1 className="screen-title">{t("guest.fields.title")}</h1>
      {analysis || docRead === true ? (
        <p className="muted">{t("guest.fields.fromDoc", { doc: t(DOC_LABEL[docType]) })}</p>
      ) : docRead === null && guest.fields && "docType" in guest.fields ? null : (
        <InfoNotice>{t("guest.fields.manual")}</InfoNotice>
      )}

      {field("fullName", "guest.fields.fullName", text("fullName", { autoComplete: "off", maxLength: 100 }), "guest.fields.fullName.hint")}
      {field(
        "nationality",
        "guest.fields.nationality",
        text("nationality", {
          autoComplete: "off",
          maxLength: 3,
          autoCapitalize: "characters",
          onChange: (e) => set("nationality", e.target.value.toUpperCase().replace(/[^A-Z]/g, "")),
        }),
        "guest.fields.nationality.hint",
      )}
      {field("birthDate", "guest.fields.birthDate", text("birthDate", { type: "date" }))}
      {field(
        "sex",
        "guest.fields.sex",
        (p) => (
          <select {...p} name="sex" value={form.sex} onChange={(e) => set("sex", e.target.value)}>
            <option value="">{t("guest.fields.sex.none")}</option>
            <option value="F">{t("guest.fields.sex.F")}</option>
            <option value="M">{t("guest.fields.sex.M")}</option>
            <option value="X">{t("guest.fields.sex.X")}</option>
          </select>
        ),
      )}
      {resident || form.address
        ? field(
            "address",
            "guest.fields.address",
            (p) => <textarea {...p} name="address" rows={2} maxLength={200} value={form.address} onChange={(e) => set("address", e.target.value)} />,
          )
        : null}
      {docType !== "MY_NUMBER_FRONT"
        ? field("docNumber", "guest.fields.docNumber", text("docNumber", { autoComplete: "off", maxLength: 40 }))
        : null}
      {field("docExpiryDate", "guest.fields.docExpiryDate", text("docExpiryDate", { type: "date" }))}
      {field("occupation", "guest.fields.occupation", text("occupation", { maxLength: 100 }))}
      {field("previousStay", "guest.fields.previousStay", text("previousStay", { maxLength: 100 }))}
      {field("nextDestination", "guest.fields.nextDestination", text("nextDestination", { maxLength: 100 }))}
      {field(
        "terminalLanguage",
        "guest.fields.terminalLanguage",
        (p) => (
          <select
            {...p}
            name="terminalLanguage"
            value={form.terminalLanguage}
            onChange={(e) => {
              setLangTouched(true);
              set("terminalLanguage", e.target.value);
            }}
          >
            {languageOptions(form.terminalLanguage).map((l) => (
              <option key={l.code} value={l.code}>
                {l.label}
              </option>
            ))}
          </select>
        ),
        "guest.fields.terminalLanguage.hint",
      )}

      {error ? <ErrorNotice>{tError(error)}</ErrorNotice> : null}
      <div className="row">
        <button className="secondary" type="button" onClick={onRetake}>
          {t("guest.doc.retake")}
        </button>
        <button className="primary" type="submit" disabled={busy}>
          {busy ? t("common.sending") : t("guest.fields.submit")}
        </button>
      </div>
      {onWrongChoice ? (
        <p className="later">
          <button className="link small" type="button" onClick={onWrongChoice}>
            {t("guest.fields.wrongChoice")}
          </button>
        </p>
      ) : null}
    </form>
  );
}

function languageOptions(current: string) {
  return TERMINAL_LANGUAGES.some((l) => l.code === current) ? TERMINAL_LANGUAGES : [{ code: current, label: current }, ...TERMINAL_LANGUAGES];
}

/** 国籍是页面按证件种类默认填的（识别没给） */
export function nationalityDefaulted(analysis: DocAnalysis | null, docType: DocType): boolean {
  return (docType === "DRIVERS_LICENSE" || docType === "MY_NUMBER_FRONT") && !analysis?.fields?.nationality;
}
