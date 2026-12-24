import { useState } from "react";
import { InfoNotice } from "../../components/Notice";
import { useI18n, type MessageKey } from "../../i18n";
import type { Schemas } from "../../lib/api";
import { ReservationSummary } from "./ReservationSummary";
import { doneCount, guestSlots, isGuestDone } from "./progress";

type Reservation = Schemas["GuestReservation"];
type Guest = Schemas["Guest"];

const STATUS_KEY: Record<Schemas["VerificationStatus"], MessageKey> = {
  NOT_STARTED: "guest.status.NOT_STARTED",
  IN_PROGRESS: "guest.status.IN_PROGRESS",
  ONLINE_DONE: "guest.status.ONLINE_DONE",
  ARRIVED: "guest.status.ARRIVED",
  MANUALLY_VERIFIED: "guest.status.MANUALLY_VERIFIED",
  FAILED: "guest.status.FAILED",
};

/** 代表者在一台手机上为每位住客登记：列出每个人的进度 */
export function GuestList({
  reservation,
  timeZone,
  onOpenGuest,
  onEditSetup,
  onRefresh,
  onSwitchReservation,
}: {
  reservation: Reservation;
  timeZone: string;
  onOpenGuest: (guestId: string | null, index: number) => void;
  onEditSetup: () => void;
  onRefresh: () => void;
  onSwitchReservation?: () => void;
}) {
  const { t } = useI18n();
  const slots = guestSlots(reservation);
  const total = slots.length;
  // 下一个要登记的：第一个没做完的已添加住客，否则第一个空格
  const next = slots.findIndex((g) => g === null || (!isGuestDone(g) && g.status !== "FAILED"));

  return (
    <section className="card">
      <h1 className="screen-title">{t("guest.list.title")}</h1>
      <ReservationSummary reservation={reservation} timeZone={timeZone} />
      <p className="progress-line">{t("guest.list.progress", { done: doneCount(reservation), total })}</p>
      <InfoNotice>{t("guest.list.everyone")}</InfoNotice>
      <ol className="guest-slots">
        {slots.map((g, i) => (
          <li key={g?.id ?? `empty-${i}`} className={`slot ${g && isGuestDone(g) ? "done" : ""}`}>
            <div className="slot-head">
              <span className="slot-name">{slotLabel(t, g, i)}</span>
              <span className={`badge badge-${(g?.status ?? "NOT_STARTED").toLowerCase()}`}>
                {/* 比对两次不过（E5）：等运营者当面确认，不再出「続きから登録する」 */}
                {g?.faceMatch === "FAILED" ? t("guest.status.waitOperator") : t(STATUS_KEY[g?.status ?? "NOT_STARTED"])}
              </span>
            </div>
            {g?.status === "FAILED" || g?.faceMatch === "FAILED" ? (
              <p className="muted">{t("guest.contactOperator")}</p>
            ) : g && isGuestDone(g) ? null : (
              <button className={i === next ? "primary" : "secondary"} type="button" onClick={() => onOpenGuest(g?.id ?? null, i)}>
                {g ? t("guest.list.continue") : t("guest.list.start")}
              </button>
            )}
          </li>
        ))}
      </ol>
      <div className="row">
        <button className="link" type="button" onClick={onEditSetup}>
          {t("guest.list.changeCount")}
        </button>
        <button className="link" type="button" onClick={onRefresh}>
          {t("common.refresh")}
        </button>
      </div>
      {onSwitchReservation ? <SwitchReservation onSwitch={onSwitchReservation} /> : null}
    </section>
  );
}

function slotLabel(t: (k: MessageKey, p?: Record<string, unknown>) => string, g: Guest | null, i: number): string {
  const name = g?.fields && "fullName" in g.fields ? g.fields.fullName : "";
  const base = i === 0 ? t("guest.list.primary", { n: i + 1 }) : t("guest.list.guestN", { n: i + 1 });
  return name ? `${base} · ${name}` : base;
}

/**
 * 「別の予約に切り替える」（T2 12/23 说的「別の予約を登録する」）：一台手机会记住上一笔预约，连着登记几笔、前台共用平板、一家人分开订房时要换。
 * 点一下先问一次（不小心点到也不怕：平台上的登记不动，再对一次就能接着做）。
 */
export function SwitchReservation({ onSwitch }: { onSwitch: () => void }) {
  const { t } = useI18n();
  const [asking, setAsking] = useState(false);
  if (!asking)
    return (
      <p className="switch-reservation">
        <button className="link" type="button" onClick={() => setAsking(true)}>
          {t("guest.switch.link")}
        </button>
      </p>
    );
  return (
    <div className="notice notice-info switch-reservation" data-testid="switch-reservation">
      <p>{t("guest.switch.confirm")}</p>
      {/* 上下排、一样宽（T20 #47 随手 2：左右排时一高一矮） */}
      <div className="stack">
        <button className="primary" type="button" onClick={onSwitch}>
          {t("guest.switch.yes")}
        </button>
        <button className="secondary" type="button" onClick={() => setAsking(false)}>
          {t("common.cancel")}
        </button>
      </div>
    </div>
  );
}
