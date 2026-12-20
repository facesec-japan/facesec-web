import { useRef, useState } from "react";
import { useI18n } from "../../i18n";
import type { Schemas } from "../../lib/api";

type Property = Schemas["PropertyPortal"]["property"];

/**
 * 物件相册和介绍视频（ISSUE-20261216-1045 住7；契约 1.16.0）。
 * 相册：左右滑（scroll-snap），说明已按语言选好；第一张马上读，其余到了才读。
 * 视频：<video controls playsinline preload="metadata">，不自动播放。
 * 旧平台只有 photoUrls 时照样显示。图片、视频都不带 Referer（链接里有令牌）。
 */
export function PropertyPhotos({ property }: { property: Property }) {
  const { t } = useI18n();
  const photos = property.photos ?? (property.photoUrls ?? []).map((url) => ({ url }) as { url: string; caption?: string });
  const strip = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(0);
  if (photos.length === 0) return null;
  const onScroll = () => {
    const el = strip.current;
    if (!el || el.clientWidth === 0) return;
    setIndex(Math.min(photos.length - 1, Math.max(0, Math.round(el.scrollLeft / el.clientWidth))));
  };
  return (
    <div className="album" data-testid="album">
      <div className="album-strip" ref={strip} onScroll={onScroll} role="region" aria-label={t("guest.portal.photos")} tabIndex={0}>
        {photos.map((ph, i) => (
          <figure key={`${i}-${ph.url}`} className="album-item">
            <img src={ph.url} alt={ph.caption ?? t("guest.portal.photoN", { n: i + 1 })} loading={i === 0 ? "eager" : "lazy"} referrerPolicy="no-referrer" />
            {ph.caption ? <figcaption>{ph.caption}</figcaption> : null}
          </figure>
        ))}
      </div>
      {photos.length > 1 ? (
        <p className="album-count" aria-live="polite">
          {index + 1} / {photos.length}
        </p>
      ) : null}
    </div>
  );
}

export function PropertyVideo({ property }: { property: Property }) {
  const { t } = useI18n();
  const v = property.video;
  if (!v) return null;
  return (
    <div className="intro-video" data-testid="intro-video">
      <h3>{t("guest.portal.video")}</h3>
      <video controls playsInline preload="metadata" poster={v.posterUrl} src={v.url} aria-label={t("guest.portal.video")}>
        {t("guest.portal.videoUnsupported")}
      </video>
    </div>
  );
}
