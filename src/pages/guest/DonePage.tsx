import { useEffect, useState } from "react";
import { SimpleMarkdown } from "../../components/SimpleMarkdown";
import { useI18n } from "../../i18n";
import type { ApiClient, Schemas } from "../../lib/api";
import { DoorMethodCard, TerminalButton } from "./DoorMethodCard";
import type { DoorMethod } from "./guestOtp";
import { SwitchReservation } from "./GuestList";
import { isGuestDone } from "./progress";
import { ReservationSummary } from "./ReservationSummary";
import { tenantHomePath, useSite, withBack } from "../portal/site";

/**
 * 「ほかの物件も見る」链到房东首页（/t/{租户}，房东自己的域名上是 "/"）。
 * 页面做好了，但服务端 GET /public/t/{tenant}/portal 还没实现：实现、上 dev 之前不显示（VITE_TENANT_PORTAL=1 才显示），免得点进“页面不存在”。
 */
export const TENANT_PORTAL_READY = import.meta.env.VITE_TENANT_PORTAL === "1";

/** 全员线上登记完成：开门方式（刷脸/密码）、入住须知、到场 Check-in 指引、「ほかの物件も見る」（门户页做好后） */
export function DonePage({
  client,
  portal,
  reservation,
  timeZone,
  roomCode,
  onTokenInvalid,
  onSwitchReservation,
  onAddGuest,
}: {
  client: ApiClient;
  portal: Schemas["PropertyPortal"];
  reservation: Schemas["GuestReservation"];
  timeZone: string;
  roomCode: string | undefined;
  onTokenInvalid: () => void;
  onSwitchReservation?: () => void;
  /** 「宿泊者を追加する」：人数 +1 回到一览（ISSUE-20261224-0953：一开始人数选少了，名簿要记全员） */
  onAddGuest?: () => Promise<string | null>;
}) {
  const { t } = useI18n();
  const site = useSite();
  const [method, setMethod] = useState<DoorMethod>(reservation.doorMethod ?? "FACE");
  // 第一次进完成页也回到最上面（T20 第五次第 4 条）
  useEffect(() => {
    window.scrollTo?.(0, 0);
  }, []);
  const done = reservation.guests.filter(isGuestDone).length;
  return (
    <section className="card done">
      <div className="done-mark" aria-hidden="true">
        ✓
      </div>
      <h1 className="screen-title">{t("guest.done.title")}</h1>
      <p>{t("guest.done.body")}</p>
      <ReservationSummary reservation={reservation} timeZone={timeZone} showDeadline={false} />
      {/* 「N名とも登録済み」＋「宿泊者を追加」放在最上面（T20 第五次第 2 条，画板 G9、G10：老板就是在这里找第二个人） */}
      <div className="done-count" data-testid="done-count">
        <span>{done === 1 ? t("guest.done.count.one") : done === 2 ? t("guest.done.count.two") : t("guest.done.count.many", { n: done })}</span>
        {onAddGuest ? <AddGuest onAdd={onAddGuest} /> : null}
      </div>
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
              <TerminalButton kind="FACE" />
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
      {/* 最下面两行普通的字（没有要做的事了，不放大钮）；房东首页上能回来（ISSUE-0953） */}
      <div className="done-links">
        {onSwitchReservation ? <SwitchReservation onSwitch={onSwitchReservation} /> : null}
        {TENANT_PORTAL_READY ? (
          <p className="other-properties">
            <a href={withBack(tenantHomePath(site, portal.tenant.slug), location.pathname + location.search)}>{t("guest.done.otherProperties")}</a>
          </p>
        ) : null}
      </div>
    </section>
  );
}

function AddGuest({ onAdd }: { onAdd: () => Promise<string | null> }) {
  const { t, tError } = useI18n();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="add-guest">
      <button
        type="button"
        className="secondary"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setError(null);
          const e = await onAdd();
          setBusy(false);
          if (e) setError(e);
        }}
      >
        {t("guest.done.addGuest")}
      </button>
      {error ? (
        <p className="error" role="alert">
          {tError(error)}
        </p>
      ) : null}
    </div>
  );
}
