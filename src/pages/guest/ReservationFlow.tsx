import { useCallback, useEffect, useState } from "react";
import { ErrorNotice, Skeleton } from "../../components/Notice";
import { run, type ApiClient, type ApiResult, type Schemas } from "../../lib/api";
import { useI18n } from "../../i18n";
import { DonePage } from "./DonePage";
import { GuestList } from "./GuestList";
import { GuestWizard } from "./GuestWizard";
import { SetupStep } from "./SetupStep";
import { TOKEN_INVALID_CODES } from "./session";
import { isAllDone, needsSetup } from "./progress";

type Reservation = Schemas["GuestReservation"];

type View = { kind: "auto" } | { kind: "setup" } | { kind: "list" } | { kind: "wizard"; guestId: string | null; index: number; restart?: boolean };

interface Props {
  client: ApiClient;
  portal: Schemas["PropertyPortal"];
  onTokenInvalid: () => void;
  /** 同意书不是现行版本：让上层重新取门户 */
  onConsentOutdated: () => void;
  /** 住客链接 ?room= 的房间码（公共入口上输的房间号） */
  room?: string;
  /** 「別の予約を登録する」：这台手机忘掉这一笔，回到对预约 */
  onSwitchReservation?: () => void;
}

/** 对上预约以后：人数和同意 → 住客列表 → 每位住客登记 → 完成 */
export function ReservationFlow({ client, portal, onTokenInvalid, onConsentOutdated, room, onSwitchReservation }: Props) {
  const { t, tError } = useI18n();
  const [reservation, setReservation] = useState<Reservation | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [view, setView] = useState<View>({ kind: "auto" });

  const apply = useCallback(
    (r: ApiResult<Reservation>) => {
      if (r.ok) {
        setReservation(r.data);
        setLoadError(null);
      } else if (TOKEN_INVALID_CODES.has(r.code) || r.status === 401) {
        onTokenInvalid();
      } else {
        setLoadError(r.code);
      }
    },
    [onTokenInvalid],
  );
  const fetchReservation = useCallback(() => run<Reservation>(client.GET("/public/guest/reservation", {})), [client]);
  const reload = useCallback(() => fetchReservation().then(apply), [fetchReservation, apply]);

  // client 跟着语言换，语言变了会重新取（入住须知等按 Accept-Language）
  useEffect(() => {
    let alive = true;
    void fetchReservation().then((r) => {
      if (alive) apply(r);
    });
    return () => {
      alive = false;
    };
  }, [fetchReservation, apply]);

  if (loadError && !reservation) {
    return (
      <section className="card">
        <ErrorNotice>{tError(loadError)}</ErrorNotice>
        <button className="secondary" type="button" onClick={() => void reload()}>
          {t("common.retry")}
        </button>
      </section>
    );
  }
  if (!reservation) return <Skeleton label={t("common.loading")} />;

  const tz = portal.property.timeZone;
  // 还没定人数或同意书要重新同意：除了正在登记某位住客，都先回到“人数和同意”
  const effective: View =
    needsSetup(reservation) && view.kind !== "wizard" ? { kind: "setup" } : view.kind !== "auto" ? view : { kind: "list" };

  if (effective.kind === "setup") {
    return (
      <SetupStep
        client={client}
        portal={portal}
        reservation={reservation}
        onConsentOutdated={() => {
          onConsentOutdated();
          void reload();
        }}
        onDone={(r) => {
          setReservation(r);
          setView({ kind: "list" });
        }}
      />
    );
  }

  if (effective.kind === "wizard") {
    return (
      <GuestWizard
        client={client}
        reservation={reservation}
        guestId={effective.guestId}
        index={effective.index}
        restart={effective.restart}
        onClose={() => {
          setView({ kind: "list" });
          void reload();
        }}
        onConsentOutdated={() => {
          onConsentOutdated();
          setView({ kind: "setup" });
          void reload();
        }}
        onTokenInvalid={onTokenInvalid}
        onSwitchReservation={onSwitchReservation}
      />
    );
  }

  if (isAllDone(reservation)) {
    return (
      <DonePage
        client={client}
        portal={portal}
        reservation={reservation}
        timeZone={tz}
        roomCode={room}
        onTokenInvalid={onTokenInvalid}
        onSwitchReservation={onSwitchReservation}
        onAddGuest={async () => {
          const r = await run<Reservation>(
            client.PATCH("/public/guest/reservation", { body: { guestCount: Math.max(reservation.guestCount ?? 0, reservation.guests.length) + 1 } }),
          );
          if (r.ok) {
            apply(r);
            setView({ kind: "list" });
            window.scrollTo?.(0, 0);
            return null;
          }
          if (TOKEN_INVALID_CODES.has(r.code) || r.status === 401) {
            onTokenInvalid();
            return null;
          }
          return r.code;
        }}
      />
    );
  }

  return (
    <GuestList
      reservation={reservation}
      timeZone={tz}
      onOpenGuest={(guestId, index, opts) => setView({ kind: "wizard", guestId, index, restart: opts?.restart })}
      onEditSetup={() => setView({ kind: "setup" })}
      onRefresh={() => void reload()}
      onSwitchReservation={onSwitchReservation}
    />
  );
}
