import type { Schemas } from "../../lib/api";

type Guest = Schemas["Guest"];

/**
 * 刷脸同意书（G8b）的版本＝平台 GUEST_FACE_CONSENT_VERSION（CR-20261224-0047：先 1.0）。
 * 同意书的字在页面里（i18n 的 guest.faceConsent.*），字改了这里一起升；平台说 CONSENT_REQUIRED 时页面提示重新打开。
 */
export const FACE_CONSENT_VERSION = "1.0";

/** 同意过、没撤回 */
export function hasFaceConsent(g: Guest): boolean {
  return !!g.faceConsent && !g.faceConsent.withdrawnAt;
}

/**
 * 上线这一版：全员同意才算刷脸，有一个没同意整间用密码（CR-20261224-0047 第 4 节；每人分开是发12）。
 * guests：登记完了的人（还没登记的不在这里问）。
 */
export function everyoneAgreed(guests: readonly Guest[]): boolean {
  return guests.length > 0 && guests.every(hasFaceConsent);
}

/** 改成密码时要撤回的人（G12：每位同意过的人都送 consent:false） */
export function consentedGuests(guests: readonly Guest[]): Guest[] {
  return guests.filter(hasFaceConsent);
}

/** 「A、B」「A, B」「A和B」：按页面语言把名字连起来 */
export function joinNames(names: readonly string[], tag: string): string {
  try {
    return new Intl.ListFormat(tag, { style: "long", type: "conjunction" }).format(names);
  } catch {
    return names.join(", ");
  }
}
