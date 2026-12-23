import { useState } from "react";
import { SimpleMarkdown } from "../../components/SimpleMarkdown";
import { useI18n } from "../../i18n";
import type { ApiClient, Schemas } from "../../lib/api";
import { DoorMethodCard, TerminalButton } from "./DoorMethodCard";
import { ReservationSummary } from "./ReservationSummary";

/**
 * 运营方门户页（/t/{租户}，门户里的 portalUrl）第一步不做。做好之前不显示「ほかの物件も見る」，免得点进“页面不存在”。
 * 门户页做好后改成 true。
 */
export const TENANT_PORTAL_READY = false;

/** 全员线上登记完成：开门方式（刷脸/密码）、入住须知、到场 Check-in 指引、「ほかの物件も見る」（门户页做好后） */
export function DonePage({
  client,
  portal,
  reservation,
  timeZone,
  roomCode,
  onTokenInvalid,
}: {
  client: ApiClient;
  portal: Schemas["PropertyPortal"];
  reservation: Schemas["GuestReservation"];
  timeZone: string;
  roomCode: string | undefined;
  onTokenInvalid: () => void;
}) {
  const { t } = useI18n();
  const [method, setMethod] = useState<Schemas["DoorMethod"]>(reservation.doorMethod ?? "FACE");
  return (
    <section className="card done">
      <div className="done-mark" aria-hidden="true">
        ✓
      </div>
      <h2>{t("guest.done.title")}</h2>
      <p>{t("guest.done.body")}</p>
      <ReservationSummary reservation={reservation} timeZone={timeZone} />
      <DoorMethodCard
        client={client}
        initial={reservation.doorMethod ?? "FACE"}
        roomCode={reservation.areaCode ?? roomCode}
        timeZone={timeZone}
        onChange={setMethod}
        onTokenInvalid={onTokenInvalid}
      />
      {method === "FACE" ? (
        <>
          <h3>{t("guest.done.arrival")}</h3>
          {/* 终端是按钮模式：先按「顔で解錠」才认脸（T20 发3）；按钮上的字和终端一字不差 */}
          <ol className="steps" data-testid="arrival-steps">
            <li>
              {t("guest.done.arrival.1")}
              <TerminalButton label={t("guest.door.FACE")} />
            </li>
            <li>{t("guest.done.arrival.2")}</li>
            <li>{t("guest.done.arrival.3")}</li>
          </ol>
        </>
      ) : null}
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
      {TENANT_PORTAL_READY && portal.portalUrl ? (
        <a className="secondary button-like" href={portal.portalUrl}>
          {t("guest.done.otherProperties")}
        </a>
      ) : null}
    </section>
  );
}
