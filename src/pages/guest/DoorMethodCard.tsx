import { useCallback, useEffect, useState } from "react";
import { run, type ApiClient, type Schemas } from "../../lib/api";
import { formatTimestamp } from "../../lib/dates";
import { useI18n, type MessageKey } from "../../i18n";
import { TOKEN_INVALID_CODES } from "./session";

type Method = Schemas["DoorMethod"];
/** 这张卡上能选的（OTP 只能经 otp/confirm 变过去，契约 1.34.0） */
type Choice = Exclude<Method, "OTP">;
type Passcode = Schemas["GuestPasscode"];

/**
 * 开门方式（ISSUE-20261216-1045 住3、住5；契约 1.19.0）：刷脸（推荐）或密码，一个预约一种，之后也能改。
 * 选密码：有住客网上登记通过平台就发码；码在这里显示（部署开关关着时只说“入住前会显示”）。
 * 码不存本机，每次打开都向平台取。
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
    // 已经选了密码的：打开时取一次码（码不存本机）
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (initial === "PASSCODE") void loadPasscode();
  }, [initial, loadPasscode]);

  const choose = async (m: Choice) => {
    if (m === method || busy) return;
    setBusy(true);
    setError(null);
    const ok = handle(await run<Passcode>(client.PUT("/public/guest/reservation/door-method", { body: { method: m } })));
    setBusy(false);
    if (ok) {
      setMethod(m);
      onChange(m);
    }
  };

  return (
    <section className="door" data-testid="door-method">
      <h3>{t("guest.door.title")}</h3>
      <p className="muted">{t("guest.door.lead")}</p>
      <div className="door-options" role="radiogroup" aria-label={t("guest.door.title")}>
        {(["FACE", "PASSCODE"] as const).map((m) => (
          <button
            key={m}
            type="button"
            role="radio"
            aria-checked={method === m}
            className={method === m ? "door-option selected" : "door-option"}
            disabled={busy}
            onClick={() => void choose(m)}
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
      {method === "PASSCODE" ? <PasscodePanel p={passcode} roomCode={roomCode} timeZone={timeZone} onRefresh={() => void loadPasscode()} /> : null}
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
