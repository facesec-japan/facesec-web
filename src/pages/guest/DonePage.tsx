import { useEffect, useRef, useState } from "react";
import { SimpleMarkdown } from "../../components/SimpleMarkdown";
import { useI18n } from "../../i18n";
import type { ApiClient, Schemas } from "../../lib/api";
import { DoorMethodCard, TerminalButton } from "./DoorMethodCard";
import { consentedGuests, everyoneAgreed, FACE_CONSENT_VERSION, hadFaceIntent, rememberFaceIntent, shouldAskFace } from "./faceConsent";
import { FaceConsentStep, FaceWithdrawStep } from "./FaceConsentStep";
import { isGuestDone } from "./progress";
import type { DoorMethod } from "./guestOtp";
import { ReservationSummary } from "./ReservationSummary";
import { tenantHomePath, useSite } from "../portal/site";

/**
 * 「ほかの物件も見る」链到房东首页（/t/{租户}，房东自己的域名上是 "/"）。
 * 页面做好了，但服务端 GET /public/t/{tenant}/portal 还没实现：实现、上 dev 之前不显示（VITE_TENANT_PORTAL=1 才显示），免得点进“页面不存在”。
 */
export const TENANT_PORTAL_READY = import.meta.env.VITE_TENANT_PORTAL === "1";

/**
 * 全员线上登记完成：开门方式（刷脸/密码）、入住须知、到场 Check-in 指引、「ほかの物件も見る」（门户页做好后）。
 * 刷脸要每人单独同意（G8b，1.41.0）：开门方式是刷脸、登记完的人里有人没同意 → 先出 G8b；从刷脸改成密码 → 先出 G12。
 */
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
  const site = useSite();
  const [method, setMethod] = useState<DoorMethod>(reservation.doorMethod ?? "FACE");
  // 同意、撤回以后平台回的住客（只用来判断还要不要问）
  const [guests, setGuests] = useState(() => reservation.guests.filter(isGuestDone));
  const [view, setView] = useState<"done" | "consent" | "withdraw">(() =>
    shouldAskFace(method, guests, hadFaceIntent(reservation.id)) ? "consent" : "done",
  );
  // 换画面时回到最上面（小屏上标题会停在屏幕外，T20 第四次第 2 条）；第一次打开不动
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    window.scrollTo?.(0, 0);
  }, [view]);
  // 换了开门方式以后让开门方式卡片重新取一次（密码要重新取）
  const [rev, setRev] = useState(0);
  const room = reservation.areaCode ?? roomCode;

  const settled = (m: DoorMethod, consent: boolean) => {
    setGuests((gs) => gs.map((g) => ({ ...g, faceConsent: consent ? { version: FACE_CONSENT_VERSION, at: new Date().toISOString(), withdrawnAt: null } : null })));
    setMethod(m);
    setRev((n) => n + 1);
    setView("done");
    // 答过了：不再因为「登记前是刷脸」去问
    rememberFaceIntent(reservation.id, false);
  };

  if (view === "consent")
    return (
      <FaceConsentStep
        client={client}
        guests={guests}
        propertyName={portal.property.name}
        roomCode={room}
        method={method}
        onFace={() => settled("FACE", true)}
        onPasscode={() => settled("PASSCODE", false)}
        onTokenInvalid={onTokenInvalid}
      />
    );
  if (view === "withdraw")
    return (
      <FaceWithdrawStep
        client={client}
        guests={guests}
        onDone={() => settled("PASSCODE", false)}
        onCancel={() => setView("done")}
        onTokenInvalid={onTokenInvalid}
      />
    );

  const confirmChange = (from: DoorMethod, to: DoorMethod) => {
    if (to === "FACE" && !everyoneAgreed(guests)) {
      setView("consent");
      return false;
    }
    if (from === "FACE" && to === "PASSCODE" && consentedGuests(guests).length > 0) {
      setView("withdraw");
      return false;
    }
    return true;
  };

  return (
    <section className="card done">
      <div className="done-mark" aria-hidden="true">
        ✓
      </div>
      <h1 className="screen-title">{t("guest.done.title")}</h1>
      <p>{t("guest.done.body")}</p>
      <ReservationSummary reservation={reservation} timeZone={timeZone} showDeadline={false} />
      <DoorMethodCard
        key={rev}
        client={client}
        initial={method}
        roomCode={room}
        timeZone={timeZone}
        onChange={setMethod}
        confirmChange={confirmChange}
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
      {TENANT_PORTAL_READY ? (
        <a className="secondary button-like" href={tenantHomePath(site, portal.tenant.slug)}>
          {t("guest.done.otherProperties")}
        </a>
      ) : null}
    </section>
  );
}
