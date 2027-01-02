import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import { run, type ApiClient } from "../../lib/api";
import { formatTimestamp } from "../../lib/dates";
import { useI18n, type MessageKey } from "../../i18n";
import { TOKEN_INVALID_CODES } from "./session";
import {
  GUEST_OTP_ENABLED,
  type DoorMethod as Method,
  type Passcode,
} from "./guestOtp";

const OtpSetup = lazy(() => import("./OtpSetup"));

/**
 * 开门方式（ISSUE-20261216-1045 住3、住5；契约 1.19.0）：刷脸（推荐）或密码，一个预约一种，之后也能改。
 * 选密码：有住客网上登记通过平台就发码；码在这里显示（部署开关关着时只说“入住前会显示”）。
 * 码不存本机，每次打开都向平台取。
 * 住客 OTP（ISSUE-20261213-2135，1 月；开关 VITE_GUEST_OTP，默认关）：平台说 otp.available 才出「認証アプリ」；
 * 点了先登记（OtpSetup），App 上的 6 位数对了平台才改成 OTP。已登记的改别的方式要再点一次确认（App 里的条目会作废）。
 */
export function DoorMethodCard({
  client,
  initial,
  roomCode,
  timeZone,
  onChange,
  confirmChange,
  onTokenInvalid,
  onPasscode,
  checkin = false,
}: {
  client: ApiClient;
  initial: Method;
  /** 公共入口上要输的房间号＝房间码（契约 1.24.0 起 GuestReservation.areaCode；旧平台没有时用住客链接 ?room=；都没有只说“先输房间号”） */
  roomCode: string | undefined;
  timeZone: string;
  onChange: (m: Method) => void;
  /** 改之前问外面：要先同意（G8b）或先说明撤回（G12）时外面接过去，回 false 这里就不改（1.41.0） */
  confirmChange?: (from: Method, to: Method) => boolean;
  onTokenInvalid: () => void;
  /** 码的状态（发到终端没有、OTP 设好没有）给外面：开门时刻那张卡要用（T20 1517 18:23） */
  onPasscode?: (p: Passcode) => void;
  /** 物件要到店チェックイン（0409）：怎么用码写在「到着したら」那段里，这里只出码和期间，不再出旧的「パスコード」钮那几步 */
  checkin?: boolean;
}) {
  const { t } = useI18n();
  const [method, setMethod] = useState<Method>(initial);
  const [passcode, setPasscode] = useState<Passcode | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<MessageKey | null>(null);
  const [setup, setSetup] = useState(false);
  const [switchTo, setSwitchTo] = useState<Method | null>(null);

  const handle = useCallback(
    (r: Awaited<ReturnType<typeof run<Passcode>>>): boolean => {
      if (r.ok) {
        setPasscode(r.data);
        return true;
      }
      if (TOKEN_INVALID_CODES.has(r.code) || r.status === 401) onTokenInvalid();
      else
        setError(
          r.code === "INVALID_STATUS_TRANSITION"
            ? "guest.door.ended"
            : r.code === "NETWORK_ERROR"
              ? "error.NETWORK_ERROR"
              : "guest.door.error",
        );
      return false;
    },
    [onTokenInvalid],
  );

  const loadPasscode = useCallback(async () => {
    setError(null);
    handle(
      await run<Passcode>(client.GET("/public/guest/reservation/passcode", {})),
    );
  }, [client, handle]);

  useEffect(() => {
    // 已经选了密码的：打开时取一次码（码不存本机）；开了 OTP 开关的也取，看物件有没有 OTP
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (initial !== "FACE" || GUEST_OTP_ENABLED) void loadPasscode();
  }, [initial, loadPasscode]);

  useEffect(() => {
    if (passcode) onPasscode?.(passcode);
  }, [passcode, onPasscode]);

  // 选了密码、码还没送到终端：每 20 秒悄悄再取一次（「1分ほどかかります」；取不到就算了）
  const waiting =
    method === "PASSCODE" && passcode !== null && !passcode.issued;
  useEffect(() => {
    if (!waiting) return;
    const id = window.setInterval(() => {
      void run<Passcode>(
        client.GET("/public/guest/reservation/passcode", {}),
      ).then((r) => {
        if (r.ok) setPasscode(r.data);
      });
    }, 20_000);
    return () => window.clearInterval(id);
  }, [waiting, client]);

  const put = async (m: Exclude<Method, "OTP">) => {
    setBusy(true);
    setError(null);
    setSwitchTo(null);
    const ok = handle(
      await run<Passcode>(
        client.PUT("/public/guest/reservation/door-method", {
          body: { method: m },
        }),
      ),
    );
    setBusy(false);
    if (ok) {
      setMethod(m);
      onChange(m);
    }
  };

  const choose = (m: Method) => {
    if (busy) return;
    setSwitchTo(null);
    if (m === "OTP") {
      // 先登记，对了才改（PUT 不收 OTP）
      if (method !== "OTP") setSetup(true);
      return;
    }
    setSetup(false);
    if (m === method) return;
    if (confirmChange && !confirmChange(method, m)) return;
    if (method === "OTP") setSwitchTo(m);
    else void put(m);
  };

  const otpDone = (p: Passcode) => {
    setPasscode(p);
    setSetup(false);
    setMethod("OTP");
    onChange("OTP");
  };

  const showOtp =
    method === "OTP" ||
    (GUEST_OTP_ENABLED && passcode?.otp?.available === true);
  const options: Method[] = showOtp
    ? ["FACE", "OTP", "PASSCODE"]
    : ["FACE", "PASSCODE"];
  const selected: Method = setup ? "OTP" : method;

  return (
    <section className="door" data-testid="door-method">
      <h2 className="sub-title">{t("guest.door.title")}</h2>
      <p className="muted">{t("guest.door.lead")}</p>
      <div
        className="door-options"
        role="radiogroup"
        aria-label={t("guest.door.title")}
      >
        {options.map((m) => (
          <button
            key={m}
            type="button"
            role="radio"
            aria-checked={selected === m}
            className={selected === m ? "door-option selected" : "door-option"}
            disabled={busy}
            onClick={() => choose(m)}
          >
            <span className="door-option-title">
              {t(`guest.door.${m}` as MessageKey)}
              {m === "FACE" ? (
                <span className="badge">{t("guest.door.recommended")}</span>
              ) : null}
            </span>
            <span className="door-option-desc">
              {t(
                (checkin && m !== "OTP"
                  ? `guest.door.${m}.descCheckin`
                  : `guest.door.${m}.desc`) as MessageKey,
              )}
            </span>
          </button>
        ))}
      </div>
      {error ? (
        <p className="error" role="alert">
          {t(error)}
        </p>
      ) : null}
      {switchTo && switchTo !== "OTP" ? (
        <div className="passcode" role="alert" data-testid="otp-switch">
          <p>{t("guest.otp.switchWarn")}</p>
          <button
            type="button"
            className="primary"
            disabled={busy}
            onClick={() => void put(switchTo)}
          >
            {t("guest.otp.switchYes")}
          </button>{" "}
          <button
            type="button"
            className="link"
            onClick={() => setSwitchTo(null)}
          >
            {t("guest.otp.cancel")}
          </button>
        </div>
      ) : null}
      {setup ? (
        <Suspense fallback={<p className="muted">{t("common.loading")}</p>}>
          <OtpSetup
            client={client}
            onDone={otpDone}
            onCancel={() => setSetup(false)}
            onTokenInvalid={onTokenInvalid}
          />
        </Suspense>
      ) : method === "OTP" ? (
        <OtpPanel
          p={passcode}
          roomCode={roomCode}
          timeZone={timeZone}
          onSetup={() => setSetup(true)}
          steps={!checkin}
        />
      ) : method === "PASSCODE" ? (
        <PasscodePanel
          p={passcode}
          roomCode={roomCode}
          timeZone={timeZone}
          onRefresh={() => void loadPasscode()}
          steps={!checkin}
        />
      ) : null}
    </section>
  );
}

function PasscodePanel({
  p,
  roomCode,
  timeZone,
  onRefresh,
  steps = true,
}: {
  p: Passcode | null;
  roomCode: string | undefined;
  timeZone: string;
  onRefresh: () => void;
  steps?: boolean;
}) {
  const { t, tag } = useI18n();
  if (!p) return <p className="muted">{t("common.loading")}</p>;
  if (!p.displayEnabled)
    return <p className="info-text">{t("guest.passcode.later")}</p>;
  if (!p.issued || !p.code)
    return (
      <p className="info-text">
        {t("guest.passcode.preparing")}{" "}
        <button type="button" className="link" onClick={onRefresh}>
          {t("guest.passcode.refresh")}
        </button>
      </p>
    );
  return (
    <div className="passcode" data-testid="passcode">
      <h4>{t("guest.passcode.title")}</h4>
      {/* 三个一空好读；空的是外边距，复制出来不带空格（T20 验收先改 5） */}
      <p className="passcode-code mono" data-testid="passcode-code">
        <span>{p.code?.slice(0, 3)}</span>
        <span className="passcode-gap">{p.code?.slice(3)}</span>
      </p>
      {p.validFrom && p.validUntil ? (
        <p className="muted">
          <NoWrapParts
            text={t("guest.passcode.valid", {
              from: "\u0001",
              until: "\u0002",
            })}
            parts={{
              "\u0001": formatTimestamp(p.validFrom, tag, timeZone),
              "\u0002": formatTimestamp(p.validUntil, tag, timeZone),
            }}
          />
        </p>
      ) : null}
      {steps ? (
        <ol className="steps">
          <li>
            {t("guest.passcode.step.1")}
            <TerminalButton kind="PASSCODE" />
          </li>
          <li>
            {roomCode
              ? t("guest.passcode.step.entrance", { room: roomCode })
              : t("guest.passcode.step.entranceNoRoom")}
          </li>
          <li>{t("guest.passcode.step.room")}</li>
          <li>{t("guest.done.arrival.3")}</li>
        </ol>
      ) : null}
      <p className="muted small">{t("guest.passcode.keep")}</p>
    </div>
  );
}

function OtpPanel({
  p,
  roomCode,
  timeZone,
  onSetup,
  steps = true,
}: {
  p: Passcode | null;
  roomCode: string | undefined;
  timeZone: string;
  onSetup: () => void;
  steps?: boolean;
}) {
  const { t, tag } = useI18n();
  if (!p) return <p className="muted">{t("common.loading")}</p>;
  if (p.otp?.needsReenroll)
    return (
      <div className="passcode" data-testid="otp-reenroll">
        <p>{t("guest.otp.reenroll")}</p>
        <button type="button" className="primary" onClick={onSetup}>
          {t("guest.otp.title")}
        </button>
      </div>
    );
  if (!p.otp?.enrolled)
    return (
      <p className="info-text">
        <button type="button" className="link" onClick={onSetup}>
          {t("guest.otp.title")}
        </button>
      </p>
    );
  return (
    <div className="passcode" data-testid="otp-enrolled">
      <h4>{t("guest.otp.done")}</h4>
      {p.validUntil ? (
        <p className="muted">
          {t("guest.otp.until", {
            until: formatTimestamp(p.validUntil, tag, timeZone),
          })}
        </p>
      ) : null}
      {steps ? (
        <ol className="steps">
          <li>
            {t("guest.passcode.step.1")}
            <TerminalButton kind="PASSCODE" />
          </li>
          <li>
            {roomCode
              ? t("guest.otp.step.entrance", { room: roomCode })
              : t("guest.otp.step.entranceNoRoom")}
          </li>
          <li>{t("guest.otp.step.room")}</li>
          <li>{t("guest.done.arrival.3")}</li>
        </ol>
      ) : null}
      <p className="muted small">{t("guest.otp.lost")}</p>
    </div>
  );
}

/** 终端按钮上的字（终端平时显示日文，60 秒没人碰就变回日文）：网页上一律画日文原样，不翻译（T20 12/23 16:15） */
export const TERMINAL_LABEL = {
  FACE: "顔で解錠",
  PASSCODE: "パスコード",
  CHECKIN: "チェックイン",
  DOOR: "ドアを開ける",
} as const;
/** 页面不是日文时，终端按钮下面写的意思（终端字 T20 民宿_チェックイン_v0.1 端末/字.json ci.btn、ci.door） */
const TERMINAL_MEANING = {
  FACE: "guest.door.FACE",
  PASSCODE: "guest.door.PASSCODE",
  CHECKIN: "guest.checkin.btn",
  DOOR: "guest.checkin.door",
} as const;

/**
 * 终端上的按钮长什么样（只是图示，不能点）：字是终端上的日文原样；页面不是日文时，下面写意思和「右上角地球换语言」。
 */
export function TerminalButton({
  kind,
  languageNote = true,
}: {
  kind: keyof typeof TERMINAL_LABEL;
  /** 「终端先是日文、右上角换语言」那句：一段里只在第一个钮下面说一次（T20 0409 1/2 14:13 ②） */
  languageNote?: boolean;
}) {
  const { t, lang } = useI18n();
  const jp = TERMINAL_LABEL[kind];
  return (
    <>
      <span
        className={
          kind === "PASSCODE"
            ? "terminal-button dark"
            : kind === "CHECKIN"
              ? "terminal-button outline" // 终端上只有「ドアを開ける」是蓝的（T20 0409 1/2 14:13 ①）
              : "terminal-button"
        }
        role="img"
        aria-label={jp}
        lang="ja"
      >
        {jp}
      </span>
      {lang === "ja" ? null : (
        <span className="terminal-note small">
          {t("guest.terminal.meaning", { meaning: t(TERMINAL_MEANING[kind]) })}
          {languageNote ? <> {t("guest.terminal.language")}</> : null}
        </span>
      )}
    </>
  );
}

/** 把文案里的占位记号换成各自不换行的一段（「12月25日(金) 10:00」不断在中间） */
function NoWrapParts({
  text,
  parts,
}: {
  text: string;
  parts: Record<string, string>;
}) {
  const keys = Object.keys(parts);
  const pieces = text.split(new RegExp(`(${keys.join("|")})`));
  return (
    <>
      {pieces.map((x, i) =>
        keys.includes(x) ? (
          <span key={i} className="nowrap">
            {parts[x]}
          </span>
        ) : (
          x
        ),
      )}
    </>
  );
}
