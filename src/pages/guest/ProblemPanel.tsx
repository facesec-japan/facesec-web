import type { ReactNode } from "react";
import { useI18n } from "../../i18n";
import { operatorPhone, usePortal } from "./portalContext";

/**
 * 出错时的整页提示（T20 页面清单 E1–E8，总览图 1b）：图标、在哪（物件和房间／第几位）、发生了什么、「このあと」、要按的。
 * 「運営者に電話する」要等契约有运营者电话（1.41.0 TenantBrand.operator）；在那之前「このあと」里写请联系运营者。
 */
export function ProblemPanel({
  icon,
  where,
  title,
  body,
  next,
  actions,
  testId,
  children,
}: {
  icon: keyof typeof ICONS;
  where?: string;
  title: string;
  body: string;
  next: string;
  actions?: ReactNode;
  testId?: string;
  children?: ReactNode;
}) {
  const { t } = useI18n();
  const phone = operatorPhone(usePortal());
  return (
    <section className="card problem" data-testid={testId} role="alert">
      <div className={`problem-icon ${icon}`} aria-hidden="true">
        {ICONS[icon]}
      </div>
      {where ? <p className="small muted problem-where">{where}</p> : null}
      <h1 className="screen-title">{title}</h1>
      <p>{body}</p>
      {children}
      <div className="problem-next">
        <h2>{t("guest.problem.next")}</h2>
        <p>{next}</p>
      </div>
      {phone || actions ? (
        <div className="problem-actions">
          {/* 「運営者に電話する」：契约 1.41.0 有运营者电话时才出（T20 1b） */}
          {phone ? (
            <a className="button-like primary" href={`tel:${phone.replace(/[^0-9+]/g, "")}`}>
              {t("guest.problem.call")}
            </a>
          ) : null}
          {actions}
        </div>
      ) : null}
    </section>
  );
}

const svg = (children: ReactNode) => (
  <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    {children}
  </svg>
);

/** Lucide（ISC）：clock、calendar-x、unlink、smartphone、scan-text、scan-face、wifi-off */
const ICONS = {
  offline: svg(
    <>
      <path d="M12 20h.01M8.5 16.43a5 5 0 0 1 7 0M2 8.82a15 15 0 0 1 4.17-2.65M10.66 5c4.01-.36 8.14.9 11.34 3.76M16.85 11.25a10 10 0 0 1 2.22 1.68M5 13a10 10 0 0 1 5.24-2.76M2 2l20 20" />
    </>,
  ),
  phone: svg(
    <>
      <rect width="14" height="20" x="5" y="2" rx="2" ry="2" />
      <path d="M12 18h.01" />
    </>,
  ),
  scan: svg(
    <>
      <path d="M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2M7 8h8M7 12h10M7 16h6" />
    </>,
  ),
  face: svg(
    <>
      <path d="M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2" />
      <path d="M8 14s1.5 2 4 2 4-2 4-2M9 9h.01M15 9h.01" />
    </>,
  ),
  wait: svg(
    <>
      <circle cx="12" cy="12" r="10" />
      <polyline points="12 6 12 12 16 14" />
    </>,
  ),
  ended: svg(
    <>
      <rect width="18" height="18" x="3" y="4" rx="2" />
      <path d="M16 2v4M8 2v4M3 10h18M10 14l4 4M14 14l-4 4" />
    </>,
  ),
  unlink: svg(
    <>
      <path d="m18.84 12.25 1.72-1.71h-.02a5.004 5.004 0 0 0-.12-7.07 5.006 5.006 0 0 0-6.95 0l-1.72 1.71" />
      <path d="m5.17 11.75-1.71 1.71a5.004 5.004 0 0 0 .12 7.07 5.006 5.006 0 0 0 6.95 0l1.71-1.71" />
      <path d="M8 2v3M2 8h3M16 22v-3M22 16h-3" />
    </>,
  ),
};
