import { useEffect, useState } from "react";
import { useI18n, type MessageKey } from "../../i18n";
import { addDays, formatDateTime, todayIn } from "../../lib/dates";
import type { Schemas } from "../../lib/api";
import { checkinModeOf } from "./CheckinGuide";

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

/**
 * 时刻到了（或房东按了）也开不了的（T20 1517 12/27 18:23、18:24）：
 * noFace＝刷脸可是没人同意；noOtp＝认证 App 没设好（住客自己要做的，先说）；
 * offline＝门口机断着（契约 1.83.0 `doorDelivery` OFFLINE，红）；
 * sending＝密码还没送到终端，或开门时段还在送（1.83.0 SENDING，蓝）；
 * hidden＝选了密码，可是平台还不给住客页看码（`GUEST_PASSCODE_DISPLAY` 关着，displayEnabled=false；#5 C7 T33 1/2 16:24）：
 * 不能写绿的「開けられます」，橙＋运营者电话。还没到时刻的那张不管这些；
 * noDevice＝这笔预约该收的门口机一台都没有（契约 1.101.2 doorDelivery NO_DEVICE，hub 1517 T7 16:11、T3 19:42）：
 * 什么方式都开不了；这张不等时刻，入住前一天以前灰「準備をしています」，前一天起橙＋运营者电话（T20 1517 17:22 ①）
 */
export type DoorBlock = "noDevice" | "noFace" | "sending" | "noOtp" | "offline" | "hidden" | null;
export type DoorDelivery = Schemas["GuestReservation"]["doorDelivery"];

export function doorBlockOf(
  method: "FACE" | "PASSCODE" | "OTP",
  faceConsented: number,
  door: { issued: boolean; displayEnabled?: boolean; otp?: { enrolled?: boolean } | null } | null,
  delivery?: DoorDelivery,
): DoorBlock {
  // 没有门口机：同意没同意、码有没有都开不了，先说这个
  if (delivery?.state === "NO_DEVICE") return "noDevice";
  if (method === "FACE" && faceConsented === 0) return "noFace";
  // 码的状态还没取到：认证 App、密码这两样先不挡
  if (method === "OTP" && door && !door.otp?.enrolled) return "noOtp";
  // 开关关着：码在平台上也看不到，门口机断着不断着都一样开不了，先说这个
  if (method === "PASSCODE" && door && door.displayEnabled === false) return "hidden";
  // 平台没给（旧版）、null（不用送）、SENT：照以前
  if (delivery?.state === "OFFLINE") return "offline";
  if (method === "PASSCODE" && door && !door.issued) return "sending";
  if (delivery?.state === "SENDING") return "sending";
  return null;
}

/** 送着、断着时悄悄重取预约：送着一般一分钟内到（20 秒取一次），断着要等人去修（1 分钟一次） */
export const DOOR_DELIVERY_POLL_MS = { SENDING: 20_000, OFFLINE: 60_000, NO_DEVICE: 60_000 } as const;

/** 房东按了以后，住客这一页一分钟内自己变（T20 1517 B3）：还没到时刻时每分钟悄悄取一次预约 */
export const DOOR_TIME_POLL_MS = 60_000;

/**
 * 蓝的「送着」一般一分钟内到；这一页上连着蓝了这么久，就加一句、给运营者电话（hub #5 C8：A 撤回后码一直没发，
 * 16:25 蓝到 16:31 以后；T10 1/2 16:43「要不要有个尽头」）。只数这一页开着的时候，平台不给「从几点开始送」
 */
export const SENDING_LATE_MS = 5 * 60_000;
const DAY_MS = 24 * 3_600_000;

/**
 * G9b（T20 民宿_老板1227下午三件 B3，画板 3f）：完成页「N名とも登録済み」下面，门从几点能开。
 * 还没到：时刻＋「早く着きそうなときは…」＋打电话；房东按了：绿底「今からドアを開けられます」；到了：绿底「ドアを開けられます」到退房。
 */
export function DoorTimeCard({
  reservation,
  timeZone,
  phone,
  onPoll,
  blocked = null,
}: {
  reservation: Schemas["GuestReservation"];
  timeZone: string;
  phone: string | null;
  /** 悄悄重取预约（取不到就算了） */
  onPoll: () => void;
  /** 时刻到了也开不了（开门方式那边的状态） */
  blocked?: DoorBlock;
}) {
  const { t, tag } = useI18n();
  const [now, setNow] = useState(() => Date.now());
  const state = doorTimeOf(reservation, now);
  const before = state?.kind === "before";
  const delivery = reservation.doorDelivery?.state;
  // 蓝了多久：进蓝那一刻记下，离开就清（渲染里改自己的 state，React 认的写法，不用 effect）
  const sendingNow = blocked === "sending" && !!state && !before;
  const [sendingSince, setSendingSince] = useState<number | null>(null);
  if (sendingNow && sendingSince === null) setSendingSince(now);
  if (!sendingNow && sendingSince !== null) setSendingSince(null);
  const sendingLate = sendingNow && sendingSince !== null && now - sendingSince >= SENDING_LATE_MS;
  // 离入住还有一天以上（房东早早按了「今から」）：只说慢，不叫他打电话（T20 1517 1/2 17:22 ③）
  const startMs = reservation.startAt ? Date.parse(reservation.startAt) : NaN;
  const lateCall = sendingLate && !(startMs - now > DAY_MS);
  const deliveryPoll =
    !before && state && (delivery === "SENDING" || delivery === "OFFLINE" || delivery === "NO_DEVICE") ? DOOR_DELIVERY_POLL_MS[delivery] : 0;
  // 没有门口机：入住日前一天（物件的时区）起才叫他打电话，以前多半是房东正在装（T20 1517 17:22 ①）
  const noDeviceNear = delivery === "NO_DEVICE" && todayIn(timeZone, new Date(now)) >= addDays(reservation.checkInDate, -1);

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
  // 到了时刻、门口机还没收到：送到了这张自己换回绿的（1.83.0 doorDelivery）
  useEffect(() => {
    if (!deliveryPoll) return;
    const id = window.setInterval(onPoll, deliveryPoll);
    return () => window.clearInterval(id);
  }, [deliveryPoll, onPoll]);

  if (!state) return null;
  if (delivery === "NO_DEVICE") {
    return noDeviceNear ? (
      <div className="door-time warn" data-testid="door-time" data-state="no-device" role="status">
        <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M12 8v5M12 16.5h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" />
        </svg>
        <div>
          <strong>{t("guest.doorTime.noDevice.title")}</strong>
          <p>{t("guest.doorTime.noDevice.body")}</p>
          {phone ? (
            <a className="button-like secondary door-time-call" href={`tel:${phone.replace(/[^0-9+]/g, "")}`}>
              {t("guest.doorTime.call")}
            </a>
          ) : null}
        </div>
      </div>
    ) : (
      <div className="door-time" data-testid="door-time" data-state="no-device-prep">
        <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="12" cy="12" r="9" />
          <path d="M12 7v5l3 2" />
        </svg>
        <div>
          <strong>{t("guest.doorTime.noDevice.prep.title")}</strong>
          <p>{t("guest.doorTime.noDevice.prep.body")}</p>
        </div>
      </div>
    );
  }
  if (state.kind === "before") {
    return (
      <div className="door-time" data-testid="door-time" data-state="before">
        <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="12" cy="12" r="9" />
          <path d="M12 7v5l3 2" />
        </svg>
        <div>
          <strong>
            {/* チェックイン的物件：「チェックインは、…からできます」（T20 0409 1/2 14:13 ④） */}
            {t(checkinModeOf(reservation) === "OFF" ? "guest.doorTime.before.title" : "guest.doorTime.before.titleCheckin", {
              at: formatDateTime(state.at, tag, timeZone),
            })}
          </strong>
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
  if (blocked === "offline") {
    // 门口机断着：红（T20 稿 B3「终端断着」），下面给运营方的电话
    return (
      <div className="door-time err" data-testid="door-time" data-state="blocked-offline" role="status">
        <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M2 2l20 20M8.5 16.4a5 5 0 0 1 7 0M2 8.8a15 15 0 0 1 4.2-2.7M10.7 5.1A15 15 0 0 1 22 8.8M5 12.9a10 10 0 0 1 5.2-2.8M19 12.9a10 10 0 0 0-1.6-1.3M12 20h.01" />
        </svg>
        <div>
          <strong>{t("guest.doorTime.blocked.title")}</strong>
          <p>{t("guest.doorTime.offline.body")}</p>
          {phone ? (
            <a className="button-like secondary door-time-call" href={`tel:${phone.replace(/[^0-9+]/g, "")}`}>
              {t("guest.doorTime.call")}
            </a>
          ) : null}
        </div>
      </div>
    );
  }
  if (blocked) {
    // ② 送着：蓝；①③、密码不给看：橙（不给看的要打电话）
    const sending = blocked === "sending";
    return (
      <div className={`door-time ${sending ? "info" : "warn"}`} data-testid="door-time" data-state={`blocked-${blocked}`} role="status">
        <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          {sending ? <path d="M21 12a9 9 0 1 1-3-6.7M21 4v5h-5" /> : <path d="M12 8v5M12 16.5h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" />}
        </svg>
        <div>
          <strong>{t(sending ? "guest.doorTime.sending.title" : "guest.doorTime.blocked.title")}</strong>
          <p>{t(`guest.doorTime.${blocked}.body` as MessageKey)}</p>
          {sending && sendingLate ? <p data-testid="door-time-late">{t(lateCall ? "guest.doorTime.sending.late" : "guest.doorTime.sending.lateFar")}</p> : null}
          {(blocked === "hidden" || (sending && lateCall)) && phone ? (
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
