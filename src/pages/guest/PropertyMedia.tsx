import { lazy, Suspense, useEffect, useRef, useState, type ReactNode, type Ref } from "react";
import { useI18n } from "../../i18n";
import type { Schemas } from "../../lib/api";

type Property = Schemas["PropertyPortal"]["property"];
export type Photo = { url: string; caption?: string };

// 看大图的那一层只有按了照片才用到，按需加载（首屏 JS 上限 150 KB）
const PhotoViewer = lazy(() => import("./PhotoViewer"));

/** 电脑：1 大 2 小（T20 民宿_写真と動画 v0.1 第 2 节）；手机：左右滑 */
const WIDE = "(min-width: 720px)";

function useWide(): boolean {
  const [wide, setWide] = useState(() => typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia(WIDE).matches);
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia(WIDE);
    const on = () => setWide(mq.matches);
    on();
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  return wide;
}

/**
 * 签名地址过期（读不出来）时请上面再取一次门户。整页 10 分钟最多一次：真坏了的图不会一直重取。
 * 新地址来了，照片的 key 里有地址，会重新读。
 */
const REFRESH_GAP_MS = 10 * 60 * 1000;
let lastRefresh = -Infinity;
export function askMediaRefresh(onExpired: (() => void) | undefined) {
  if (!onExpired || Date.now() - lastRefresh < REFRESH_GAP_MS) return;
  lastRefresh = Date.now();
  onExpired();
}

export function photosOf(property: Property): Photo[] {
  return property.photos ?? (property.photoUrls ?? []).map((url) => ({ url }));
}

/**
 * 物件相册（ISSUE-20261212-0530；契约 1.16.0；画面 T20 民宿_写真と動画 v0.1 第 2 节）。
 * 手机：第一张在最上面，右下角「1 / 8」，左右滑；电脑：1 大 2 小，第三张上写「ほか n枚」。按了开大图。
 * 第一张马上读，其余到了才读；先留好高度，读的时候页面不跳。没有照片时整块不出。不自动轮播。
 * 旧平台只有 photoUrls 时照样显示。图片不带 Referer（链接里有令牌）。
 */
export function PropertyPhotos({ property, onExpired }: { property: Property; onExpired?: () => void }) {
  const { t } = useI18n();
  const photos = photosOf(property);
  const wide = useWide();
  const strip = useRef<HTMLDivElement>(null);
  const tiles = useRef<(HTMLButtonElement | null)[]>([]);
  const [index, setIndex] = useState(0);
  const [open, setOpen] = useState<number | null>(null);
  const returnTo = useRef<number | null>(null);

  // 大图关了：焦点回到刚才那张（电脑上第 4 张以后回到「ほか n枚」那格），页面不动
  useEffect(() => {
    if (open !== null || returnTo.current === null) return;
    const at = returnTo.current;
    returnTo.current = null;
    tiles.current[wide ? Math.min(at, 2) : at]?.focus({ preventScroll: true });
  }, [open, wide]);

  if (photos.length === 0) return null;
  const total = photos.length;
  const alt = (i: number) => photos[i]!.caption ?? t("guest.portal.photoAlt", { name: property.name, n: i + 1, total });
  const alts = photos.map((_, i) => alt(i));

  const close = (at: number) => {
    returnTo.current = at;
    const el = strip.current;
    if (!wide && el && el.clientWidth > 0) {
      el.scrollTo({ left: at * el.clientWidth, behavior: "auto" });
      setIndex(at);
    }
    setOpen(null);
  };
  const onScroll = () => {
    const el = strip.current;
    if (!el || el.clientWidth === 0) return;
    setIndex(Math.min(total - 1, Math.max(0, Math.round(el.scrollLeft / el.clientWidth))));
  };
  const tile = (i: number, extra?: ReactNode) => (
    <Tile
      key={`${i}-${photos[i]!.url}`}
      photo={photos[i]!}
      alt={alts[i]!}
      eager={i === 0}
      onOpen={() => setOpen(i)}
      onBroken={() => askMediaRefresh(onExpired)}
      tileRef={(el) => void (tiles.current[i] = el)}
      extra={extra}
    />
  );

  const viewer =
    open !== null ? (
      <Suspense fallback={null}>
        <PhotoViewer photos={photos} alts={alts} start={open} onClose={close} onBroken={() => askMediaRefresh(onExpired)} />
      </Suspense>
    ) : null;

  if (wide) {
    const shown = Math.min(total, 3);
    return (
      <div className={`album-grid n${shown}`} data-testid="album" role="region" aria-label={t("guest.portal.photos")}>
        {photos.slice(0, shown).map((_, i) => tile(i, i === 2 && total > 3 ? <span className="album-more">{t("guest.portal.morePhotos", { n: total - 3 })}</span> : null))}
        {viewer}
      </div>
    );
  }
  return (
    <div className="album" data-testid="album">
      <div className="album-strip" ref={strip} onScroll={onScroll} role="region" aria-label={t("guest.portal.photos")}>
        {photos.map((ph, i) => (
          <figure key={`${i}-${ph.url}`} className="album-item">
            {tile(i)}
            {ph.caption ? <figcaption>{ph.caption}</figcaption> : null}
          </figure>
        ))}
      </div>
      {total > 1 ? (
        <p className="album-count" aria-hidden="true">
          {index + 1} / {total}
        </p>
      ) : null}
      {viewer}
    </div>
  );
}

function Tile({
  photo,
  alt,
  eager,
  onOpen,
  onBroken,
  tileRef,
  extra,
}: {
  photo: Photo;
  alt: string;
  eager: boolean;
  onOpen: () => void;
  onBroken: () => void;
  tileRef: Ref<HTMLButtonElement>;
  extra?: ReactNode;
}) {
  const { t } = useI18n();
  const [failed, setFailed] = useState(false);
  // 读不出来：灰底写一句，不挡下面的「宿泊者登録」
  if (failed) return <div className="album-failed">{t("guest.portal.photoFailed")}</div>;
  return (
    <button type="button" className="album-open" ref={tileRef} onClick={onOpen} aria-haspopup="dialog">
      <img
        src={photo.url}
        alt={alt}
        loading={eager ? "eager" : "lazy"}
        referrerPolicy="no-referrer"
        onError={() => {
          setFailed(true);
          onBroken();
        }}
      />
      {extra}
    </button>
  );
}

/** below：物件名是 h2（在「ご予約の確認」下面），视频的标题跟着降一级；否则物件名是 h1，这里用 h2（axe heading-order） */
export function PropertyVideo({ property, onExpired, below = false }: { property: Property; onExpired?: () => void; below?: boolean }) {
  const { t } = useI18n();
  const v = property.video;
  if (!v) return null;
  return (
    <div className="intro-video" data-testid="intro-video">
      {below ? <h3>{t("guest.portal.video")}</h3> : <h2 className="sub-title">{t("guest.portal.video")}</h2>}
      <video controls playsInline preload="metadata" poster={v.posterUrl} src={v.url} aria-label={t("guest.portal.video")} onError={() => askMediaRefresh(onExpired)}>
        {t("guest.portal.videoUnsupported")}
      </video>
    </div>
  );
}
