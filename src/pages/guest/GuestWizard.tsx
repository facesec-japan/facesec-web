import { ProblemPanel } from "./ProblemPanel";
import { SwitchReservation } from "./GuestList";
import { useCallback, useEffect, useRef, useState } from "react";
import { ErrorNotice } from "../../components/Notice";
import { SimpleMarkdown } from "../../components/SimpleMarkdown";
import { run, type ApiClient, type Schemas } from "../../lib/api";
import { terminalLanguageForPage } from "../../lib/languages";
import { useI18n, type MessageKey } from "../../i18n";
import { DocumentStep } from "./DocumentStep";
import { FaceConsentStep } from "./FaceConsentStep";
import { everyoneAgreed, rememberFaceIntent, requiredFaceVersion } from "./faceConsent";
import { usePortal } from "./portalContext";
import { isGuestDone } from "./progress";
import { FieldsStep, type FieldsDraft } from "./FieldsStep";
import { hasPrincipalHere, needsProxyConsent, selfFirst } from "./proxy";
import { focusStepTitle } from "../../lib/focusInvalid";
import { SelfieStep } from "./SelfieStep";
import { TOKEN_INVALID_CODES } from "./session";
import { addUnreadable, resetUnreadable, unreadableCount, UNREADABLE_LIMIT } from "./unreadable";

type Reservation = Schemas["GuestReservation"];
type Guest = Schemas["Guest"];
type DocAnalysis = Schemas["DocAnalysis"];
type DocType = Schemas["DocType"];

/** ensureGuest 的结果（见 GuestWizard 里的说明） */
export type EnsureResult = Guest | { code: string; status: number } | null;

type Step =
  /** restartOf：从头再来（G13）时，选了住址才调 restart（在 G4 退出去的什么都没删） */
  | { kind: "residency"; restartOf?: string }
  /** G13 从头再来：说清楚会删掉什么、留下什么 */
  | { kind: "restart"; guestId: string }
  /** guest 为 null：住址选了、住客还没建（真要传证件时才建，选错了能退回去，ISSUE-20261224-0953） */
  | { kind: "document"; guest: Guest | null; residesInJapan: boolean; reason?: string }
  /** draft：从拍证件那页「撮り直さずに、続きに戻る」回来时，退回去之前填到一半的内容 */
  | { kind: "fields"; guest: Guest; docType: DocType; analysis: DocAnalysis | null; draft?: FieldsDraft }
  | { kind: "selfie"; guest: Guest }
  /** G8b 单人版：自拍通过以后马上问本人（T20 `住客登记_各自用手机登记_v0.1.md` 第 4 节） */
  | { kind: "selfConsent"; guest: Guest }
  | { kind: "contact" }
  /** 这位住客已经在别的端末（别的住客令牌）上开始登记：平台只让那个端末改（T11 G2），这里不能接着做 */
  | { kind: "otherDevice" };

/** 一位住客的登记：在日本有没有住址 → 证件 → 确认字段（含终端语言）→ 活体自拍比对 */
export function GuestWizard({
  client,
  reservation,
  guestId,
  index,
  onClose,
  onConsentOutdated,
  onTokenInvalid,
  onSwitchReservation,
  restart,
  principalId,
  onPrincipal,
}: {
  client: ApiClient;
  reservation: Reservation;
  guestId: string | null;
  index: number;
  onClose: () => void;
  /** 添加住客时回 CONSENT_REQUIRED（同意书换了版本）：回到人数和同意 */
  onConsentOutdated: () => void;
  onTokenInvalid: () => void;
  /** E6 那屏也给「別の予約に切り替える」（ISSUE-20261224-0953：这台浏览器记着的那笔接不上时，要有出口） */
  onSwitchReservation?: () => void;
  /** 一览里点「最初からやり直す」进来（G3 → G13） */
  restart?: boolean;
  /** 这台手机的「本人」（见 proxy.ts）；不代勾加了住客以后用 onPrincipal 记下 */
  principalId?: string | null;
  onPrincipal?: (guestId: string | null) => void;
}) {
  const { t, tError, lang } = useI18n();
  const portal = usePortal();
  // 开门方式是刷脸时，自拍通过以后马上问本人（同意刷脸，G8b 单人版）。房东或别人已经选了密码的不问
  const askSelf = (reservation.doorMethod ?? "FACE") === "FACE";
  const existing = guestId ? reservation.guests.find((g) => g.id === guestId) ?? null : null;
  const [step, setStep] = useState<Step>(() => (restart && existing ? { kind: "restart", guestId: existing.id } : resumeStep(existing)));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // G4 替别人登记（CR-20261224-1702）：这台手机已经登记了本人，这一位是新加的 → 先勾「本人の同意を得た」。
  // 进来时定下来（登记中途别的地方刷新了一览也不变）；页面记的不对时平台回 byProxy，再改成 G4
  const [proxyAtStart] = useState(() => !existing && hasPrincipalHere(principalId, reservation.guests));
  const [serverSaysProxy, setServerSaysProxy] = useState(false);
  const proxy = !existing && (proxyAtStart || serverSaysProxy);
  const [proxyAgreed, setProxyAgreed] = useState(false);
  const [proxyNeedCheck, setProxyNeedCheck] = useState(false);
  // 这次登记里证件读出来没有：从自拍退回「内容の確認」时 analysis 已经没了，靠这个决定写哪句（T20 第十次）；null＝不知道（重新打开页面接着做的）
  const [docRead, setDocRead] = useState<boolean | null>(null);
  // 从「記載内容の確認」退回拍证件（左上角、手机划一下返回、最下面「撮り直す」）：读好的内容和改过的字先留着，
  // 拍证件那页最上面出「撮り直さずに、続きに戻る」；真的重拍了才丢（T20 12/25 09:49，ISSUE-0725）。只在内存里，退出、换人、关页就没了
  const fieldsDraft = useRef<FieldsDraft | null>(null);
  const onDraft = useCallback((d: FieldsDraft) => {
    fieldsDraft.current = d;
  }, []);
  const [kept, setKept] = useState<{ guest: Guest; docType: DocType; analysis: DocAnalysis | null; draft: FieldsDraft | null } | null>(null);
  const backToDocument = (s: Extract<Step, { kind: "fields" }>) => {
    setKept({ guest: s.guest, docType: s.docType, analysis: s.analysis, draft: fieldsDraft.current });
    setStep({ kind: "document", guest: s.guest, residesInJapan: s.guest.residesInJapan === true });
  };

  const fail = (code: string, status: number) => {
    if (TOKEN_INVALID_CODES.has(code) || status === 401) onTokenInvalid();
    else if (code === "CONSENT_REQUIRED") onConsentOutdated();
    else setError(code);
  };

  // 选「有／没有日本住址」时先不建住客：住址在平台上一建就改不了（证件种类跟着它），点错了就退不回去（ISSUE-20261224-0953 老板真机）。
  // 真要传第一张证件时才 POST /public/guest/guests；同一时间只建一次
  const creating = useRef<Promise<EnsureResult> | null>(null);
  // 建人时断网（ISSUE-20261225-0437）：平台可能已经建好、只是回答丢在路上。再送前先重读一览，
  // 有这次登记里新出现、还没传证件的那位就接着用，不再建第二位（T20 0437、T21 #59 的做法）
  const knownAtStart = useRef(new Set(reservation.guests.map((g) => g.id)));
  const lostCreate = useRef(false);
  async function chooseResidency(residesInJapan: boolean) {
    setError(null);
    creating.current = null;
    if (step.kind === "residency" && step.restartOf) {
      // G13 之后：选了住址才真的清掉（CR-20261224-1028 POST …/restart）
      setBusy(true);
      const r = await run<Guest>(
        client.POST("/public/guest/guests/{guestId}/restart", { params: { path: { guestId: step.restartOf } }, body: { residesInJapan } }),
      );
      setBusy(false);
      if (!r.ok) return fail(r.code, r.status);
      resetUnreadable(r.data.id);
      setStep({ kind: "document", guest: r.data, residesInJapan });
      return;
    }
    if (proxy && !proxyAgreed) {
      setProxyNeedCheck(true);
      return;
    }
    setStep({ kind: "document", guest: null, residesInJapan });
  }
  /** 建人的结果：住客；null＝这里已经处理了（令牌失效、同意书、转去 G4）；{code}＝交给证件那一步照常显示（断网时有「もう一度送る」） */
  function ensureGuest(residesInJapan: boolean): Promise<EnsureResult> {
    creating.current ??= (async () => {
      setBusy(true);
      if (lostCreate.current) {
        const rr = await run<Reservation>(client.GET("/public/guest/reservation", {}));
        if (!rr.ok) {
          setBusy(false);
          creating.current = null;
          return createFailed(rr.code, rr.status);
        }
        lostCreate.current = false;
        const made = rr.data.guests.find(
          (g) => !knownAtStart.current.has(g.id) && !(g.fields && "docType" in g.fields) && g.residesInJapan === residesInJapan,
        );
        if (made) {
          setBusy(false);
          if (!proxy) onPrincipal?.(made.id);
          setStep((s) => (s.kind === "document" ? { ...s, guest: made } : s));
          return made;
        }
      }
      const isPrimary = index === 0 && !reservation.guests.some((g) => g.isPrimary);
      const add = (byProxy: boolean) =>
        run<Guest>(
          client.POST("/public/guest/guests", {
            body: { isPrimary, residesInJapan, terminalLanguage: terminalLanguageForPage(lang), ...(byProxy ? { consentByProxy: true } : {}) },
          }),
        );
      let asProxy = proxy;
      let r = await add(asProxy);
      if (!r.ok && asProxy && selfFirst(r.code, r.fields)) {
        // 页面记着的本人，平台说已经不算这个会话的本人了（比如被别的手机接过去）：忘掉，这位照本人再送一次
        onPrincipal?.(null);
        asProxy = false;
        r = await add(false);
      }
      setBusy(false);
      if (!r.ok) {
        creating.current = null;
        if (r.code === "NETWORK_ERROR") lostCreate.current = true;
        if (!proxy && needsProxyConsent(r.code, r.params)) {
          // 平台说这台手机已经有本人了（页面没记着，比如以前登记的）：回到 G4 先勾
          setServerSaysProxy(true);
          setProxyNeedCheck(true);
          setStep({ kind: "residency" });
          return null;
        }
        return createFailed(r.code, r.status);
      }
      if (!asProxy) onPrincipal?.(r.data.id);
      setStep((s) => (s.kind === "document" ? { ...s, guest: r.data } : s));
      return r.data;
    })();
    return creating.current;
  }

  /** 建人失败：令牌失效、同意书换版这里处理；别的（断网、到上限…）交回证件那一步显示，照片留着 */
  function createFailed(code: string, status: number): EnsureResult {
    if (TOKEN_INVALID_CODES.has(code) || status === 401 || code === "CONSENT_REQUIRED") {
      fail(code, status);
      return null;
    }
    return { code, status };
  }

  // 本人同意了：全员都登记完、都同意了，而平台已经改成密码（开关开着时最后一位登记完那一刻），就改回刷脸（T20 第 4 节第 3 条）
  async function afterSelfConsent() {
    // 本人在这台手机上答过了：这台不再因为「登记前是刷脸」去问（T20 第八次第 2 条 ①）
    rememberFaceIntent(reservation.id, false);
    const r = await run<Reservation>(client.GET("/public/guest/reservation", {}));
    if (r.ok) {
      const done = r.data.guests.filter(isGuestDone);
      const all = r.data.guestCount != null && done.length >= r.data.guestCount;
      if (all && everyoneAgreed(done) && r.data.doorMethod && r.data.doorMethod !== "FACE")
        await run(client.PUT("/public/guest/reservation/door-method", { body: { method: "FACE" } }));
    }
    close();
  }

  const otherDevice = () => {
    setError(null);
    setStep({ kind: "otherDevice" });
  };

  const title = index === 0 ? t("guest.list.primary", { n: index + 1 }) : t("guest.list.guestN", { n: index + 1 });

  // 换一步就回到最上面（T20 第五次第 4 条：小屏上标题会停在屏幕外）；光标放到这一步的标题上，读屏的人知道换页了（ISSUE-20261225-0529 顺带）
  const wizardRef = useRef<HTMLElement>(null);
  useEffect(() => {
    window.scrollTo?.(0, 0);
    focusStepTitle(wizardRef.current);
  }, [step.kind]);

  // 手机自带的「返回」也照下面的表走，不要一下退出整个登记（T20 第 1 节）：进来时压一层，按了返回就回上一步，还在登记里就再压一层
  const closing = useRef(false);
  const close = () => {
    closing.current = true;
    // 自己压的那层还在最上面：退掉它（popstate 来的时候这里已经关了，不会再回上一步）
    if ((history.state as { fsGuestWizard?: boolean } | null)?.fsGuestWizard) history.back();
    onClose();
  };
  const goBackRef = useRef<() => void>(() => undefined);
  useEffect(() => {
    if (!(history.state as { fsGuestWizard?: boolean } | null)?.fsGuestWizard) history.pushState({ fsGuestWizard: true }, "");
    const onPop = () => {
      if (closing.current) return;
      goBackRef.current();
      if (!closing.current) history.pushState({ fsGuestWizard: true }, "");
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  // 左上角只放一个：回上一步（T20 `住客登记_退回和重来_v0.1.md` 第 1 节）。想先停下的用最下面的「あとで続ける」
  const back = backOf(step);
  const goBack = () => {
    setError(null);
    if (back.to === "list") close();
    else if (back.to === "residency") setStep({ kind: "residency" });
    else if (back.to === "restart" && step.kind === "document" && step.guest) setStep({ kind: "restart", guestId: step.guest.id });
    else if (back.to === "document" && step.kind === "fields") backToDocument(step);
    else if (back.to === "fields" && step.kind === "selfie") {
      const g = step.guest;
      const docType = g.fields && "docType" in g.fields ? (g.fields.docType as DocType) : g.residesInJapan ? "DRIVERS_LICENSE" : "PASSPORT";
      setStep({ kind: "fields", guest: g, docType, analysis: null });
    }
  };
  useEffect(() => {
    goBackRef.current = () => {
      // popstate 时自己压的那层已经没了：回一览时不要再 history.back()
      if (backOf(step).to === "list") {
        closing.current = true;
        onClose();
      } else goBack();
    };
  });
  const showLater = step.kind === "document" || step.kind === "fields" || step.kind === "selfie";

  return (
    <section className="card wizard" ref={wizardRef}>
      <div className="wizard-head">
        <button className="link" type="button" disabled={busy} onClick={goBack} data-testid="wizard-back">
          ← {t(back.label)}
        </button>
        <span className="muted">{title}</span>
      </div>
      {step.kind !== "contact" && step.kind !== "otherDevice" && step.kind !== "restart" && step.kind !== "selfConsent" ? <StepDots step={step.kind} /> : null}
      {error ? <ErrorNotice>{tError(error)}</ErrorNotice> : null}

      {step.kind === "restart" ? (
        // G13 从头再来（T20 `住客登记_退回和重来_v0.1.md` 第 3 节）：这里什么都不删，选了住址才删
        <div data-testid="restart">
          <h1 className="screen-title">{t("guest.restart.title", { who: title })}</h1>
          <p>{t("guest.restart.lead")}</p>
          {existing?.canContinue === false ? (
            // 别的手机开始的那位：可能是同行的人正在填，点下去就把人家的删了（T20 第十次）
            <div className="notice notice-warn" role="status" data-testid="restart-others">
              <strong>{t("guest.restart.others.title")}</strong>
              <p>{t("guest.restart.others.body")}</p>
            </div>
          ) : null}
          <dl className="consent-summary">
            <div>
              <dt>{t("guest.restart.deleted.label")}</dt>
              <dd>{t("guest.restart.deleted")}</dd>
            </div>
            <div>
              <dt>{t("guest.restart.kept.label")}</dt>
              <dd>{t("guest.restart.kept")}</dd>
            </div>
            <div>
              <dt>{t("guest.restart.again.label")}</dt>
              <dd>{t("guest.restart.again")}</dd>
            </div>
          </dl>
          <div className="stack">
            <button className="primary" type="button" onClick={() => setStep({ kind: "residency", restartOf: step.guestId })}>
              {t("guest.restart.button")}
            </button>
            <button className="secondary" type="button" onClick={onClose}>
              {t("guest.wizard.back")}
            </button>
          </div>
        </div>
      ) : null}

      {step.kind === "residency" && proxy && !step.restartOf ? (
        // G4 替别人登记（T20 画板 G04Proxy）：一开始不勾，勾了才能选住址
        <div data-testid="proxy">
          <h1 className="screen-title">{t("guest.proxy.title", { who: title })}</h1>
          <p>{t("guest.proxy.lead")}</p>
          <label className="check proxy-check">
            <input
              type="checkbox"
              checked={proxyAgreed}
              onChange={(e) => {
                setProxyAgreed(e.target.checked);
                setProxyNeedCheck(false);
              }}
            />
            <span>
              {t("guest.proxy.agree")}
              <span className="small muted block">{t("guest.proxy.agree.child")}</span>
            </span>
          </label>
          {portal?.consent ? (
            <details className="consent-full">
              <summary>{t("guest.proxy.readAgain")}</summary>
              <h4>{portal.consent.title}</h4>
              <div className="consent-body" tabIndex={0}>
                <SimpleMarkdown className="prose" text={portal.consent.bodyMarkdown} />
              </div>
            </details>
          ) : null}
          <h2>{t("guest.proxy.residency")}</h2>
          {proxyNeedCheck ? (
            <p className="need-check" role="alert">
              {t("guest.proxy.needCheck")}
            </p>
          ) : null}
          <div className="choice-list">
            {/* 问的是「この方」：英文按钮和小字也说别人（T20 第十一次随手） */}
            <button className="choice" type="button" disabled={busy} onClick={() => void chooseResidency(false)}>
              <strong>{t("guest.proxy.no")}</strong>
              <span>{t("guest.proxy.no.hint")}</span>
            </button>
            <button className="choice" type="button" disabled={busy} onClick={() => void chooseResidency(true)}>
              <strong>{t("guest.proxy.yes")}</strong>
              <span>{t("guest.proxy.yes.hint")}</span>
            </button>
          </div>
        </div>
      ) : null}

      {step.kind === "residency" && !(proxy && !step.restartOf) ? (
        <div>
          <h1 className="screen-title">{t("guest.residency.title")}</h1>
          <p>{t("guest.residency.body")}</p>
          <div className="choice-list">
            <button className="choice" type="button" disabled={busy} onClick={() => void chooseResidency(false)}>
              <strong>{t("guest.residency.no")}</strong>
              <span>{t("guest.residency.no.hint")}</span>
            </button>
            <button className="choice" type="button" disabled={busy} onClick={() => void chooseResidency(true)}>
              <strong>{t("guest.residency.yes")}</strong>
              <span>{t("guest.residency.yes.hint")}</span>
            </button>
          </div>
        </div>
      ) : null}

      {step.kind === "document" && kept && step.guest?.id === kept.guest.id ? (
        <div className="row keep-going">
          <button
            className="secondary"
            type="button"
            data-testid="keep-going"
            onClick={() => setStep({ kind: "fields", guest: kept.guest, docType: kept.docType, analysis: kept.analysis, draft: kept.draft ?? undefined })}
          >
            {t("guest.doc.keepGoing")}
          </button>
        </div>
      ) : null}
      {step.kind === "document" ? (
        <DocumentStep
          key={step.reason ?? "first"}
          client={client}
          guest={step.guest}
          residesInJapan={step.residesInJapan}
          ensureGuest={() => ensureGuest(step.residesInJapan)}
          reason={step.reason}
          onUnreadableLimit={() => setStep({ kind: "contact" })}
          onAnalyzed={(g, docType, analysis) => {
            // 真的重拍了：退回去之前填的不要了
            setKept(null);
            fieldsDraft.current = null;
            setDocRead(analysis != null);
            setStep({ kind: "fields", guest: g, docType, analysis });
          }}
          onTokenInvalid={onTokenInvalid}
          onOtherDevice={otherDevice}
        />
      ) : null}

      {step.kind === "fields" ? (
        <FieldsStep
          client={client}
          guest={step.guest}
          docType={step.docType}
          analysis={step.analysis}
          docRead={docRead}
          onSaved={(g) => setStep({ kind: "selfie", guest: g })}
          draft={step.draft}
          onDraft={onDraft}
          onRetake={() => backToDocument(step)}
          onWrongChoice={step.guest.canRestart === false ? undefined : () => setStep({ kind: "restart", guestId: step.guest.id })}
          onTokenInvalid={onTokenInvalid}
          onOtherDevice={otherDevice}
        />
      ) : null}

      {/* E6：别的手机在登记（T20 1b） */}
      {step.kind === "otherDevice" ? (
        <ProblemPanel
          testId="problem-other-device"
          icon="phone"
          title={t("guest.problem.otherDevice.title")}
          body={t("guest.problem.otherDevice.body")}
          next={t("guest.problem.otherDevice.next")}
          actions={
            <>
              <button className="secondary" type="button" onClick={close}>
                {t("guest.wizard.back")}
              </button>
              {onSwitchReservation ? <SwitchReservation onSwitch={onSwitchReservation} /> : null}
            </>
          }
        />
      ) : null}

      {/* E4：证件两次读不出 */}
      {step.kind === "contact" ? (
        <ProblemPanel
          testId="problem-doc-unreadable"
          icon="scan"
          title={t("guest.problem.docUnreadable.title")}
          body={t("guest.problem.docUnreadable.body")}
          next={t("guest.problem.docUnreadable.next")}
          actions={
            <button className="secondary" type="button" onClick={close}>
              {t("guest.problem.otherGuests")}
            </button>
          }
        />
      ) : null}

      {step.kind === "selfConsent" ? (
        <FaceConsentStep
          client={client}
          guests={[step.guest]}
          propertyName={portal?.property.name ?? ""}
          roomCode={reservation.areaCode ?? undefined}
          // 这里只送本人的同意；整间回到刷脸在下面 onFace 里判断
          method="FACE"
          groupNote={(reservation.guestCount ?? 2) > 1}
          single
          version={requiredFaceVersion(reservation)}
          onFace={() => void afterSelfConsent()}
          onPasscode={() => {
            // 选了密码：后面的人不再问
            rememberFaceIntent(reservation.id, false);
            close();
          }}
          onTokenInvalid={onTokenInvalid}
        />
      ) : null}

      {step.kind === "selfie" ? (
        <SelfieStep
          client={client}
          guest={step.guest}
          onFinished={close}
          onPassed={(g) => (askSelf ? setStep({ kind: "selfConsent", guest: g }) : close())}
          onRetakeDocument={(code) => {
            // 证件上没找到人脸也算一次“读不出”
            if (code === "DOCUMENT_UNREADABLE" && addUnreadable(step.guest.id) >= UNREADABLE_LIMIT) setStep({ kind: "contact" });
            else setStep({ kind: "document", guest: step.guest, residesInJapan: step.guest.residesInJapan === true, reason: code });
          }}
          onTokenInvalid={onTokenInvalid}
          onOtherDevice={otherDevice}
        />
      ) : null}
      {showLater ? (
        <p className="later">
          <button className="link" type="button" onClick={close}>
            {t("guest.wizard.later")}
          </button>
        </p>
      ) : null}
    </section>
  );
}

/** 接着上次的地方：已确认字段且证件已被接受 → 自拍；否则 → 重拍证件 */
/** 左上角「回上一步」去哪（T20 `住客登记_退回和重来_v0.1.md` 第 1 节的表） */
function backOf(step: Step): { to: "list" | "residency" | "document" | "fields" | "restart"; label: MessageKey } {
  if (step.kind === "document" && !step.guest) return { to: "residency", label: "guest.wizard.backToResidency" };
  // 传过证件以后回住址：从头再来（G13，CR-1028）
  if (step.kind === "document" && step.guest && step.guest.canRestart !== false) return { to: "restart", label: "guest.wizard.backToResidency" };
  if (step.kind === "fields") return { to: "document", label: "guest.doc.retake" };
  if (step.kind === "selfie") return { to: "fields", label: "guest.wizard.backToFields" };
  return { to: "list", label: "guest.wizard.back" };
}

function resumeStep(g: Guest | null): Step {
  if (!g) return { kind: "residency" };
  if (unreadableCount(g.id) >= UNREADABLE_LIMIT) return { kind: "contact" };
  if (g.fields && "docType" in g.fields && g.documentAccepted !== false) return { kind: "selfie", guest: g };
  return { kind: "document", guest: g, residesInJapan: g.residesInJapan === true };
}

type DotStep = Exclude<Step["kind"], "contact" | "otherDevice" | "restart" | "selfConsent">;
const ORDER: DotStep[] = ["residency", "document", "fields", "selfie"];

function StepDots({ step }: { step: DotStep }) {
  const { t } = useI18n();
  const i = ORDER.indexOf(step);
  return (
    <ol className="step-dots" aria-label={t("guest.wizard.steps", { n: i + 1, total: ORDER.length })}>
      {ORDER.map((s, j) => (
        <li key={s} className={j < i ? "past" : j === i ? "current" : ""} aria-current={j === i ? "step" : undefined} />
      ))}
    </ol>
  );
}
