import type { Schemas } from "../../lib/api";

type Reservation = Schemas["GuestReservation"];
type Guest = Schemas["Guest"];
type Status = Schemas["VerificationStatus"];

const DONE: ReadonlySet<Status> = new Set<Status>(["ONLINE_DONE", "ARRIVED", "MANUALLY_VERIFIED"]);

export function isGuestDone(g: Guest): boolean {
  return DONE.has(g.status);
}

/** 还没定人数或还没同意 → 先做“人数和同意” */
export function needsSetup(r: Reservation): boolean {
  return r.guestCount == null || r.consentRequired === true;
}

/** 全员线上登记完成 */
export function isAllDone(r: Reservation): boolean {
  const count = r.guestCount ?? 0;
  // 完成以后又加了人（「宿泊者を追加する」）：平台的 overallStatus 还没跟上也算没完
  if (count > r.guests.length) return false;
  if (r.overallStatus && DONE.has(r.overallStatus)) return true;
  return count > 0 && r.guests.length >= count && r.guests.every(isGuestDone);
}

/** 住客的格子：代表者排第一，已添加的在前，没添加的是 null */
export function guestSlots(r: Reservation): (Guest | null)[] {
  const sorted = [...r.guests].sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary));
  const count = Math.max(r.guestCount ?? 0, sorted.length);
  return Array.from({ length: count }, (_, i) => sorted[i] ?? null);
}

export function doneCount(r: Reservation): number {
  return r.guests.filter(isGuestDone).length;
}
