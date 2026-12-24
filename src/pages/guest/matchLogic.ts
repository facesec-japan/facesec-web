import type { ApiResult, Schemas } from "../../lib/api";

type GuestToken = Schemas["GuestToken"];

export type IdMethod = "phone" | "name";

export interface MatchForm {
  checkInDate: string;
  method: IdMethod;
  phoneLast4: string;
  leadGuestName: string;
  confirmationCode: string;
}

export interface MatchContext {
  room?: string;
  linkToken?: string;
}

export type MatchBody = {
  /** 带 linkToken 时可以不带（契约 1.41.0，CR-20261224-0044） */
  checkInDate?: string;
  phoneLast4?: string;
  leadGuestName?: string;
  confirmationCode?: string;
  room?: string;
  linkToken?: string;
};

const ROOM_CODE = /^[A-Za-z0-9]{1,6}$/;

/** 房间链接里的 room：不合法就当没有（整栋）。房间码不区分大小写，平台存大写（契约 1.1.1），这里也转成大写 */
export function parseRoom(v: string | null): string | undefined {
  return v && ROOM_CODE.test(v) ? v.toUpperCase() : undefined;
}

/** 运营方重发的链接带的 t（一次性参数） */
export function parseLinkToken(v: string | null): string | undefined {
  return v && v.length <= 64 && /^[A-Za-z0-9_-]+$/.test(v) ? v : undefined;
}

export function normalizePhone(v: string): string {
  // 全角数字也接受
  return v.replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0)).replace(/\D/g, "");
}

export type FormProblem = "checkInDate" | "phoneLast4" | "leadGuestName" | "confirmationCode";

/** hasLinkToken：房东发的链接（带 t=）不问入住日（契约 1.41.0，CR-20261224-0044） */
export function validateMatch(form: MatchForm, needsCode: boolean, hasLinkToken = false): FormProblem[] {
  const p: FormProblem[] = [];
  if (!hasLinkToken && !/^\d{4}-\d{2}-\d{2}$/.test(form.checkInDate)) p.push("checkInDate");
  if (form.method === "phone" && !/^\d{4}$/.test(normalizePhone(form.phoneLast4))) p.push("phoneLast4");
  if (form.method === "name" && !form.leadGuestName.trim()) p.push("leadGuestName");
  if (needsCode && !form.confirmationCode.trim()) p.push("confirmationCode");
  return p;
}

/**
 * 带 t= 时不问入住日（契约 1.41.0，CR-20261224-0044）要等服务端 platform #463 上 dev。
 * #463 合之前平台照旧要日期（不带回 400），所以先关着：页面照旧问日期（不预填今天）。#463 上了改成 true。
 */
export const LINK_TOKEN_SKIPS_DATE = false;

export function buildMatchBody(form: MatchForm, ctx: MatchContext, needsCode: boolean): MatchBody {
  // 带 t= 的链接页面上不问日期，就不带
  const body: MatchBody = ctx.linkToken && LINK_TOKEN_SKIPS_DATE ? {} : { checkInDate: form.checkInDate };
  if (form.method === "phone") body.phoneLast4 = normalizePhone(form.phoneLast4);
  else body.leadGuestName = form.leadGuestName.trim().slice(0, 60);
  if (needsCode && form.confirmationCode.trim()) body.confirmationCode = form.confirmationCode.trim().slice(0, 64);
  if (ctx.room) body.room = ctx.room;
  if (ctx.linkToken) body.linkToken = ctx.linkToken;
  return body;
}

export type MatchOutcome =
  | { kind: "matched"; token: GuestToken }
  /** 对上了，但令牌已经到期（预约已过退房）：不保存令牌，告诉住客滞在期间已结束 */
  | { kind: "ended" }
  | { kind: "needsCode" }
  | { kind: "notFound" }
  | { kind: "linkLocked" }
  /** 运营者还没同意利用规约（1.41.0 发16）：住客这边没错，等运营者（E9） */
  | { kind: "notOpen" }
  | { kind: "rateLimited"; retryAfterMinutes: number | undefined }
  | { kind: "error"; code: string; params: Record<string, unknown> };

/** 对预约的结果 → 页面要做什么（契约 1.1.1 matchReservation） */
export function interpretMatch(res: ApiResult<GuestToken>, now = Date.now()): MatchOutcome {
  if (res.ok) {
    // 平台对已过退房的预约也发令牌（到期时刻 = 退房时刻），拿着它取预约会 401；在这里先拦下，免得页面一闪又回到输入框
    const exp = Date.parse(res.data.expiresAt);
    if (Number.isFinite(exp) && exp <= now) return { kind: "ended" };
    return { kind: "matched", token: res.data };
  }
  switch (res.code) {
    case "GUEST_MATCH_NEEDS_CODE":
      return { kind: "needsCode" };
    case "GUEST_MATCH_NOT_FOUND":
      return { kind: "notFound" };
    case "GUEST_LINK_LOCKED":
      return { kind: "linkLocked" };
    case "TERMS_VERSION_MISMATCH":
      return { kind: "notOpen" };
    case "GUEST_MATCH_LOCKED":
    case "RATE_LIMITED": {
      const s = Number(res.params.retryAfterSeconds);
      return { kind: "rateLimited", retryAfterMinutes: Number.isFinite(s) && s > 0 ? Math.ceil(s / 60) : undefined };
    }
    default:
      return { kind: "error", code: res.code, params: res.params };
  }
}
