import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { encode } from "uqr";
import type { ApiClient } from "../../lib/api";
import { useI18n, type MessageKey } from "../../i18n";
import { TOKEN_INVALID_CODES } from "./session";
import { confirmOtp, enrollOtp, normalizeOtp, setupKey, type Passcode } from "./guestOtp";

/**
 * 认证 App 登记（住客 OTP，ISSUE-20261213-2135；契约 1.34.0，见 guestOtp.ts）。按需加载，二维码库不进首屏。
 * - otpauth URI 只在这个组件的状态里：不进页面地址、localStorage／sessionStorage，不记日志、不上报；二维码在本机画（不发给外部服务）。
 *   「このスマホのアプリに追加」是按钮，按下才跳转（不常驻 <a href>）；离开这一步、登记完就丢掉（T11 12/20 18:02 ①③）。
 * - 住客多半就是用这台手机看页面，扫不了自己的屏幕：先给「このスマホのアプリに追加」（otpauth: 链接），
 *   二维码给同住的人或另一台手机扫，扫不了的手输密钥。
 * - 输一次 App 上的 6 位数，对了平台才把预约改成 OTP；中途关掉，原来的开门方式不变。
 */
export default function OtpSetup({
  client,
  onDone,
  onCancel,
  onTokenInvalid,
}: {
  client: ApiClient;
  onDone: (p: Passcode) => void;
  onCancel: () => void;
  onTokenInvalid: () => void;
}) {
  const { t } = useI18n();
  const [uri, setUri] = useState<string | null>(null);
  const [notice, setNotice] = useState<"renewed" | "expired" | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<MessageKey | null>(null);
  const [copied, setCopied] = useState(false);
  const started = useRef(false);

  const fail = useCallback(
    (r: { status: number; code: string }, fallback: MessageKey) => {
      if (TOKEN_INVALID_CODES.has(r.code) || r.status === 401) onTokenInvalid();
      else if (r.code === "INVALID_STATUS_TRANSITION") setError("guest.door.ended");
      else setError(fallback);
    },
    [onTokenInvalid],
  );

  const enroll = useCallback(
    async (again: "renewed" | "expired" | null) => {
      setBusy(true);
      setError(null);
      setCode("");
      setCopied(false);
      const r = await enrollOtp(client);
      setBusy(false);
      if (r.ok) {
        setUri(r.data.otpauthUri);
        setNotice(again);
      } else {
        setUri(null);
        // 每笔预约 1 小时最多 10 次（T4 12/14）
        fail(r, r.code === "RATE_LIMITED" || r.status === 429 ? "guest.otp.enrollLimit" : "guest.otp.error");
      }
    },
    [client, fail],
  );

  useEffect(() => {
    // 打开时生成一次（开发模式的 StrictMode 会跑两次 effect，用 ref 挡住）
    if (started.current) return;
    started.current = true;
    void enroll(null);
  }, [enroll]);

  const qr = useMemo(() => {
    if (!uri) return null;
    const r = encode(uri, { ecc: "M", border: 2 });
    let d = "";
    r.data.forEach((row, y) =>
      row.forEach((dark, x) => {
        if (dark) d += `M${x} ${y}h1v1h-1z`;
      }),
    );
    return { size: r.size, d };
  }, [uri]);
  const key = uri ? setupKey(uri) : null;
  const digits = normalizeOtp(code);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy || !/^\d{6}$/.test(digits)) return;
    setBusy(true);
    setError(null);
    const r = await confirmOtp(client, digits);
    setBusy(false);
    if (r.ok) {
      setUri(null); // 登记完就丢掉
      onDone(r.data);
      return;
    }
    if (r.code === "OTP_CODE_MISMATCH") setError("guest.otp.mismatch");
    else if (r.code === "RATE_LIMITED" || r.status === 429) setError("guest.otp.tooMany");
    else if (r.code === "OTP_NOT_STARTED") void enroll("expired"); // 待确认的过了 10 分钟
    else fail(r, "guest.otp.error");
  };

  const copy = async () => {
    if (!key) return;
    try {
      await navigator.clipboard.writeText(key.replace(/ /g, ""));
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="passcode otp-setup" data-testid="otp-setup">
      <h4>{t("guest.otp.title")}</h4>
      <p>{t("guest.otp.lead")}</p>
      {uri && qr ? (
        <>
          {notice ? <p className="info-text">{t(notice === "expired" ? "guest.otp.expired" : "guest.otp.renewed")}</p> : null}
          <button
            type="button"
            className="primary otp-add"
            data-testid="otp-link"
            onClick={() => {
              // 手机系统把 otpauth: 交给本机的验证器 App，不经网络（T11 12/20 18:02）
              window.location.href = uri;
            }}
          >
            {t("guest.otp.addOnThisPhone")}
          </button>
          <p className="muted small">{t("guest.otp.scan")}</p>
          <svg
            className="otp-qr"
            viewBox={`0 0 ${qr.size} ${qr.size}`}
            role="img"
            aria-label={t("guest.otp.qrAlt")}
            shapeRendering="crispEdges"
            data-testid="otp-qr"
          >
            <rect width={qr.size} height={qr.size} fill="#fff" />
            <path d={qr.d} fill="#000" />
          </svg>
          {key ? (
            <>
              <p className="muted small">{t("guest.otp.key")}</p>
              <p className="otp-key mono" data-testid="otp-key">
                <span data-testid="otp-key-text">{key}</span>{" "}
                <button type="button" className="link small" onClick={() => void copy()}>
                  {t(copied ? "guest.otp.copied" : "guest.otp.copy")}
                </button>
              </p>
            </>
          ) : null}
          <p className="info-text">{t("guest.otp.once")}</p>
          <form className="otp-confirm" onSubmit={(e) => void submit(e)}>
            <label>
              {t("guest.otp.code")}
              <input
                value={code}
                onChange={(e) => setCode(e.target.value)}
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={8}
                className="mono"
                data-testid="otp-code"
              />
            </label>
            <button type="submit" className="primary" disabled={busy || digits.length !== 6}>
              {t("guest.otp.confirm")}
            </button>
          </form>
        </>
      ) : !error ? (
        <p className="muted">{t("common.loading")}</p>
      ) : null}
      {error ? (
        <p className="error" role="alert">
          {t(error)}
        </p>
      ) : null}
      <div className="otp-actions">
        {uri || error === "guest.otp.tooMany" || error === "guest.otp.error" ? (
          <button type="button" className="link" disabled={busy} onClick={() => void enroll("renewed")}>
            {t("guest.otp.again")}
          </button>
        ) : null}
        <button type="button" className="link" onClick={onCancel}>
          {t("guest.otp.cancel")}
        </button>
      </div>
    </div>
  );
}
