import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import { run, type ApiClient } from "../../lib/api";
import { formatTimestamp } from "../../lib/dates";
import { useI18n, type MessageKey } from "../../i18n";
import { TOKEN_INVALID_CODES } from "./session";
import { GUEST_OTP_ENABLED, type DoorMethod as Method, type Passcode } from "./guestOtp";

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
  onTokenInvalid,
}: {
  client: ApiClient;
  initial: Method;
  /** 公共入口上要输的房间号＝房间码（契约 1.24.0 起 GuestReservation.areaCode；旧平台没有时用住客链接 ?room=；都没有只说“先输房间号”） */
  roomCode: string | undefined;
  timeZone: string;
  onChange: (m: Method) => void;
  onTokenInvalid: () => void;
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
      else setError(r.code === "INVALID_STATUS_TRANSITION" ? "guest.door.ended" : "guest.door.error");
      return false;
    },
    [onTokenInvalid],
  );

  const loadPasscode = useCallback(async () => {
    setError(null);
    handle(await run<Passcode>(client.GET("/public/guest/reservation/passcode", {})));
  }, [client, handle]);

  useEffect(() => {
    // 已经选了密码的：打开时取一次码（码不存本机）；开了 OTP 开关的也取，看物件有没有 OTP
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (initial !== "FACE" || GUEST_OTP_ENABLED) void loadPasscode();
  }, [initial, loadPasscode]);

  const put = async (m: Exclude<Method, "OTP">) => {
    setBusy(true);
    setError(null);
    setSwitchTo(null);
    const ok = handle(await run<Passcode>(client.PUT("/public/guest/reservation/door-method", { body: { method: m } })));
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
    if (method === "OTP") setSwitchTo(m);
    else void put(m);
  };

  const otpDone = (p: Passcode) => {
    setPasscode(p);
    setSetup(false);
    setMethod("OTP");
    onChange("OTP");
  };

  const showOtp = method === "OTP" || (GUEST_OTP_ENABLED && passcode?.otp?.available === true);
  const options: Method[] = showOtp ? ["FACE", "OTP", "PASSCODE"] : ["FACE", "PASSCODE"];
  const selected: Method = setup ? "OTP" : method;

  return (
    <section className="door" data-testid="door-method">
      <h3>{t("guest.door.title")}</h3>
      <p className="muted">{t("guest.door.lead")}</p>
      <div className="door-options" role="radiogroup" aria-label={t("guest.door.title")}>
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
              {m === "FACE" ? <span className="badge">{t("guest.door.recommended")}</span> : null}
            </span>
            <span className="door-option-desc">{t(`guest.door.${m}.desc` as MessageKey)}</span>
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
          <button type="button" className="primary" disabled={busy} onClick={() => void put(switchTo)}>
            {t("guest.otp.switchYes")}
          </button>{" "}
          <button type="button" className="link" onClick={() => setSwitchTo(null)}>
            {t("guest.otp.cancel")}
          </button>
        </div>
      ) : null}
      {setup ? (
        <Suspense fallback={<p className="muted">{t("common.loading")}</p>}>
          <OtpSetup client={client} onDone={otpDone} onCancel={() => setSetup(false)} onTokenInvalid={onTokenInvalid} />
        </Suspense>
      ) : method === "OTP" ? (
        <OtpPanel p={passcode} roomCode={roomCode} timeZone={timeZone} onSetup={() => setSetup(true)} />
      ) : method === "PASSCODE" ? (
        <PasscodePanel p={passcode} roomCode={roomCode} timeZone={timeZone} onRefresh={() => void loadPasscode()} />
      ) : null}
    </section>
  );
}

function PasscodePanel({ p, roomCode, timeZone, onRefresh }: { p: Passcode | null; roomCode: string | undefined; timeZone: string; onRefresh: () => void }) {
  const { t, tag } = useI18n();
  if (!p) return <p className="muted">{t("common.loading")}</p>;
  if (!p.displayEnabled) return <p className="info-text">{t("guest.passcode.later")}</p>;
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
      <p className="passcode-code mono" data-testid="passcode-code">
        {p.code}
      </p>
      {p.validFrom && p.validUntil ? (
        <p className="muted">{t("guest.passcode.valid", { from: formatTimestamp(p.validFrom, tag, timeZone), until: formatTimestamp(p.validUntil, tag, timeZone) })}</p>
      ) : null}
      <ol className="steps">
        <li>
          {t("guest.passcode.step.1")}
          <TerminalButton label={t("guest.door.PASSCODE")} dark />
        </li>
        <li>{roomCode ? t("guest.passcode.step.entrance", { room: roomCode }) : t("guest.passcode.step.entranceNoRoom")}</li>
        <li>{t("guest.passcode.step.room")}</li>
        <li>{t("guest.done.arrival.3")}</li>
      </ol>
      <p className="muted small">{t("guest.passcode.keep")}</p>
    </div>
  );
}

/** 终端上的按钮长什么样（只是图示，不能点）：字和终端按钮一字不差（设计规范第 7 节） */
export function TerminalButton({ label, dark = false }: { label: string; dark?: boolean }) {
  return (
    <span className={dark ? "terminal-button dark" : "terminal-button"} role="img" aria-label={label}>
      {label}
    </span>
  );
}

function OtpPanel({ p, roomCode, timeZone, onSetup }: { p: Passcode | null; roomCode: string | undefined; timeZone: string; onSetup: () => void }) {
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
      {p.validUntil ? <p className="muted">{t("guest.otp.until", { until: formatTimestamp(p.validUntil, tag, timeZone) })}</p> : null}
      <ol className="steps">
        <li>
          {t("guest.passcode.step.1")}
          <TerminalButton label={t("guest.door.PASSCODE")} dark />
        </li>
        <li>{roomCode ? t("guest.otp.step.entrance", { room: roomCode }) : t("guest.otp.step.entranceNoRoom")}</li>
        <li>{t("guest.otp.step.room")}</li>
        <li>{t("guest.done.arrival.3")}</li>
      </ol>
      <p className="muted small">{t("guest.otp.lost")}</p>
    </div>
  );
}
