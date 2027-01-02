import { useState } from "react";
import { InfoNotice } from "../../components/Notice";
import { useI18n, type MessageKey } from "../../i18n";
import { run, type ApiClient, type Schemas } from "../../lib/api";
import { consentedGuests, FACE_CONSENT_VERSION, hasFaceConsent, joinNames, KNOWN_FACE_VERSIONS } from "./faceConsent";
import type { Passcode } from "./guestOtp";
import { TOKEN_INVALID_CODES } from "./session";

type Guest = Schemas["Guest"];

/** 一位住客在 G8b、G12 里怎么称呼：有姓名写姓名，下面一行是「代表者」「宿泊者 2」 */
export function guestRole(t: (k: MessageKey, p?: Record<string, unknown>) => string, g: Guest, i: number): { name: string; role: string } {
  const name = g.fields && "fullName" in g.fields && g.fields.fullName ? g.fields.fullName : "";
  const role = g.isPrimary ? t("guest.faceConsent.primary") : t("guest.faceConsent.guestN", { n: i + 1 });
  return { name: name || role, role: name ? role : "" };
}

/** 送同意或撤回；一个失败就停，回错误码 */
async function putConsents(client: ApiClient, ids: readonly string[], consent: boolean, version: string = FACE_CONSENT_VERSION): Promise<{ code: string; status: number } | null> {
  for (const id of ids) {
    const r = await run<Guest>(
      client.PUT("/public/guest/guests/{guestId}/face-consent", {
        params: { path: { guestId: id } },
        body: consent ? { consent: true, version } : { consent: false },
      }),
    );
    if (!r.ok) return { code: r.code, status: r.status };
  }
  return null;
}

/** 整间改成一种开门方式（上线这一版是整个预约一种；发12 以后每人一种） */
async function putMethod(client: ApiClient, method: "FACE" | "PASSCODE"): Promise<{ code: string; status: number } | null> {
  const r = await run<Passcode>(client.PUT("/public/guest/reservation/door-method", { body: { method } }));
  return r.ok ? null : { code: r.code, status: r.status };
}

/** 撤回同意过的人、改成密码（G8b「全員パスコードにする」和 G12「パスコードに変更する」共用） */
export async function switchToPasscode(client: ApiClient, guests: readonly Guest[]): Promise<{ code: string; status: number } | null> {
  return (await putConsents(client, consentedGuests(guests).map((g) => g.id), false)) ?? (await putMethod(client, "PASSCODE"));
}

/**
 * G8b 顔で解錠の同意（T20 画板 G08Face、G08Mixed；CR-20261224-0047，契约 1.41.0）。
 * 选了「顔で解錠」、而登记完的人里有人还没同意时出这一屏：登记什么、到哪几台、什么时候消、怎么撤回；下面每人一行，各勾各的（默认不勾）。
 * 上线这一版全员同意才算刷脸；没勾齐时主按钮换成「全員パスコードにする」，写清楚是谁没勾。
 */
export function FaceConsentStep({
  client,
  guests,
  propertyName,
  roomCode,
  method,
  groupNote,
  single,
  othersAgreed = true,
  version = FACE_CONSENT_VERSION,
  onFace,
  onPasscode,
  onTokenInvalid,
}: {
  client: ApiClient;
  /** 登记完了的人（按名单顺序） */
  guests: readonly Guest[];
  propertyName: string;
  roomCode: string | undefined;
  /** 现在的开门方式：不是 FACE 时同意完了再改成 FACE */
  method: string;
  /** 单人版（自拍完马上问本人）且同住不止一位：写「お一人でも同意しない方がいるとき、全員がパスコードで解錠します」 */
  groupNote?: boolean;
  /** 单人版：不用打勾，按「同意して、顔で解錠にする」就是同意（T20 第八次随手 7） */
  single?: boolean;
  /** 不在这一屏的人（别的手机登记的）都同意过了：本人同意以后才改回刷脸 */
  othersAgreed?: boolean;
  /** 这笔预约要的版本（契约 1.98.0 faceConsentVersion）。"1.1"＝「顔でチェックイン・解錠」的字（同意书 1.3.2 页面版那张表） */
  version?: string;
  onFace: () => void;
  onPasscode: () => void;
  onTokenInvalid: () => void;
}) {
  const { t, tag } = useI18n();
  // 1.1（「1人」「全員」的物件）：这几句换成「顔でチェックイン・解錠」（同意书 1.3.2 页面版那张表）；别的字不变
  const fc = (key: "title" | "where.room" | "where.noRoom" | "who" | "statement" | "forOthers.body" | "mixed.body" | "needCheck" | "submit" | "group.body") =>
    (version === FACE_CONSENT_VERSION ? `guest.faceConsent.${key}` : `guest.faceConsent.ci.${key}`) as MessageKey;
  // 已经同意过的先勾上；没同意过的默认不勾（T20）
  // 这一版算同意过的（要 1.1 时只同意过 1.0 的人要重新勾、重新送；T11-M 0409 04:46）
  const covered = (g: Guest) => hasFaceConsent(g) && (version === FACE_CONSENT_VERSION || g.faceConsent!.version === version);
  const [checked, setChecked] = useState<ReadonlySet<string>>(() => new Set(guests.filter(covered).map((g) => g.id)));
  const [busy, setBusy] = useState(false);
  // 送的时候按下去的那个钮写「送信中…」（别的页都这样，这页原来只变淡；ISSUE-0725 T20 12/25）
  const [sending, setSending] = useState<"agree" | "passcode" | null>(null);
  const [error, setError] = useState<MessageKey | null>(null);
  const [needCheck, setNeedCheck] = useState(false);

  const labels = guests.map((g, i) => guestRole(t, g, i));
  const missing = single ? [] : guests.map((g, i) => (checked.has(g.id) ? null : labels[i]!.name)).filter((x): x is string => x !== null);
  const allChecked = missing.length === 0;
  // 勾了一部分：主按钮换成「全員パスコードにする」（G08Mixed）；一个都没勾时还是 G08Face 的样子
  const mixed = !allChecked && checked.size > 0;

  const fail = (e: { code: string; status: number }) => {
    if (TOKEN_INVALID_CODES.has(e.code) || e.status === 401) return onTokenInvalid();
    // 断网时说是网的问题（ISSUE-20261225-0437 随手 2）
    setError(e.code === "CONSENT_REQUIRED" ? "guest.faceConsent.outdated" : e.code === "NETWORK_ERROR" ? "error.NETWORK_ERROR" : "guest.door.error");
  };

  const toggle = (id: string, on: boolean) => {
    setNeedCheck(false);
    setChecked((s) => {
      const n = new Set(s);
      if (on) n.add(id);
      else n.delete(id);
      return n;
    });
  };

  async function agree() {
    if (!allChecked) return setNeedCheck(true);
    setBusy(true);
    setSending("agree");
    setError(null);
    const ids = guests.filter((g) => !covered(g)).map((g) => g.id);
    const e = (await putConsents(client, ids, true, version)) ?? (method === "FACE" || !othersAgreed ? null : await putMethod(client, "FACE"));
    setBusy(false);
    setSending(null);
    if (e) return fail(e);
    onFace();
  }

  async function passcode() {
    setBusy(true);
    setSending("passcode");
    setError(null);
    const e = await switchToPasscode(client, guests);
    setBusy(false);
    setSending(null);
    if (e) return fail(e);
    onPasscode();
  }

  // 平台要的版本这边没有字：不出同意、不送（送的版本要和画面上的字是同一份；T11-M 0409 13:05）。改密码照样能走
  if (!KNOWN_FACE_VERSIONS.includes(version))
    return (
      <section className="card face-consent" data-testid="face-consent-unknown">
        <p className="notice" role="alert">
          {t("guest.setup.consent.missing")}
        </p>
        <button type="button" className="secondary" disabled={busy} onClick={() => void passcode()}>
          {t("guest.faceConsent.passcodeOne")}
        </button>
      </section>
    );

  return (
    <section className="card face-consent" data-testid="face-consent">
      <h1 className="screen-title">{t(fc("title"))}</h1>
      <p>{t("guest.faceConsent.lead")}</p>
      <dl className="consent-summary">
        <div>
          <dt>{t("guest.faceConsent.what.label")}</dt>
          <dd>{t("guest.faceConsent.what")}</dd>
        </div>
        <div>
          <dt>{t("guest.faceConsent.where.label")}</dt>
          <dd>{roomCode ? t(fc("where.room"), { property: propertyName, room: roomCode }) : t(fc("where.noRoom"), { property: propertyName })}</dd>
        </div>
        <div>
          <dt>{t("guest.faceConsent.when.label")}</dt>
          <dd>{t("guest.faceConsent.when")}</dd>
        </div>
        <div>
          <dt>{t("guest.faceConsent.stop.label")}</dt>
          <dd>{t("guest.faceConsent.stop")}</dd>
        </div>
      </dl>
      <fieldset className="face-consent-who">
        <legend>{t(fc("who"))}</legend>
        <p className="statement">{t(fc("statement"))}</p>
        <ul className="face-consent-list">
          {guests.map((g, i) => (
            <li key={g.id}>
              <span className="who">
                <strong>{labels[i]!.name}</strong>
                {labels[i]!.role ? <span className="muted small">{labels[i]!.role}</span> : null}
              </span>
              {single ? null : (
                <label className="check">
                  <input type="checkbox" checked={checked.has(g.id)} disabled={busy} onChange={(e) => toggle(g.id, e.target.checked)} />
                  <span>{t("guest.faceConsent.agree")}</span>
                </label>
              )}
            </li>
          ))}
        </ul>
      </fieldset>
      {mixed ? (
        <div className="notice notice-warn" role="status" data-testid="face-consent-mixed">
          <strong>{t("guest.faceConsent.mixed.title")}</strong>
          <p>{t(fc("mixed.body"), { names: joinNames(missing, tag) })}</p>
        </div>
      ) : guests.length > 1 ? (
        <InfoNotice>
          <strong>{t("guest.faceConsent.forOthers.title")}</strong> {t(fc("forOthers.body"))}
        </InfoNotice>
      ) : groupNote ? (
        <InfoNotice>
          <strong>{t("guest.faceConsent.group.title")}</strong> {t(fc("group.body"))}
        </InfoNotice>
      ) : null}
      {error ? (
        <p className="error" role="alert">
          {t(error)}
        </p>
      ) : null}
      {mixed ? null : (
        <>
          {/* 没勾就按：提示放在钮上面、看得见（T20 第四次随手 4） */}
          {needCheck ? (
            <p className="need-check" role="alert">
              {t(fc("needCheck"))}
            </p>
          ) : null}
          {/* 在第一个「、」「，」后面断（「同意して、／顔でチェックイン・解錠にする」，T20 0409 1/2 14:13 小的）；
              后半段是一块，读屏的名字用 aria-label 给整句（不然会多出空格） */}
          <button
            type="button"
            className="primary"
            disabled={busy}
            onClick={() => void agree()}
            aria-label={sending === "agree" ? undefined : t(fc("submit"))}
          >
            {sending === "agree" ? t("common.sending") : <BreakAfterComma text={t(fc("submit"))} />}
          </button>
        </>
      )}
      {/* 只有 1 位时不说「全員」（T20 第四次随手 5） */}
      <button type="button" className={mixed ? "primary" : "secondary"} disabled={busy} onClick={() => void passcode()}>
        {sending === "passcode" ? t("common.sending") : t(guests.length > 1 ? "guest.faceConsent.allPasscode" : "guest.faceConsent.passcodeOne")}
      </button>
    </section>
  );
}

/**
 * G12 顔で解錠をやめる（T20 画板 G12Withdraw）：从完成页把「顔で解錠」改成密码时先问一次。
 * 删掉什么、以后怎么开、留下什么（名簿 3 年、本人确认的自拍 90 天）、改回要重新同意。
 * 「パスコードに変更する」：每位同意过的人送 consent:false（幂等），再整间改成密码。
 */
export function FaceWithdrawStep({
  client,
  guests,
  onDone,
  onCancel,
  onTokenInvalid,
}: {
  client: ApiClient;
  guests: readonly Guest[];
  onDone: () => void;
  onCancel: () => void;
  onTokenInvalid: () => void;
}) {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<MessageKey | null>(null);
  // 只有 1 位时不说「全員」
  const one = guests.length <= 1;

  async function yes() {
    setBusy(true);
    setError(null);
    const e = await switchToPasscode(client, guests);
    setBusy(false);
    if (!e) return onDone();
    if (TOKEN_INVALID_CODES.has(e.code) || e.status === 401) return onTokenInvalid();
    setError(e.code === "NETWORK_ERROR" ? "error.NETWORK_ERROR" : "guest.door.error");
  }

  return (
    <section className="card face-withdraw" data-testid="face-withdraw">
      <h1 className="screen-title">{t("guest.faceWithdraw.title")}</h1>
      <p>{t(one ? "guest.faceWithdraw.lead.one" : "guest.faceWithdraw.lead")}</p>
      <dl className="consent-summary">
        <div>
          <dt>{t("guest.faceWithdraw.deleted.label")}</dt>
          <dd>{t(one ? "guest.faceWithdraw.deleted.one" : "guest.faceWithdraw.deleted")}</dd>
        </div>
        <div>
          <dt>{t("guest.faceWithdraw.how.label")}</dt>
          <dd>{t(one ? "guest.faceWithdraw.how.one" : "guest.faceWithdraw.how")}</dd>
        </div>
        <div>
          <dt>{t("guest.faceWithdraw.kept.label")}</dt>
          <dd>{t("guest.faceWithdraw.kept")}</dd>
        </div>
      </dl>
      <p className="muted small">{t("guest.faceWithdraw.note")}</p>
      {error ? (
        <p className="error" role="alert">
          {t(error)}
        </p>
      ) : null}
      <button type="button" className="primary" disabled={busy} onClick={() => void yes()}>
        {busy ? t("common.sending") : t("guest.faceWithdraw.yes")}
      </button>
      <button type="button" className="secondary" disabled={busy} onClick={onCancel}>
        {t("guest.faceWithdraw.no")}
      </button>
    </section>
  );
}

/** 第一个「、」「，」后面断开，后半段放得下就整段一行；没有就原样 */
function BreakAfterComma({ text }: { text: string }) {
  const m = /^(.+?[、，])(.+)$/.exec(text);
  if (!m) return <>{text}</>;
  return (
    <>
      {m[1]}
      <span className="keep-together">{m[2]}</span>
    </>
  );
}
