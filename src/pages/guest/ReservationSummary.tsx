import { formatLocalDate, formatLocalTime, formatTimestamp } from "../../lib/dates";
import { useI18n } from "../../i18n";
import type { Schemas } from "../../lib/api";

export function ReservationSummary({ reservation: r, timeZone }: { reservation: Schemas["GuestReservation"]; timeZone: string }) {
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
      <div>
        <dt>{t("guest.reservation.deadline")}</dt>
        <dd>{formatTimestamp(r.verificationDeadline, tag, timeZone)}</dd>
      </div>
    </dl>
  );
}
