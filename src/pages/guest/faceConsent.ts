import type { Schemas } from "../../lib/api";

type Guest = Schemas["Guest"];

/**
 * 刷脸同意书（G8b）的版本＝平台 GUEST_FACE_CONSENT_VERSION（CR-20261224-0047：先 1.0）。
 * 同意书的字在页面里（i18n 的 guest.faceConsent.*），字改了这里一起升；平台说 CONSENT_REQUIRED 时页面提示重新打开。
 */
export const FACE_CONSENT_VERSION = "1.0";

/** 这边有字的版本（1.0＝「顔で解錠」，1.1＝「顔でチェックイン・解錠」）。平台要别的版本时不送：送的版本要和画面上的字是同一份（T11-M 0409 13:05） */
export const KNOWN_FACE_VERSIONS: readonly string[] = ["1.0", "1.1"];

/** 这笔预约要的刷脸同意版本（契约 1.98.0 faceConsentVersion：OFF＝1.0；ONE、EACH＝1.1「顔でチェックイン」）。旧服务端不带＝1.0 */
export function requiredFaceVersion(r: { faceConsentVersion?: string | null }): string {
  return r.faceConsentVersion || FACE_CONSENT_VERSION;
}

/**
 * 只同意过旧版（1.0）、物件现在要 1.1 的人：照旧能刷脸开门，不能拿来刷脸チェックイン（T11-M 0409 04:46）。
 * 完成页出一行请他再同意，或者改成密码。
 */
export function outdatedFaceConsent(g: Guest, required: string): boolean {
  // 只问这台手机登记的人（别的手机登记的没有名字，送了平台也不收；T11-M 13:05）
  return registeredHere(g) && hasFaceConsent(g) && required !== FACE_CONSENT_VERSION && g.faceConsent!.version !== required;
}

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

/** 这台手机（这个会话）登记的人：平台只把姓名回给登记的那个会话（T4 #131） */
export function registeredHere(g: Guest): boolean {
  return !!g.fields && "fullName" in g.fields;
}

/**
 * 完成页多人版 G8b 要问谁（T20 第八次第 2 条）：只问**这台手机登记的、还没答的人**，不替别的手机登记的人勾。
 * 刷脸：这些人没答就问。密码：本来想刷脸、别人都同意了、没人撤回过才问（他答了全员就齐了，再改回刷脸）；
 * 别人选了密码（或者还没答）就不问——反正整间是密码。
 */
export function askableGuests(method: string, guests: readonly Guest[], intent: boolean, isMine: (g: Guest) => boolean = registeredHere): Guest[] {
  const open = guests.filter((g) => isMine(g) && g.faceConsent == null);
  if (open.length === 0) return [];
  if (method === "FACE") return open;
  const others = guests.filter((g) => !open.includes(g));
  if (method === "PASSCODE" && intent && others.every(hasFaceConsent) && !guests.some((g) => g.faceConsent?.withdrawnAt)) return open;
  return [];
}
