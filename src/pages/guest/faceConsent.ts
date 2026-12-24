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

/**
 * 「登记前是刷脸」记在这台手机（这个标签页）上（T20 第四次验收第 1 条）：
 * 开关 GUEST_FACE_CONSENT_REQUIRED 开着时，最后一位登记完的那一刻平台已经把预约改成密码（那时一定没人同意过），
 * 页面只看 FACE 就永远不会问。所以登记过程中看到的是刷脸，就记一笔；完成页看到「密码＋谁都没答过」也照样问。答过一次就清掉。
 * 房东事先选了密码的，登记中看到的就是密码，不记，不会误问。
 */
const intentKey = (reservationId: string) => `fs.guest.faceIntent.${reservationId}`;

export function rememberFaceIntent(reservationId: string, face: boolean): void {
  try {
    if (face) sessionStorage.setItem(intentKey(reservationId), "1");
    else sessionStorage.removeItem(intentKey(reservationId));
  } catch {
    // 无痕模式等存不了：退回到只看 FACE
  }
}

export function hadFaceIntent(reservationId: string): boolean {
  try {
    return sessionStorage.getItem(intentKey(reservationId)) === "1";
  } catch {
    return false;
  }
}

/** 完成页要不要先出 G8b */
export function shouldAskFace(method: string, guests: readonly Guest[], intent: boolean): boolean {
  if (method === "FACE") return !everyoneAgreed(guests);
  // 平台在登记完成时改成了密码：本来想刷脸、还有人没答过、也没有人撤回过 → 照样问。
  // 不能要求「谁都没答过」：同意了刷脸以后又「宿泊者を追加」，新的人登记完平台又改成密码，前面的人答过了（T20 第五次第 1 条）
  return (
    method === "PASSCODE" &&
    intent &&
    guests.some((g) => g.faceConsent == null) &&
    !guests.some((g) => g.faceConsent?.withdrawnAt)
  );
}
