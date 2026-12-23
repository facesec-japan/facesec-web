import { run, type ApiClient, type ApiResult, type Schemas } from "../../lib/api";

/**
 * 住客 OTP 开门（ISSUE-20261213-2135、1749；契约 **1.34.0**，CR-20261222-1212，T1 #353）。
 *
 * - `GuestPasscode.otp`：`{ available, enrolled, needsReenroll }`。available=false（物件没开、或住客页显示密码的开关关着＝G1/G2 复测前）页面就不出这一项。
 *   needsReenroll：换了、加了终端，平台已经没有密钥可推 → true，页面请住客重新登记（这时 enroll 不回 409）。
 * - `POST /public/guest/reservation/otp/enroll` → `{ otpauthUri }`：每次生成新的待确认密钥（盖掉没确认的），**URI 只在这里返回一次**，没有 GET。
 *   待确认密钥 10 分钟没 confirm 就作废；每笔预约 1 小时最多 10 次，超了 429 RATE_LIMITED；已登记 409 OTP_ALREADY_ENROLLED；没开 422 OTP_NOT_AVAILABLE。
 * - `POST /public/guest/reservation/otp/confirm` `{ code }`：对了平台才把预约改成 OTP、推给终端（原来的码作废）；回 GuestPasscode。
 *   错：422 OTP_CODE_MISMATCH；没 enroll 或待确认的已过 10 分钟：409 OTP_NOT_STARTED；同一个待确认密钥错 5 次：429 RATE_LIMITED（要重新 enroll）。
 * - 中途不做完，原来的开门方式不变（不先 PUT door-method）。改回刷脸／固定码照旧 PUT door-method，平台作废 OTP。
 *
 * 前端开关 VITE_GUEST_OTP=1 才看 otp.available；默认关，页面和现在一样（平台那边还有 GUEST_OTP_ENABLED，关着时 available=false）。
 */
export const GUEST_OTP_ENABLED = import.meta.env.VITE_GUEST_OTP === "1";

export type DoorMethod = Schemas["DoorMethod"];
export type GuestOtpState = Schemas["GuestOtpState"];
export type Passcode = Schemas["GuestPasscode"];
export type OtpEnrollment = Schemas["GuestOtpEnrollment"];

export const enrollOtp = (client: ApiClient): Promise<ApiResult<OtpEnrollment>> =>
  run<OtpEnrollment>(client.POST("/public/guest/reservation/otp/enroll", {}));

export const confirmOtp = (client: ApiClient, code: string): Promise<ApiResult<Passcode>> =>
  run<Passcode>(client.POST("/public/guest/reservation/otp/confirm", { body: { code } }));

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
