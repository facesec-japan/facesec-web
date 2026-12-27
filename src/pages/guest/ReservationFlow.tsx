import { useCallback, useEffect, useState } from "react";
import { ErrorNotice, Skeleton } from "../../components/Notice";
import { run, type ApiClient, type ApiResult, type Schemas } from "../../lib/api";
import { useI18n } from "../../i18n";
import { DonePage } from "./DonePage";
import { GuestList } from "./GuestList";
import { GuestWizard } from "./GuestWizard";
import { SetupStep } from "./SetupStep";
import { TOKEN_INVALID_CODES } from "./session";
import { rememberFaceIntent } from "./faceConsent";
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
  /** 这台手机（这个会话）的「本人」：有了以后再加的人先出 G4（CR-20261224-1702，见 proxy.ts） */
  principalId?: string | null;
  onPrincipal?: (guestId: string | null) => void;
}

/** 对上预约以后：人数和同意 → 住客列表 → 每位住客登记 → 完成 */
export function ReservationFlow({ client, portal, onTokenInvalid, onConsentOutdated, room, onSwitchReservation, principalId, onPrincipal }: Props) {
  const { t, tError } = useI18n();
  const [reservation, setReservation] = useState<Reservation | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [view, setView] = useState<View>({ kind: "auto" });

  const apply = useCallback(
    (r: ApiResult<Reservation>) => {
      if (r.ok) {
        setReservation(r.data);
        setLoadError(null);
        // 登记还没完时看到的开门方式：是刷脸就记一笔（完成那一刻平台可能已经改成密码，见 faceConsent.ts）
        if (!isAllDone(r.data)) rememberFaceIntent(r.data.id, (r.data.doorMethod ?? "FACE") === "FACE");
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
  // 一览上按「最新の状態にする」没取到：说一句（断网时按了什么都不出，像钮坏了；ISSUE-20261225-0437 随手 1）。自动重读的不出
  const [refreshError, setRefreshError] = useState<string | null>(null);
  const refreshByHand = useCallback(async () => {
    setRefreshError(null);
    const r = await fetchReservation();
    apply(r);
    if (!r.ok && !(TOKEN_INVALID_CODES.has(r.code) || r.status === 401)) setRefreshError(r.code);
  }, [fetchReservation, apply]);

  // 开门时刻那张卡每分钟悄悄取一次：取不到就算了，不换成出错页
  const quietRefresh = useCallback(() => {
    void fetchReservation().then((r) => {
      if (r.ok) setReservation(r.data);
    });
  }, [fetchReservation]);

  // 回到这一页、手机重新亮起时自动取一次最新的（各自用手机登记：别人登记完了这里要看得到，T20 第 3 节）
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible") void reload();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
    };
  }, [reload]);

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
        principalId={principalId}
        onPrincipal={onPrincipal}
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
        onQuietRefresh={quietRefresh}
      />
    );
  }

  return (
    <GuestList
      reservation={reservation}
      timeZone={tz}
      onOpenGuest={(guestId, index, opts) => setView({ kind: "wizard", guestId, index, restart: opts?.restart })}
      onRefresh={() => void refreshByHand()}
      refreshError={refreshError ? tError(refreshError) : null}
      onSwitchReservation={onSwitchReservation}
      propertyName={portal.property.name}
    />
  );
}
