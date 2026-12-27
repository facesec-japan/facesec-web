/** 某个时区“今天”的日期（YYYY-MM-DD） */
export function todayIn(timeZone: string, now: Date = new Date()): string {
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  } catch {
    return new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  }
}

/** YYYY-MM-DD 加减天数 */
export function addDays(date: string, days: number): string {
  const [y, m, d] = date.split("-").map(Number);
  const t = new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1) + days * 86_400_000);
  return t.toISOString().slice(0, 10);
}

export function isLocalDate(v: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const [y, m, d] = v.split("-").map(Number);
  const t = new Date(Date.UTC(y!, m! - 1, d!));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m! - 1 && t.getUTCDate() === d;
}

/** 按页面语言显示日期（带星期），日期本身不换时区 */
export function formatLocalDate(date: string, langTag: string): string {
  if (!isLocalDate(date)) return date;
  const [y, m, d] = date.split("-").map(Number);
  return new Intl.DateTimeFormat(langTag, { year: "numeric", month: "short", day: "numeric", weekday: "short", timeZone: "UTC" }).format(
    new Date(Date.UTC(y!, m! - 1, d!, 12)),
  );
}

/** 时刻（ISO 8601）按物件时区显示 */
export function formatTimestamp(ts: string, langTag: string, timeZone?: string): string {
  const t = new Date(ts);
  if (Number.isNaN(t.getTime())) return ts;
  try {
    return new Intl.DateTimeFormat(langTag, { month: "short", day: "numeric", weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone }).format(t);
  } catch {
    return t.toLocaleString(langTag);
  }
}

/** HH:mm[:ss] → HH:mm */
export function formatLocalTime(time: string | undefined): string {
  return time ? time.slice(0, 5) : "";
}

/** 时刻按物件时区显示，不带星期（「1月15日 15:00」；T20 1517 B3 的开门时刻） */
export function formatDateTime(ts: string, langTag: string, timeZone?: string): string {
  const t = new Date(ts);
  if (Number.isNaN(t.getTime())) return ts;
  try {
    return new Intl.DateTimeFormat(langTag, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone }).format(t);
  } catch {
    return t.toLocaleString(langTag);
  }
}
