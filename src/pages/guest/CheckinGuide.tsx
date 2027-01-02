import type { Schemas } from "../../lib/api";
import { useI18n } from "../../i18n";
import { TerminalButton } from "./DoorMethodCard";
import { isGuestDone } from "./progress";

type Reservation = Schemas["GuestReservation"];
type Guest = Schemas["Guest"];

/** 物件要不要到店チェックイン（契约 1.98.0 GuestReservation.checkinMode；没带＝OFF） */
export function checkinModeOf(r: Pick<Reservation, "checkinMode">): "OFF" | "ONE" | "EACH" {
  return r.checkinMode === "ONE" || r.checkinMode === "EACH" ? r.checkinMode : "OFF";
}

/** 「15:42」「3:42 PM」：只写时刻（设计 G9c；入住当天的事，不写日子） */
function timeOf(ts: string, tag: string, timeZone: string): string {
  return new Intl.DateTimeFormat(tag, { hour: "numeric", minute: "2-digit", timeZone }).format(new Date(ts));
}

/** 名单上的名字：这台手机登记的才有姓名（平台只回给登记的会话，T4 #131）；没有就写第几位 */
function nameOf(g: Guest, i: number, t: (k: "guest.faceConsent.guestN", p: { n: number }) => string): string {
  const f = g.fields as Record<string, unknown> | undefined;
  const n = f && typeof f.fullName === "string" && f.fullName.trim() ? f.fullName.trim() : "";
  return n || t("guest.faceConsent.guestN", { n: i + 1 });
}

/**
 * 到店チェックイン那一段（ISSUE-20270102-0409；T20 民宿_チェックイン_v0.1 G9c 全員、G9d 1人、G10b 密码）。
 * OFF 不出。按钮的字照终端原样（「チェックイン」「パスコードを使う」「ドアを開ける」）。
 * compact：登记完以前（名单页）也先出，客人到门口没网也看过（T20 规格第 4 节）；不出名单。
 */
export function CheckinGuide({
  reservation,
  method,
  passcode,
  timeZone,
  compact = false,
}: {
  reservation: Reservation;
  method: string;
  /** 密码（出了的话第 2 步照写；没出就只写「入力します」） */
  passcode?: string | null;
  timeZone: string;
  compact?: boolean;
}) {
  const { t, tag } = useI18n();
  const mode = checkinModeOf(reservation);
  if (mode === "OFF") return null;
  const byCode = method === "PASSCODE";
  const guests = reservation.guests.filter(isGuestDone);
  return (
    <section className="checkin-guide" data-testid="checkin-guide" data-mode={mode}>
      <h2 className="sub-title">{t("guest.checkin.title")}</h2>
      <ol className="steps">
        <li>
          {t("guest.checkin.step.press")}
          <TerminalButton kind="CHECKIN" />
        </li>
        {byCode ? (
          <>
            <li>
              {t("guest.checkin.step.code")}
              {passcode ? (
                <span className="passcode-inline mono" data-testid="checkin-passcode">
                  <span>{passcode.slice(0, 3)}</span>
                  <span className="passcode-gap">{passcode.slice(3)}</span>
                </span>
              ) : null}
            </li>
            {/* 选名字只有「全員」＋密码才有：「1人」的名单不带名字（#1026 checkinLabel 只给 EACH＋密码，T20 14:13 小的） */}
            {mode === "EACH" ? <li>{t("guest.checkin.step.name")}</li> : null}
          </>
        ) : (
          <li>{t("guest.checkin.step.face")}</li>
        )}
        <li>
          {t("guest.checkin.step.done")}
          <TerminalButton kind="DOOR" languageNote={false} />
        </li>
      </ol>
      <p className="small">
        {mode === "ONE"
          ? t("guest.checkin.note.one")
          : (reservation.guestCount ?? reservation.guests.length) <= 1
            ? t("guest.checkin.note.eachSolo") // 只有一位：不说「お一人ずつ」（T20 14:13 ⑤）
            : t("guest.checkin.note.each")}
      </p>
      {mode === "EACH" && !compact && guests.length > 0 ? (
        <>
          <h3 className="sub-title small-title">{t("guest.checkin.list.title")}</h3>
          <ul className="checkin-list" data-testid="checkin-list">
            {guests.map((g, i) => (
              <li key={g.id}>
                <span>{nameOf(g, i, t)}</span>
                <span className={g.checkedInAt ? "checkin-done" : "checkin-not"}>
                  {g.checkedInAt ? t("guest.checkin.status.done", { time: timeOf(g.checkedInAt, tag, timeZone) }) : t("guest.checkin.status.not")}
                </span>
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </section>
  );
}
