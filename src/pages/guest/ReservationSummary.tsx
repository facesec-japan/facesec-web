import { formatLocalDate, formatLocalTime, formatTimestamp } from "../../lib/dates";
import { useI18n } from "../../i18n";
import type { Schemas } from "../../lib/api";

/** showDeadline=false：完成页不出「登録の締め切り」（都登记完了，T20 验收随手改 2） */
export function ReservationSummary({
  reservation: r,
  timeZone,
  showDeadline = true,
}: {
  reservation: Schemas["GuestReservation"];
  timeZone: string;
  showDeadline?: boolean;
}) {
  const { t, tag } = useI18n();
  return (
    <dl className="facts reservation">
      {r.areaName ? (
        <div>
          <dt>{t("guest.reservation.room")}</dt>
          <dd>{r.areaName}</dd>
        </div>
      ) : null}
      <div>
        <dt>{t("guest.portal.checkIn")}</dt>
        <dd>
          {formatLocalDate(r.checkInDate, tag)} {formatLocalTime(r.checkInTime)}
        </dd>
      </div>
      <div>
        <dt>{t("guest.portal.checkOut")}</dt>
        <dd>
          {formatLocalDate(r.checkOutDate, tag)} {formatLocalTime(r.checkOutTime)}
        </dd>
      </div>
      {showDeadline ? (
        <div>
          <dt>{t("guest.reservation.deadline")}</dt>
          <dd>{formatTimestamp(r.verificationDeadline, tag, timeZone)}</dd>
        </div>
      ) : null}
    </dl>
  );
}
