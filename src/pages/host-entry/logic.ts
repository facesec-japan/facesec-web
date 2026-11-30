import { isLocalDate } from "../../lib/dates";
import { normalizePhone } from "../guest/matchLogic";

/** 选“整栋”时 areaId 的值（下拉框里用） */
export const WHOLE = "__whole__";

export interface EntryForm {
  propertyCode: string;
  areaId: string; // 房间的 areaId，或 WHOLE
  checkInDate: string;
  checkOutDate: string;
  phoneLast4: string;
  leadGuestName: string;
  guestCount: string;
}

export type EntryProblem = "propertyCode" | "areaId" | "checkInDate" | "checkOutDate" | "identity" | "phoneLast4" | "guestCount";

export function validateEntry(f: EntryForm): EntryProblem[] {
  const p: EntryProblem[] = [];
  if (!/^[0-9]{2}$/.test(f.propertyCode)) p.push("propertyCode");
  if (!f.areaId) p.push("areaId");
  if (!isLocalDate(f.checkInDate)) p.push("checkInDate");
  if (!isLocalDate(f.checkOutDate) || (isLocalDate(f.checkInDate) && f.checkOutDate <= f.checkInDate)) p.push("checkOutDate");
  const phone = normalizePhone(f.phoneLast4);
  if (!phone && !f.leadGuestName.trim()) p.push("identity");
  if (phone && !/^\d{4}$/.test(phone)) p.push("phoneLast4");
  if (f.guestCount && !(Number.isInteger(Number(f.guestCount)) && Number(f.guestCount) >= 1 && Number(f.guestCount) <= 50)) p.push("guestCount");
  return p;
}

export interface EntryBody {
  propertyCode: string;
  areaId?: string | null;
  checkInDate: string;
  checkOutDate: string;
  phoneLast4?: string;
  leadGuestName?: string;
  guestCount?: number;
}

export function toEntryBody(f: EntryForm): EntryBody {
  const body: EntryBody = {
    propertyCode: f.propertyCode,
    areaId: f.areaId === WHOLE ? null : f.areaId,
    checkInDate: f.checkInDate,
    checkOutDate: f.checkOutDate,
  };
  const phone = normalizePhone(f.phoneLast4);
  if (phone) body.phoneLast4 = phone;
  if (f.leadGuestName.trim()) body.leadGuestName = f.leadGuestName.trim().slice(0, 60);
  if (f.guestCount) body.guestCount = Number(f.guestCount);
  return body;
}
