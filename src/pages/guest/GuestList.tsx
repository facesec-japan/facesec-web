import { useState } from "react";
import { InfoNotice } from "../../components/Notice";
import { useI18n, type MessageKey } from "../../i18n";
import type { Schemas } from "../../lib/api";
import { ReservationSummary } from "./ReservationSummary";
import { doneCount, guestSlots, isGuestDone } from "./progress";
import { operatorPhone, usePortal } from "./portalContext";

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
  onRefresh,
  onSwitchReservation,
}: {
  reservation: Reservation;
  timeZone: string;
  /** restart：「最初からやり直す」から開く（G13） */
  onOpenGuest: (guestId: string | null, index: number, opts?: { restart?: boolean }) => void;
  onRefresh: () => void;
  onSwitchReservation?: () => void;
}) {
  const { t } = useI18n();
  const phone = operatorPhone(usePortal());
  const slots = guestSlots(reservation);
  const total = slots.length;
  // 下一个要登记的：第一个没做完的已添加住客，否则第一个空格
  const next = slots.findIndex((g) => g === null || (!isGuestDone(g) && g.status !== "FAILED"));

  return (
    <section className="card">
      <h1 className="screen-title">{t("guest.list.title")}</h1>
      <ReservationSummary reservation={reservation} timeZone={timeZone} />
      {reservation.guestCount != null ? (
        <p className="progress-line">{t("guest.list.progress", { done: doneCount(reservation), total })}</p>
      ) : null}
      <InfoNotice>{t("guest.list.everyone")}</InfoNotice>
      {/* 预约里没有人数（日历读进来的）：房东填了人数才算全员登记完（CR-1247 第 4 条） */}
      {reservation.guestCount == null ? <InfoNotice>{t("guest.list.noCount")}</InfoNotice> : null}
      <ol className="guest-slots">
        {slots.map((g, i) => (
          <li key={g?.id ?? `empty-${i}`} className={`slot ${g && isGuestDone(g) ? "done" : ""}`}>
            <div className="slot-head">
              <span className="slot-name">{slotLabel(t, g, i, reservation.guestCount == null && i > 0)}</span>
              <span className={`badge badge-${(g?.status ?? "NOT_STARTED").toLowerCase()}`}>
                {/* 比对两次不过（E5）：等运营者当面确认，不再出「続きから登録する」；别处开始的写「途中です」（G3） */}
                {g?.faceMatch === "FAILED"
                  ? t("guest.status.waitOperator")
                  : g && elsewhere(g)
                    ? t("guest.status.started")
                    : t(STATUS_KEY[g?.status ?? "NOT_STARTED"])}
              </span>
            </div>
            {g?.faceMatch === "FAILED" ? (
              <>
                <p className="muted">{t("guest.list.faceFailed")}</p>
                <CallOperator phone={phone} />
              </>
            ) : g?.status === "FAILED" ? (
              <p className="muted">{t("guest.contactOperator")}</p>
            ) : g && elsewhere(g) ? (
              // G3：别的浏览器或端末开始的、这个会话接不上（1.41.0 canContinue=false）→ 一览里就说清楚，不放进相机
              g.canRestart ? (
                <>
                  <p className="muted">{t("guest.list.elsewhere.restart")}</p>
                  <button className="secondary" type="button" onClick={() => onOpenGuest(g.id, i, { restart: true })}>
                    {t("guest.restart.button")}
                  </button>
                </>
              ) : (
                <>
                  <p className="muted">{t("guest.list.elsewhere.link")}</p>
                  <CallOperator phone={phone} />
                </>
              )
            ) : g && isGuestDone(g) ? null : (
              <button className={i === next ? "primary" : "secondary"} type="button" onClick={() => onOpenGuest(g?.id ?? null, i)}>
                {g ? t("guest.list.continue") : t("guest.list.start")}
              </button>
            )}
          </li>
        ))}
      </ol>
      {/* 「人数を変更する」は出さない（CR-20261224-1247：人数按预约，住客页不能改） */}
      <div className="row">
        <button className="link" type="button" onClick={onRefresh}>
          {t("common.refresh")}
        </button>
      </div>
      {onSwitchReservation ? <SwitchReservation onSwitch={onSwitchReservation} /> : null}
    </section>
  );
}

function slotLabel(t: (k: MessageKey, p?: Record<string, unknown>) => string, g: Guest | null, i: number, open = false): string {
  if (!g && open) return t("guest.list.someoneElse");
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

/** 别的浏览器或端末开始的、这个会话接不上（老平台没有这个字段时照旧当能接着做） */
function elsewhere(g: Guest): boolean {
  return !isGuestDone(g) && g.canContinue === false;
}

function CallOperator({ phone }: { phone: string | null }) {
  const { t } = useI18n();
  if (!phone) return <p className="muted">{t("guest.contactOperator")}</p>;
  return (
    <a className="button-like secondary" href={`tel:${phone.replace(/[^0-9+]/g, "")}`}>
      {t("guest.problem.call")}
    </a>
  );
}
