import { readJson, remove, writeJson } from "../../lib/storage";

/**
 * 同一个住客连续几次“证件读不出”（识别回 DOCUMENT_UNREADABLE，或比对时证件上没找到人脸）后，
 * 不再让住客重拍，改成“请联系运营方”，由运营方手动确认放行（T4：ISSUE-20261130-1810，manual-verify）。
 * 次数存在手机上，关掉页面再进来也算数；读出来一次就清零。
 */
export const UNREADABLE_LIMIT = 2;

const key = (guestId: string) => `fs.guest.unreadable.${guestId}`;

export function unreadableCount(guestId: string): number {
  const n = readJson<number>(key(guestId));
  return typeof n === "number" && n > 0 ? n : 0;
}

/** 记一次，返回累计次数 */
export function addUnreadable(guestId: string): number {
  const n = unreadableCount(guestId) + 1;
  writeJson(key(guestId), n);
  return n;
}

export function resetUnreadable(guestId: string): void {
  remove(key(guestId));
}
