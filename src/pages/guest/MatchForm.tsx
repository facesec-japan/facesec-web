import { useEffect, useRef, useState, type FormEvent } from "react";
import { Field } from "../../components/Field";
import { ErrorNotice, InfoNotice } from "../../components/Notice";
import { run, type ApiClient, type Schemas } from "../../lib/api";
import { todayIn } from "../../lib/dates";
import { focusFirstInvalid } from "../../lib/focusInvalid";
import { useI18n } from "../../i18n";
import { ProblemPanel } from "./ProblemPanel";
import { buildMatchBody, interpretMatch, validateMatch, type FormProblem, type MatchForm as Form, type MatchOutcome } from "./matchLogic";

type GuestToken = Schemas["GuestToken"];

interface Props {
  client: ApiClient;
  property: string;
  portal: Schemas["PropertyPortal"];
  room: string | undefined;
  linkToken: string | undefined;
  onMatched: (t: GuestToken) => void;
  /** 出了整页的错（预约已结束、链接锁了）：外面就不接物件介绍 */
  onProblem?: (problem: boolean) => void;
}

/** 选入住日期 + 手机号后 4 位（或代表者姓名）对上预约；同房间同一天对上多个时再要确认码 */
export function MatchForm({ client, property, portal, room, linkToken, onMatched, onProblem }: Props) {
  const { t, tError } = useI18n();
  const [form, setForm] = useState<Form>(() => ({
    // 运营方发来的链接（带 t=）不问入住日（契约 1.41.0，CR-20261224-0044）；以前是不预填今天（ISSUE-20261223-0630 第 1 项）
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
  useEffect(() => {
    onProblem?.(outcome?.kind === "ended" || outcome?.kind === "linkLocked" || outcome?.kind === "notOpen");
  }, [outcome, onProblem]);

  const set = <K extends keyof Form>(k: K, v: Form[K]) => {
    setForm((f) => ({ ...f, [k]: v }));
    setProblems((ps) => (k === "method" ? [] : ps.filter((p) => p !== k)));
  };

  // 有没填好的：光标放到第一个有问题的栏（ISSUE-20261225-0529，和「記載内容の確認」一个写法）
  const formRef = useRef<HTMLFormElement>(null);
  const [focusTick, setFocusTick] = useState(0);
  useEffect(() => {
    if (focusTick) focusFirstInvalid(formRef.current);
  }, [focusTick]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const pr = validateMatch(form, needsCode, !!linkToken);
    setProblems(pr);
    if (pr.length) {
      setFocusTick((n) => n + 1);
      return;
    }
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

  // 出错的整页提示（T20 E2、E3、E8）：发生了什么、このあと、要按的
  // 带 room= 或 t= 时上面已有一行物件名＋房间（GuestApp），这里不重复
  const where = room || linkToken ? undefined : portal.property.name;
  if (outcome?.kind === "linkLocked") {
    return (
      <ProblemPanel
        testId="problem-link-locked"
        icon="unlink"
        where={where}
        title={t("guest.problem.linkLocked.title")}
        body={t("guest.problem.linkLocked.body")}
        next={t("guest.problem.linkLocked.next")}
      />
    );
  }
  if (outcome?.kind === "notOpen") {
    // E9：运营者还没准备好（规约没同意）。不显示规约的错误原文（那是给房东的）
    return (
      <ProblemPanel
        testId="problem-not-open"
        icon="wait"
        where={where}
        title={t("guest.problem.notOpen.title")}
        body={t("guest.problem.notOpen.body")}
        next={t("guest.problem.notOpen.next")}
      />
    );
  }
  if (outcome?.kind === "rateLimited") {
    return (
      <ProblemPanel
        testId="problem-locked"
        icon="wait"
        where={where}
        title={t("guest.problem.locked.title")}
        body={t("guest.problem.locked.body")}
        next={
          outcome.retryAfterMinutes
            ? t("guest.problem.locked.next", { minutes: outcome.retryAfterMinutes })
            : t("guest.problem.locked.nextNoTime")
        }
        actions={
          <button type="button" className="secondary" onClick={() => setOutcome(null)}>
            {t("guest.problem.retry")}
          </button>
        }
      />
    );
  }
  if (outcome?.kind === "ended") {
    return (
      <ProblemPanel
        testId="problem-ended"
        icon="ended"
        where={where}
        title={t("guest.problem.ended.title")}
        body={t("guest.problem.ended.body")}
        next={t("guest.problem.ended.next")}
        actions={
          <button type="button" className="secondary" onClick={() => setOutcome(null)}>
            {t("guest.problem.otherReservation")}
          </button>
        }
      />
    );
  }

  const bad = (p: FormProblem) => problems.includes(p);

  return (
    <section className="card">
      {/* 带 room= 或 t= 时这是最上面的一屏（T20 G1），用 h1；不带时物件名是 h1 */}
      {room || linkToken ? <h1 className="screen-title">{t("guest.match.title")}</h1> : <h2>{t("guest.match.title")}</h2>}
      <form ref={formRef} onSubmit={submit} noValidate>
        {linkToken ? null : (
          <Field
            label={t("guest.match.checkInDate")}
            hint={t("guest.match.checkInDate.hint")}
            error={bad("checkInDate") ? t("guest.match.checkInDate.invalid") : null}
          >
            {(p) => <input {...p} type="date" name="checkInDate" value={form.checkInDate} onChange={(e) => set("checkInDate", e.target.value)} required />}
          </Field>
        )}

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
              // E1（T20 1b）：哪里不对、怎么试
              <>
                <strong className="notice-title">{t("guest.match.notFound.title")}</strong>
                <br />
                {t("guest.match.notFound.hint")}
              </>
            ) : outcome.kind === "error" ? (
              tError(outcome.code, outcome.params)
            ) : null}
          </ErrorNotice>
        ) : null}

        <button className="primary" type="submit" disabled={busy}>
          {busy ? t("common.sending") : outcome?.kind === "notFound" ? t("guest.match.submitAgain") : t("guest.match.submit")}
        </button>
      </form>
    </section>
  );
}
