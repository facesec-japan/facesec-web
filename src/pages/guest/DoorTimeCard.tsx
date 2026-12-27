import { useEffect, useState } from "react";
import { useI18n } from "../../i18n";
import { formatDateTime } from "../../lib/dates";
import type { Schemas } from "../../lib/api";

export type DoorTime = { kind: "before"; at: string } | { kind: "early" } | { kind: "open"; until: string } | null;

/**
 * 住客的门从几点能开（契约 1.75.0 `doorOpensAt`，CR-20261227-1550；ISSUE-1517：民宿不再提前开门）。
 * - 还没到：before（doorOpensAt）
 * - 房东按了「今から入れるようにする」、还没到入住时刻：early
 * - 到了入住时刻：open（到 endAt）
 * - 退房以后、旧平台没有 doorOpensAt：不出
 */
export function doorTimeOf(r: Pick<Schemas["GuestReservation"], "doorOpensAt" | "startAt" | "endAt">, now: number): DoorTime {
  if (!r.doorOpensAt) return null;
  const opens = Date.parse(r.doorOpensAt);
  const start = r.startAt ? Date.parse(r.startAt) : opens;
  const end = r.endAt ? Date.parse(r.endAt) : NaN;
  if (Number.isNaN(opens)) return null;
  if (!Number.isNaN(end) && now >= end) return null;
  if (now < opens) return { kind: "before", at: r.doorOpensAt };
  if (opens < start && now < start) return { kind: "early" };
  return r.endAt ? { kind: "open", until: r.endAt } : { kind: "early" };
}

/** 房东按了以后，住客这一页一分钟内自己变（T20 1517 B3）：还没到时刻时每分钟悄悄取一次预约 */
export const DOOR_TIME_POLL_MS = 60_000;

/**
 * G9b（T20 民宿_老板1227下午三件 B3，画板 3f）：完成页「N名とも登録済み」下面，门从几点能开。
 * 还没到：时刻＋「早く着きそうなときは…」＋打电话；房东按了：绿底「今からドアを開けられます」；到了：绿底「ドアを開けられます」到退房。
 */
export function DoorTimeCard({
  reservation,
  timeZone,
  phone,
  onPoll,
}: {
  reservation: Schemas["GuestReservation"];
  timeZone: string;
  phone: string | null;
  /** 悄悄重取预约（取不到就算了） */
  onPoll: () => void;
}) {
  const { t, tag } = useI18n();
  const [now, setNow] = useState(() => Date.now());
  const state = doorTimeOf(reservation, now);
  const before = state?.kind === "before";

  // 到了时刻自己变：每 30 秒看一次钟
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(id);
  }, []);
  // 还没到时刻：每分钟取一次，房东按了「今から入れるようにする」就看得到
  useEffect(() => {
    if (!before) return;
    const id = window.setInterval(() => {
      onPoll();
      setNow(Date.now());
    }, DOOR_TIME_POLL_MS);
    return () => window.clearInterval(id);
  }, [before, onPoll]);

  if (!state) return null;
  if (state.kind === "before") {
    return (
      <div className="door-time" data-testid="door-time" data-state="before">
        <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="12" cy="12" r="9" />
          <path d="M12 7v5l3 2" />
        </svg>
        <div>
          <strong>{t("guest.doorTime.before.title", { at: formatDateTime(state.at, tag, timeZone) })}</strong>
          <p>{t("guest.doorTime.before.body")}</p>
          {phone ? (
            <a className="button-like secondary door-time-call" href={`tel:${phone.replace(/[^0-9+]/g, "")}`}>
              {t("guest.doorTime.call")}
            </a>
          ) : null}
        </div>
      </div>
    );
  }
  return (
    <div className="door-time open" data-testid="door-time" data-state={state.kind}>
      <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M10 21H2" />
        <path d="M10 3H7a2 2 0 0 0-2 2v16" />
        <path d="M14 12h.01" />
        <path d="M19 21V5a2 2 0 0 0-1.675-1.974l-6.163-1.013A1 1 0 0 0 10 3v18a1 1 0 0 0 1.124.992z" />
        <path d="M22 21h-3" />
      </svg>
      <div>
        <strong>{t(state.kind === "early" ? "guest.doorTime.early.title" : "guest.doorTime.open.title")}</strong>
        <p>{state.kind === "early" ? t("guest.doorTime.early.body") : t("guest.doorTime.open.body", { until: formatDateTime(state.until, tag, timeZone) })}</p>
      </div>
    </div>
  );
}
