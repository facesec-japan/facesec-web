import { useI18n, type MessageKey } from "../../i18n";
import { formatTimestamp } from "../../lib/dates";
import type { Schemas } from "../../lib/api";

/** 契约 1.68.0（CR-20261226-2050）：GET /public/guest/reservation → remoteUnlocks[]。旧平台不带这一栏 */
export type RemoteUnlock = NonNullable<Schemas["GuestReservation"]["remoteUnlocks"]>[number];

const RESULTS = new Set(["OPENED", "SIGNAL_SENT"]);
const REASONS = new Set(["GUEST_REQUEST", "SAFETY_CHECK", "MAINTENANCE", "OTHER"]);

/**
 * 只留真开了、送了信号的（没开成的、不认得的结果不出）。
 * 不认得的理由也要出，当「その他」（以后多一种理由，住客照样知道门被开过；T20 12/26 20:55）。
 */
export function remoteUnlocksOf(reservation: Schemas["GuestReservation"]): RemoteUnlock[] {
  const list: unknown = reservation.remoteUnlocks;
  if (!Array.isArray(list)) return [];
  return (list as RemoteUnlock[])
    .filter((u) => u && RESULTS.has(u.result) && typeof u.at === "string")
    .map((u) => (REASONS.has(u.reasonCode) ? u : { ...u, reasonCode: "OTHER" as const, reasonText: null }));
}

/**
 * 开的是哪扇门：整栋预约住着好几间（预约的 areaCode 为空）时 ROOM 写房间名（T20 12/26 20:55）；按房间的预约照旧写「お部屋のドア」
 */
export function unlockDoor(u: RemoteUnlock, reservationAreaCode: string | null | undefined): { name: string } | "ROOM" | "FRONT_DOOR" {
  if (u.door === "FRONT_DOOR") return "FRONT_DOOR";
  return !reservationAreaCode && u.areaName ? { name: u.areaName } : "ROOM";
}

/**
 * G14（T20 民宿_远程开门 v0.3 第 2 节，画板 G14Opened；12/26 20:55 改）：运营方远程开了门，完成页最上面一张卡。
 * 只有最新的一次全写出来；更早的收在卡的最下面「以前の記録（n件）」，点开一次一行（时刻、开了还是送了信号、理由）。
 * 说明和电话只写一次；运营方没留电话时最后一句写「ご連絡ください」。不写操作人；「その他」房东写的字原样显示、不翻译。
 */
export function RemoteUnlockNotices({ reservation, timeZone, phone }: { reservation: Schemas["GuestReservation"]; timeZone: string; phone: string | null }) {
  const { t, tag } = useI18n();
  const list = remoteUnlocksOf(reservation);
  if (list.length === 0) return null;
  const [latest, ...earlier] = list as [RemoteUnlock, ...RemoteUnlock[]];
  const headline = (u: RemoteUnlock) => {
    const d = unlockDoor(u, reservation.areaCode);
    return typeof d === "object" ? t(`guest.unlock.${u.result}.NAMED` as MessageKey, { name: d.name }) : t(`guest.unlock.${u.result}.${d}` as MessageKey);
  };
  const door = (u: RemoteUnlock) => {
    const d = unlockDoor(u, reservation.areaCode);
    return typeof d === "object" ? t("guest.unlock.door.NAMED", { name: d.name }) : t(`guest.unlock.door.${d}` as MessageKey);
  };
  const reason = (u: RemoteUnlock) => {
    if (u.reasonCode !== "OTHER") return t(`guest.unlock.reason.${u.reasonCode}` as MessageKey);
    const text = (u.reasonText ?? "").trim();
    return text ? t("guest.unlock.reason.OTHER", { text }) : t("guest.unlock.reason.OTHER", { text: "" }).replace(/[：:]\s*$/, "");
  };
  const when = (u: RemoteUnlock) => formatTimestamp(u.at, tag, timeZone);
  return (
    <section className="unlock-notice" role="status" data-testid="remote-unlocks">
      <div className="unlock-head">
        <svg aria-hidden="true" width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M10 21H2" />
          <path d="M10 3H7a2 2 0 0 0-2 2v16" />
          <path d="M14 12h.01" />
          <path d="M19 21V5a2 2 0 0 0-1.675-1.974l-6.163-1.013A1 1 0 0 0 10 3v18a1 1 0 0 0 1.124.992z" />
          <path d="M22 21h-3" />
        </svg>
        <div>
          <strong>{headline(latest)}</strong>
          <span>{when(latest)}</span>
        </div>
      </div>
      <dl className="unlock-reason">
        <div>
          <dt>{t("guest.unlock.reason")}</dt>
          <dd>
            <strong>{reason(latest)}</strong>
          </dd>
        </div>
      </dl>
      <p>{t(phone ? "guest.unlock.note" : "guest.unlock.noteNoPhone")}</p>
      {phone ? (
        <a className="unlock-call" href={`tel:${phone.replace(/[^0-9+]/g, "")}`}>
          <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.13.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.34 1.85.57 2.81.7A2 2 0 0 1 22 16.92z" />
          </svg>
          {t("guest.unlock.call")}
        </a>
      ) : null}
      {earlier.length > 0 ? (
        <details className="unlock-earlier" data-testid="unlock-earlier">
          <summary>{t("guest.unlock.earlier", { n: earlier.length })}</summary>
          <ul>
            {earlier.map((u, i) => (
              <li key={`${u.at}-${i}`}>
                <span className="unlock-when">{when(u)}</span> {t("guest.unlock.line", { what: t(`guest.unlock.short.${u.result}` as MessageKey, { door: door(u) }), reason: reason(u) })}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </section>
  );
}
