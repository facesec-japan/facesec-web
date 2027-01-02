import { useEffect, useState } from "react";
import { SimpleMarkdown } from "../../components/SimpleMarkdown";
import { useI18n } from "../../i18n";
import type { ApiClient, Schemas } from "../../lib/api";
import { DoorMethodCard, TerminalButton } from "./DoorMethodCard";
import { askableGuests, consentedGuests, everyoneAgreed, hadFaceIntent, hasFaceConsent, joinNames, outdatedFaceConsent, rememberFaceIntent, requiredFaceVersion } from "./faceConsent";
import { CheckinGuide, checkinModeOf } from "./CheckinGuide";
import { FaceConsentStep, FaceWithdrawStep } from "./FaceConsentStep";
import type { DoorMethod } from "./guestOtp";
import { SwitchReservation } from "./GuestList";
import { isGuestDone } from "./progress";
import { ReservationSummary } from "./ReservationSummary";
import { RemoteUnlockNotices } from "./RemoteUnlockNotices";
import { DoorTimeCard, doorBlockOf } from "./DoorTimeCard";
import type { Passcode } from "./guestOtp";
import { operatorPhone } from "../../components/BrandFrame";
import { tenantHomePath, useSite, withBack } from "../portal/site";

/**
 * 「ほかの物件も見る」链到房东首页（/t/{租户}，房东自己的域名上是 "/"）。
 * 页面做好了，但服务端 GET /public/t/{tenant}/portal 还没实现：实现、上 dev 之前不显示（VITE_TENANT_PORTAL=1 才显示），免得点进“页面不存在”。
 */
export const TENANT_PORTAL_READY = import.meta.env.VITE_TENANT_PORTAL === "1";

/**
 * 全员线上登记完成：开门方式（刷脸/密码）、入住须知、到场 Check-in 指引、「ほかの物件も見る」（门户页做好后）。
 * 刷脸要每人单独同意（G8b，1.41.0）：开门方式是刷脸、登记完的人里有人没同意 → 先出 G8b；从刷脸改成密码 → 先出 G12。
 */
const noop = () => {};

export function DonePage({
  client,
  portal,
  reservation,
  timeZone,
  roomCode,
  onTokenInvalid,
  onSwitchReservation,
  onQuietRefresh,
}: {
  client: ApiClient;
  portal: Schemas["PropertyPortal"];
  reservation: Schemas["GuestReservation"];
  timeZone: string;
  roomCode: string | undefined;
  onTokenInvalid: () => void;
  onSwitchReservation?: () => void;
  /** 悄悄重取预约（开门时刻那张卡每分钟用；取不到就算了） */
  onQuietRefresh?: () => void;
}) {
  const { t, tag } = useI18n();
  const site = useSite();
  // 刷脸同意要哪一版（契约 1.98.0：OFF＝1.0，「1人」「全員」＝1.1）
  const faceVersion = requiredFaceVersion(reservation);
  const [method, setMethod] = useState<DoorMethod>(reservation.doorMethod ?? "FACE");
  // 开门方式那边的码的状态（DoorMethodCard 取的：发到终端没有、OTP 设好没有）
  const [door, setDoor] = useState<Passcode | null>(null);
  // 同意、撤回以后平台回的住客（只用来判断还要不要问）
  const [guests, setGuests] = useState(() => reservation.guests.filter(isGuestDone));
  // 多人版 G8b 只问这台手机登记的、还没答的人（T20 第八次第 2 条）
  const [asking, setAsking] = useState(() => askableGuests(method, guests, hadFaceIntent(reservation.id)));
  const [view, setView] = useState<"done" | "consent" | "withdraw">(() => (asking.length > 0 ? "consent" : "done"));
  // 换画面时回到最上面，第一次进完成页、G8b 也一样（T20 第四次第 2 条、第五次第 4 条）
  useEffect(() => {
    window.scrollTo?.(0, 0);
  }, [view]);
  // 换了开门方式以后让开门方式卡片重新取一次（密码要重新取）
  const [rev, setRev] = useState(0);
  const room = reservation.areaCode ?? roomCode;

  const settled = (m: DoorMethod, consent: boolean) => {
    setGuests((gs) => gs.map((g) => ({ ...g, faceConsent: consent ? { version: faceVersion, at: new Date().toISOString(), withdrawnAt: null } : null })));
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
        guests={asking}
        othersAgreed={guests.filter((g) => !asking.includes(g)).every(hasFaceConsent)}
        propertyName={portal.property.name}
        roomCode={room}
        method={method}
        version={faceVersion}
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
      // 自己改回刷脸：这台手机登记的人里没同意的都问（别的手机登记的、没同意的，平台会挡：FACE_CONSENT_MISSING）
      setAsking(guests.filter((g) => !hasFaceConsent(g)));
      setView("consent");
      return false;
    }
    if (from === "FACE" && to === "PASSCODE" && consentedGuests(guests).length > 0) {
      setView("withdraw");
      return false;
    }
    return true;
  };

  const done = reservation.guests.filter(isGuestDone).length;
  // 只同意过旧版、物件现在要 1.1 的人（只在 ONE、EACH 出那一行）
  const outdated = guests.filter((g) => outdatedFaceConsent(g, faceVersion));
  // 时刻到了也开不了的要换卡（T20 1517 18:23；门口机送到没有＝契约 1.83.0 doorDelivery）
  const blocked = doorBlockOf(method, consentedGuests(guests).length, door, reservation.doorDelivery);
  return (
    <>
      {/* G14：运营方远程开了门，放在完成页最上面（T20 民宿_远程开门 v0.3 第 2 节） */}
      <RemoteUnlockNotices reservation={reservation} timeZone={timeZone} phone={operatorPhone(portal.tenant)} />
      <section className="card done">
        <div className="done-mark" aria-hidden="true">
          ✓
        </div>
        <h1 className="screen-title">{t("guest.done.title")}</h1>
        <p>{t("guest.done.body")}</p>
        <ReservationSummary reservation={reservation} timeZone={timeZone} showDeadline={false} />
        {/* 「N名とも登録済み」放在最上面（T20 画板 G9、G10）。不放「宿泊者を追加」：人数按预约（CR-20261224-1247） */}
        <div className="done-count" data-testid="done-count">
          <span>{done === 1 ? t("guest.done.count.one") : done === 2 ? t("guest.done.count.two") : t("guest.done.count.many", { n: done })}</span>
        </div>
        {/* G9b：门从几点能开（契约 1.75.0 doorOpensAt，ISSUE-1517；T20 B3） */}
        <DoorTimeCard reservation={reservation} timeZone={timeZone} phone={operatorPhone(portal.tenant)} onPoll={onQuietRefresh ?? noop} blocked={blocked} />
        <DoorMethodCard
          key={rev}
          client={client}
          initial={method}
          roomCode={room}
          timeZone={timeZone}
          onChange={setMethod}
          confirmChange={confirmChange}
          onTokenInvalid={onTokenInvalid}
          onPasscode={setDoor}
          checkin={checkinModeOf(reservation) !== "OFF"}
        />
        {/* 到店チェックイン（0409；「1人」「全員」的物件）：「到着したら」那段换成チェックイン的步骤（T20 G9c、G9d、G10b） */}
        <CheckinGuide reservation={reservation} method={method} passcode={door?.code ?? null} timeZone={timeZone} />
        {checkinModeOf(reservation) !== "OFF" && outdated.length > 0 ? (
          <div className="notice" data-testid="face-outdated">
            <p>{t("guest.checkin.outdated.body", { names: joinNames(outdated.map((g) => g.fields && "fullName" in g.fields ? String(g.fields.fullName) : ""), tag) })}</p>
            <button
              type="button"
              className="secondary"
              onClick={() => {
                setAsking(outdated);
                setView("consent");
              }}
            >
              {t("guest.checkin.outdated.agree")}
            </button>
          </div>
        ) : null}
        {method === "FACE" && checkinModeOf(reservation) === "OFF" ? (
          <>
            <h2 className="sub-title">{t("guest.done.arrival")}</h2>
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
            <h2 className="sub-title">{t("guest.done.guide")}</h2>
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
    </>
  );
}

