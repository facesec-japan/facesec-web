import { PortalContext } from "./portalContext";
import { Component, lazy, Suspense, useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { useParams, useSearchParams } from "react-router";
import { BrandFrame } from "../../components/BrandFrame";
import { ErrorNotice, InfoNotice, Loading, Skeleton } from "../../components/Notice";
import { makeClient, run, type Schemas } from "../../lib/api";
import { currentDeviceEnv, isDesktop } from "../../lib/device";
import { useI18n } from "../../i18n";
import { MatchForm } from "./MatchForm";
import { PortalIntro } from "./PortalIntro";
import { parseLinkToken, parseRoom } from "./matchLogic";
import { useGuestSession } from "./session";
import { debugEnabled } from "./capture/debugFlag";

// 证件拍照调试（?capdebug=1）：拍照那页以外也能复制记录（ISSUE-20261222-1619）；平时不加载
const CaptureDebugCarry =
  import.meta.env.VITE_CAPDEBUG === "off" ? null : lazy(() => import("./capture/CaptureDebug").then((m) => ({ default: m.CaptureDebug.Carry })));

// 电脑打开时劝换手机的一屏（带二维码库），只在电脑上加载
const DesktopNotice = lazy(() => import("./DesktopNotice"));

// 对上预约以后的整段（证件取景、自拍、同意、完成页…）按需加载：第一屏只要对预约那一屏（首屏 JS 上限 150 KB）。
// 门户一到就在后台先取，住客按「予約を確認する」的时候多半已经到了
const loadFlow = () => import("./ReservationFlow");
const ReservationFlow = lazy(() => loadFlow().then((m) => ({ default: m.ReservationFlow })));

/** 分块没取到（断网、刚发了新版）：说一句，按了重新打开页面 */
class ChunkBoundary extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

type Portal = Schemas["PropertyPortal"];
type PortalState = { kind: "loading" } | { kind: "error"; code: string } | { kind: "ok"; portal: Portal };

/** 住客页：房间链接 /p/{物件短 ID}?room={房间码}（整栋不带 room；运营方重发的带 t） */
export function GuestApp() {
  const { property = "" } = useParams();
  const [search, setSearch] = useSearchParams();
  const room = parseRoom(search.get("room"));
  const linkToken = parseLinkToken(search.get("t"));
  const { lang, t, tError } = useI18n();
  const session = useGuestSession(property, room);
  // 电脑打开：对预约之前先劝换手机；点「このまま続ける」就照旧往下走（ISSUE-20261214-2327）
  // 什么都不带的 /p/{property}＝物件页（T20 P2）：先看介绍，按「宿泊者登録はこちら」再出对预约
  const [registering, setRegistering] = useState(false);
  // 对预约那一步出了整页的错（E3、E8）
  const [problem, setProblem] = useState(false);
  const [onDesktopAnyway, setOnDesktopAnyway] = useState(() => {
    const env = currentDeviceEnv();
    return !env || !isDesktop(env);
  });
  const desktopNotice = (
    <Suspense fallback={<Loading label={t("common.loading")} />}>
      <DesktopNotice onContinue={() => setOnDesktopAnyway(true)} />
    </Suspense>
  );

  // 物件页不带令牌；对上预约以后的接口带住客令牌。令牌或语言变了就换一个客户端
  const publicClient = useMemo(() => makeClient({ getLang: () => lang }), [lang]);
  const token = session.token?.token;
  const client = useMemo(() => makeClient({ getToken: () => token, getLang: () => lang }), [token, lang]);

  const [portal, setPortal] = useState<PortalState>({ kind: "loading" });
  // 同意书过期（CONSENT_REQUIRED）时重新取门户，拿现行版本的同意书
  const [portalRev, setPortalRev] = useState(0);
  useEffect(() => {
    let alive = true;
    void run<Portal>(publicClient.GET("/public/p/{property}", { params: { path: { property } } })).then((r) => {
      if (!alive) return;
      setPortal(r.ok ? { kind: "ok", portal: r.data } : { kind: "error", code: r.code });
    });
    return () => {
      alive = false;
    };
    // 语言变了重新取（publicClient 跟着 lang 换）：租户编辑的文案按 Accept-Language 选
  }, [publicClient, property, portalRev]);

  // 相册、视频的地址是有期限的签名地址（T4 #695 整点签，1〜2 小时）。页面开久了读不出来时，悄悄再取一次门户换新地址；
  // 取不到就算了（不换掉整页）
  const refreshMedia = useCallback(async () => {
    const r = await run<Portal>(publicClient.GET("/public/p/{property}", { params: { path: { property } } }));
    if (r.ok) setPortal({ kind: "ok", portal: r.data });
  }, [publicClient, property]);

  useEffect(() => {
    if (portal.kind === "ok") document.title = portal.portal.property.name;
  }, [portal]);
  useEffect(() => {
    if (portal.kind === "ok") void loadFlow().catch(() => undefined);
  }, [portal.kind]);

  if (portal.kind === "loading") {
    return (
      <BrandFrame>
        <Skeleton label={t("common.loading")} />
      </BrandFrame>
    );
  }
  if (portal.kind === "error") {
    return (
      <BrandFrame>
        <ErrorNotice>{portal.code === "NOT_FOUND" ? t("guest.portal.notFound") : tError(portal.code)}</ErrorNotice>
      </BrandFrame>
    );
  }

  const p = portal.portal;
  return (
    <PortalContext.Provider value={p}>
    <BrandFrame brand={p.tenant}>
      {session.token ? (
        <ChunkBoundary
          fallback={
            <ErrorNotice>
              {tError("NETWORK_ERROR")}{" "}
              <button type="button" className="link" onClick={() => window.location.reload()}>
                {t("common.retry")}
              </button>
            </ErrorNotice>
          }
        >
          <Suspense fallback={<Skeleton label={t("common.loading")} />}>
            <ReservationFlow
              client={client}
              portal={p}
              onTokenInvalid={session.invalidate}
              principalId={session.principal}
              onPrincipal={session.rememberPrincipal}
              onConsentOutdated={() => setPortalRev((n) => n + 1)}
              onSwitchReservation={() => {
                session.leave();
                // 运营方发的 t= 是那一笔的，别的预约对不上：从地址上拿掉（room= 留着）
                if (linkToken) {
                  const next = new URLSearchParams(search);
                  next.delete("t");
                  setSearch(next, { replace: true });
                }
                window.scrollTo?.(0, 0);
              }}
              room={room}
            />
          </Suspense>
        </ChunkBoundary>
      ) : (
        <>
          {/* 电脑：劝换手机的一屏。带 room=、t= 时放最上面；什么都不带的物件页先给人看介绍，放介绍后面（T20 验收 3） */}
          {onDesktopAnyway || !(room || linkToken) ? null : desktopNotice}
          {/* 带 room= 或 t= 的链接：来是为了登记，「ご予約の確認」放最上面、物件介绍收到下面（T20 G1，验收 12/23 先改 1） */}
          {room || linkToken ? null : <PortalIntro portal={p} room={room} onMediaExpired={refreshMedia} />}
          {onDesktopAnyway || room || linkToken ? null : desktopNotice}
          {/* 链接打开的第一屏也要看得到物件名和房间：二维码被换贴时住客能察觉（T11 12/23 19:06） */}
          {room || linkToken ? (
            <p className="match-place" data-testid="match-place">
              <strong>{p.property.name}</strong>
              {room ? <span className="room-badge">{t("guest.portal.room", { room })}</span> : null}
            </p>
          ) : null}
          {session.expired ? <InfoNotice>{t("guest.session.expired")}</InfoNotice> : null}
          {session.switched ? <InfoNotice>{t("guest.switch.notice")}</InfoNotice> : null}
          {!onDesktopAnyway ? null : room || linkToken || registering || session.expired || session.switched ? (
            <MatchForm client={publicClient} property={property} portal={p} room={room} linkToken={linkToken} onMatched={session.save} onProblem={setProblem} />
          ) : (
            <button type="button" className="primary" onClick={() => setRegistering(true)}>
              {t("guest.portal.register")}
            </button>
          )}
          {/* 预约已结束、链接锁了（E3、E8）时下面不接物件介绍（里面有「到着前に登録を」，和上面打架） */}
          {(room || linkToken) && !problem ? <PortalIntro portal={p} room={room} below onMediaExpired={refreshMedia} /> : null}
        </>
      )}
      {CaptureDebugCarry && debugEnabled() ? (
        <Suspense fallback={null}>
          <CaptureDebugCarry />
        </Suspense>
      ) : null}
    </BrandFrame>
    </PortalContext.Provider>
  );
}
