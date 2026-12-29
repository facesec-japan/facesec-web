import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { useI18n } from "../../i18n";
import type { Photo } from "./PropertyMedia";

/**
 * 看大图（T20 民宿_写真と動画 v0.1 第 2 节，画板 PubPhotos）：深色底，左右箭头、键盘 ← →、Esc 关、手机左右滑；
 * 「2 / 8」读屏听得到；说明在下面。关了由 PropertyPhotos 把焦点放回刚才那张。
 * 用 <dialog> showModal：后面的页面不能点、Tab 不会跑出去，Esc 由浏览器关。
 */
export default function PhotoViewer({
  photos,
  alts,
  start,
  onClose,
  onBroken,
}: {
  photos: Photo[];
  alts: string[];
  start: number;
  onClose: (at: number) => void;
  /** 读不出来（签名地址过期）：请上面换新地址 */
  onBroken?: () => void;
}) {
  const { t } = useI18n();
  const dlg = useRef<HTMLDialogElement>(null);
  const strip = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(start);
  const at = useRef(start);
  const total = photos.length;

  useEffect(() => {
    const d = dlg.current;
    if (d && !d.open) d.showModal();
    const el = strip.current;
    if (el) el.scrollTo({ left: start * el.clientWidth, behavior: "auto" });
    // 开着的时候后面的页面不滚，关了回到原来的位置
    const root = document.documentElement;
    const before = root.style.overflow;
    root.style.overflow = "hidden";
    return () => {
      root.style.overflow = before;
    };
    // 只在打开时跑一次
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const go = (i: number) => {
    const el = strip.current;
    if (!el || i < 0 || i >= total) return;
    const still = typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollTo({ left: i * el.clientWidth, behavior: still ? "auto" : "smooth" });
  };
  const onScroll = () => {
    const el = strip.current;
    if (!el || el.clientWidth === 0) return;
    const i = Math.min(total - 1, Math.max(0, Math.round(el.scrollLeft / el.clientWidth)));
    if (i !== at.current) {
      at.current = i;
      setIndex(i);
    }
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      e.preventDefault();
      go(at.current + (e.key === "ArrowLeft" ? -1 : 1));
    }
  };

  return (
    <dialog ref={dlg} className="viewer" aria-label={t("guest.portal.photos")} data-testid="viewer" onKeyDown={onKey} onClose={() => onClose(at.current)}>
      <div className="viewer-top">
        <p className="viewer-count" aria-live="polite">
          <span aria-hidden="true">
            {index + 1} / {total}
          </span>
          <span className="visually-hidden">{t("guest.portal.photoPos", { n: index + 1, total })}</span>
        </p>
        <button type="button" className="viewer-close" onClick={() => dlg.current?.close()} aria-label={t("guest.portal.viewerClose")}>
          <Icon d="M6 6l12 12M18 6L6 18" />
        </button>
      </div>
      {/* 能滑的那一条要能用键盘到（axe scrollable-region-focusable）；← → 在整个对话框上都管用 */}
      <div className="viewer-strip" ref={strip} onScroll={onScroll} tabIndex={0} role="region" aria-label={t("guest.portal.photos")}>
        {photos.map((ph, i) => (
          <figure key={`${i}-${ph.url}`} className="viewer-item" aria-hidden={i !== index}>
            <img src={ph.url} alt={alts[i]} loading={Math.abs(i - start) <= 1 ? "eager" : "lazy"} referrerPolicy="no-referrer" onError={onBroken} />
            {ph.caption ? <figcaption>{ph.caption}</figcaption> : null}
          </figure>
        ))}
      </div>
      {total > 1 ? (
        <>
          <button type="button" className="viewer-nav prev" onClick={() => go(at.current - 1)} aria-disabled={index === 0} aria-label={t("guest.portal.viewerPrev")}>
            <Icon d="M15 5l-7 7 7 7" />
          </button>
          <button type="button" className="viewer-nav next" onClick={() => go(at.current + 1)} aria-disabled={index === total - 1} aria-label={t("guest.portal.viewerNext")}>
            <Icon d="M9 5l7 7-7 7" />
          </button>
        </>
      ) : null}
    </dialog>
  );
}

/** 「×」「‹」「›」用文字画在圆圈里会偏，换成 SVG（T20 12/26 16:38） */
function Icon({ d }: { d: string }) {
  return (
    <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="2.25" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d={d} />
    </svg>
  );
}
