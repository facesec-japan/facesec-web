import { SimpleMarkdown } from "../../components/SimpleMarkdown";
import { useI18n } from "../../i18n";
import type { Schemas } from "../../lib/api";
import { ReservationSummary } from "./ReservationSummary";

/** 全员线上登记完成：入住须知、到场 Check-in 指引、「ほかの物件も見る」 */
export function DonePage({
  portal,
  reservation,
  timeZone,
}: {
  portal: Schemas["PropertyPortal"];
  reservation: Schemas["GuestReservation"];
  timeZone: string;
}) {
  const { t } = useI18n();
  return (
    <section className="card done">
      <div className="done-mark" aria-hidden="true">
        ✓
      </div>
      <h2>{t("guest.done.title")}</h2>
      <p>{t("guest.done.body")}</p>
      <ReservationSummary reservation={reservation} timeZone={timeZone} />
      <h3>{t("guest.done.arrival")}</h3>
      <ol className="steps">
        <li>{t("guest.done.arrival.1")}</li>
        <li>{t("guest.done.arrival.2")}</li>
        <li>{t("guest.done.arrival.3")}</li>
      </ol>
      {reservation.checkInGuide ? (
        <>
          <h3>{t("guest.done.guide")}</h3>
          <SimpleMarkdown className="prose" text={reservation.checkInGuide} />
        </>
      ) : null}
      {reservation.wifi ? (
        <dl className="facts">
          <div>
            <dt>Wi-Fi</dt>
            <dd>{reservation.wifi.ssid}</dd>
          </div>
          {reservation.wifi.password ? (
            <div>
              <dt>{t("guest.done.wifiPassword")}</dt>
              <dd className="mono">{reservation.wifi.password}</dd>
            </div>
          ) : null}
        </dl>
      ) : null}
      {portal.portalUrl ? (
        <a className="secondary button-like" href={portal.portalUrl}>
          {t("guest.done.otherProperties")}
        </a>
      ) : null}
    </section>
  );
}
