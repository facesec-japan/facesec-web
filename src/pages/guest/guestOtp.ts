import { run, type ApiClient, type ApiResult, type Schemas } from "../../lib/api";

/**
 * 住客 OTP 开门（ISSUE-20261213-2135、1749；设计 住客OTP开门_设计_v0.2 第 1、4 节）。
 * **契约里还没有**：T4 排在 1/7–1/14 做后端，下面的形状是 T7 的提案（写在 1749），T1 进契约后换成 Schemas、删掉这里的类型。
 *
 * - `GuestPasscode.otp`：`{ available, enrolled }`。available=false（物件没开、或 G1/G2 复测前，T11 12/12 ②）页面就不出这一项。
 * - `POST /public/guest/reservation/otp/enroll` → `{ otpauthUri }`：每次生成新的待确认密钥（盖掉没确认的），**URI 只在这里返回一次**，没有 GET。
 * - `POST /public/guest/reservation/otp/confirm` `{ code }`：对了平台才把预约改成 OTP、推给终端（原来的码作废）；回 GuestPasscode。
 *   错：422 OTP_CODE_MISMATCH；没 enroll：409 OTP_NOT_STARTED；同一个待确认密钥错 5 次：429 RATE_LIMITED（要重新 enroll）。
 * - 中途不做完，原来的开门方式不变（不先 PUT door-method）。改回刷脸／固定码照旧 PUT door-method，平台作废 OTP。
 *
 * 前端开关 VITE_GUEST_OTP=1 才看 otp.available；默认关，页面和现在一样（12/28 封版规矩：1 月功能带开关）。
 */
export const GUEST_OTP_ENABLED = import.meta.env.VITE_GUEST_OTP === "1";

export type DoorMethod = Schemas["DoorMethod"] | "OTP";
export type GuestOtpState = { available: boolean; enrolled: boolean };
export type Passcode = Omit<Schemas["GuestPasscode"], "doorMethod"> & { doorMethod: DoorMethod; otp?: GuestOtpState | null };
export type OtpEnrollment = { otpauthUri: string };

type Loose = { POST: (path: string, init: { body?: unknown }) => Promise<{ data?: unknown; error?: unknown; response: Response }> };
const loose = (c: ApiClient) => c as unknown as Loose;

export const enrollOtp = (client: ApiClient): Promise<ApiResult<OtpEnrollment>> =>
  run(loose(client).POST("/public/guest/reservation/otp/enroll", {}) as Promise<{ data?: OtpEnrollment; error?: unknown; response: Response }>);

export const confirmOtp = (client: ApiClient, code: string): Promise<ApiResult<Passcode>> =>
  run(loose(client).POST("/public/guest/reservation/otp/confirm", { body: { code } }) as Promise<{ data?: Passcode; error?: unknown; response: Response }>);

/** otpauth URI 里的密钥（手输用），4 个一组；不是 otpauth://totp/ 或没有 secret 回 null */
export function setupKey(uri: string): string | null {
  if (!uri.startsWith("otpauth://totp/")) return null;
  let secret: string | null;
  try {
    secret = new URL(uri).searchParams.get("secret");
  } catch {
    return null;
  }
  if (!secret || !/^[A-Z2-7]+=*$/i.test(secret)) return null;
  return secret
    .replace(/=+$/, "")
    .toUpperCase()
    .replace(/(.{4})(?=.)/g, "$1 ");
}

/** 输入框里的 6 位数：全角数字、空格、横线都收 */
export function normalizeOtp(s: string): string {
  return s.replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0)).replace(/[\s-]/g, "");
}
