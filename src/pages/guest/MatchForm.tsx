import { useState, type FormEvent } from "react";
import { Field } from "../../components/Field";
import { ErrorNotice, InfoNotice } from "../../components/Notice";
import { run, type ApiClient, type Schemas } from "../../lib/api";
import { todayIn } from "../../lib/dates";
import { useI18n } from "../../i18n";
import { buildMatchBody, interpretMatch, validateMatch, type FormProblem, type MatchForm as Form, type MatchOutcome } from "./matchLogic";

type GuestToken = Schemas["GuestToken"];

interface Props {
  client: ApiClient;
  property: string;
  portal: Schemas["PropertyPortal"];
  room: string | undefined;
  linkToken: string | undefined;
  onMatched: (t: GuestToken) => void;
}

/** 选入住日期 + 手机号后 4 位（或代表者姓名）对上预约；同房间同一天对上多个时再要确认码 */
export function MatchForm({ client, property, portal, room, linkToken, onMatched }: Props) {
  const { t, tError } = useI18n();
  const [form, setForm] = useState<Form>(() => ({
    // 运营方发来的链接（带 t=）多半是提前几天打开的：不预填今天，免得没改日期就「找不到预约」（ISSUE-20261223-0630 第 1 项）
    checkInDate: linkToken ? "" : todayIn(portal.property.timeZone),
    method: "phone",
    phoneLast4: "",
    leadGuestName: "",
    confirmationCode: "",
  }));
  const [needsCode, setNeedsCode] = useState(false);
  const [problems, setProblems] = useState<FormProblem[]>([]);
  const [outcome, setOutcome] = useState<MatchOutcome | null>(null);
  const [busy, setBusy] = useState(false);

  const set = <K extends keyof Form>(k: K, v: Form[K]) => {
    setForm((f) => ({ ...f, [k]: v }));
    setProblems((ps) => (k === "method" ? [] : ps.filter((p) => p !== k)));
  };

  async function submit(e: FormEvent) {
    e.preventDefault();
    const pr = validateMatch(form, needsCode);
    setProblems(pr);
    if (pr.length) return;
    setBusy(true);
    setOutcome(null);
    const res = await run<GuestToken>(
      client.POST("/public/p/{property}/match", {
        params: { path: { property } },
        body: buildMatchBody(form, { room, linkToken }, needsCode),
      }),
    );
    setBusy(false);
    const o = interpretMatch(res);
    if (o.kind === "matched") {
      onMatched(o.token);
      return;
    }
    if (o.kind === "needsCode") setNeedsCode(true);
    setOutcome(o);
  }

  if (outcome?.kind === "linkLocked") {
    return (
      <section className="card">
        <ErrorNotice>{tError("GUEST_LINK_LOCKED")}</ErrorNotice>
        <p>{t("guest.contactOperator")}</p>
      </section>
    );
  }

  const bad = (p: FormProblem) => problems.includes(p);

  return (
    <section className="card">
      {/* 带 room= 或 t= 时这是最上面的一屏（T20 G1），用 h1；不带时物件名是 h1 */}
      {room || linkToken ? <h1 className="screen-title">{t("guest.match.title")}</h1> : <h2>{t("guest.match.title")}</h2>}
      <form onSubmit={submit} noValidate>
        <Field
          label={t("guest.match.checkInDate")}
          hint={t("guest.match.checkInDate.hint")}
          error={bad("checkInDate") ? t("guest.match.checkInDate.invalid") : null}
        >
          {(p) => <input {...p} type="date" name="checkInDate" value={form.checkInDate} onChange={(e) => set("checkInDate", e.target.value)} required />}
        </Field>

        <fieldset className="segmented">
          <legend>{t("guest.match.method")}</legend>
          <label>
            <input type="radio" name="method" checked={form.method === "phone"} onChange={() => set("method", "phone")} />
            <span>{t("guest.match.method.phone")}</span>
          </label>
          <label>
            <input type="radio" name="method" checked={form.method === "name"} onChange={() => set("method", "name")} />
            <span>{t("guest.match.method.name")}</span>
          </label>
        </fieldset>

        {form.method === "phone" ? (
          <Field
            label={t("guest.match.phoneLast4")}
            hint={t("guest.match.phoneLast4.hint")}
            error={bad("phoneLast4") ? t("guest.match.phoneLast4.invalid") : null}
          >
            {(p) => (
              <input
                {...p}
                name="phoneLast4"
                inputMode="numeric"
                autoComplete="off"
                maxLength={4}
                value={form.phoneLast4}
                onChange={(e) => set("phoneLast4", e.target.value)}
              />
            )}
          </Field>
        ) : (
          <Field
            label={t("guest.match.leadGuestName")}
            hint={t("guest.match.leadGuestName.hint")}
            error={bad("leadGuestName") ? t("guest.match.required") : null}
          >
            {(p) => (
              <input {...p} name="leadGuestName" autoComplete="name" maxLength={60} value={form.leadGuestName} onChange={(e) => set("leadGuestName", e.target.value)} />
            )}
          </Field>
        )}

        {needsCode ? (
          <>
            <InfoNotice>{tError("GUEST_MATCH_NEEDS_CODE")}</InfoNotice>
            <Field
              label={t("guest.match.confirmationCode")}
              hint={t("guest.match.confirmationCode.hint")}
              error={bad("confirmationCode") ? t("guest.match.required") : null}
            >
              {(p) => (
                <input
                  {...p}
                  name="confirmationCode"
                  autoComplete="off"
                  autoCapitalize="characters"
                  maxLength={64}
                  value={form.confirmationCode}
                  onChange={(e) => set("confirmationCode", e.target.value)}
                />
              )}
            </Field>
          </>
        ) : null}

        {outcome && outcome.kind !== "needsCode" ? (
          <ErrorNotice>
            {outcome.kind === "notFound" ? (
              <>
                {tError("GUEST_MATCH_NOT_FOUND")} {t("guest.match.notFound.hint")}
              </>
            ) : outcome.kind === "rateLimited" ? (
              outcome.retryAfterMinutes ? (
                t("guest.match.rateLimited", { minutes: outcome.retryAfterMinutes })
              ) : (
                tError("GUEST_MATCH_LOCKED")
              )
            ) : outcome.kind === "ended" ? (
              <>
                {t("guest.match.ended")} {t("guest.contactOperator")}
              </>
            ) : outcome.kind === "error" ? (
              tError(outcome.code, outcome.params)
            ) : null}
          </ErrorNotice>
        ) : null}

        <button className="primary" type="submit" disabled={busy}>
          {busy ? t("common.sending") : t("guest.match.submit")}
        </button>
      </form>
    </section>
  );
}
