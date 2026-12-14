import { useMemo } from "react";
import { encode } from "uqr";
import { useI18n } from "../../i18n";

/**
 * 电脑打开住客页时的第一屏（ISSUE-20261214-2327）：劝换手机，给同一个房间链接的二维码；
 * 坚持用电脑的点「このまま続ける」照旧能做。只在电脑上按需加载（二维码库不进首屏）。
 */
export default function DesktopNotice({ onContinue }: { onContinue: () => void }) {
  const { t } = useI18n();
  const url = typeof window === "undefined" ? "" : window.location.origin + window.location.pathname + window.location.search;
  const qr = useMemo(() => {
    const r = encode(url, { ecc: "M", border: 2 });
    let d = "";
    r.data.forEach((row, y) =>
      row.forEach((dark, x) => {
        if (dark) d += `M${x} ${y}h1v1h-1z`;
      }),
    );
    return { size: r.size, d };
  }, [url]);

  return (
    <section className="card desktop-notice" data-testid="desktop-notice">
      <h2>{t("guest.desktop.title")}</h2>
      <p>{t("guest.desktop.why")}</p>
      <svg
        className="desktop-qr"
        viewBox={`0 0 ${qr.size} ${qr.size}`}
        role="img"
        aria-label={t("guest.desktop.qrAlt")}
        shapeRendering="crispEdges"
        data-testid="desktop-qr"
      >
        <rect width={qr.size} height={qr.size} fill="#fff" />
        <path d={qr.d} fill="#000" />
      </svg>
      <button className="secondary" type="button" onClick={onContinue}>
        {t("guest.desktop.continue")}
      </button>
    </section>
  );
}
