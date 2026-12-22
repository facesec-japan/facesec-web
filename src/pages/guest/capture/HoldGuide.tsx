import { useI18n } from "../../../i18n";
import type { DocKind } from "./metrics";

/**
 * 怎么拿着拍（ISSUE-20261222-1619 第 3 条：护照很难平放，要支持拿在手里拍）。
 * 自己画的线条图，不是真证件：护照资料页摊开、另一页折到后面，拇指压在人像上方和右边，不挡人像和底下两行；
 * 卡拿住两端，不挡人像和号码。
 */
export function HoldGuide({ docType }: { docType: DocKind }) {
  const { t } = useI18n();
  const passport = docType === "PASSPORT";
  return (
    <div className="hold-guide" data-testid="hold-guide">
      <svg viewBox="0 0 120 84" role="img" aria-label={t("guest.capture.hold.alt")}>
        {passport ? (
          <>
            {/* 折到后面的那一页（只露出一点边） */}
            <path d="M14 14 L104 10 L106 66 L16 70 Z" fill="#d9d4c7" stroke="#9a957f" strokeWidth="1" />
            {/* 资料页 */}
            <rect x="10" y="16" width="96" height="58" rx="3" fill="#f3f0e6" stroke="#6b6757" strokeWidth="1.2" />
            {/* 人像 */}
            <rect x="15" y="25" width="24" height="31" fill="#c9ccd3" />
            <circle cx="27" cy="36" r="6" fill="#8f939c" />
            {/* 文字 */}
            {[27, 34, 41, 48].map((y) => (
              <rect key={y} x="45" y={y} width="50" height="3" fill="#b8b6ab" />
            ))}
            {/* 下面两行 */}
            <rect x="14" y="61" width="88" height="3" fill="#6b6757" />
            <rect x="14" y="67" width="88" height="3" fill="#6b6757" />
            {/* 拇指：左上（人像上方）、右边中间 */}
            <ellipse cx="18" cy="14" rx="9" ry="6" fill="#e2b99a" stroke="#b78c6c" strokeWidth="1" transform="rotate(-25 18 14)" />
            <ellipse cx="109" cy="40" rx="6" ry="10" fill="#e2b99a" stroke="#b78c6c" strokeWidth="1" />
            {/* 折回去的箭头 */}
            <path d="M100 6 C112 2 118 8 114 16" fill="none" stroke="#1f6f8b" strokeWidth="1.5" />
            <path d="M114 16 L110 12 M114 16 L117 11" stroke="#1f6f8b" strokeWidth="1.5" />
          </>
        ) : (
          <>
            <rect x="14" y="18" width="92" height="58" rx="6" fill="#f3f0e6" stroke="#6b6757" strokeWidth="1.2" />
            {/* 人像在右 */}
            <rect x="76" y="28" width="24" height="34" fill="#c9ccd3" />
            <circle cx="88" cy="40" r="6" fill="#8f939c" />
            {[28, 35, 42, 49].map((y) => (
              <rect key={y} x="20" y={y} width="50" height="3" fill="#b8b6ab" />
            ))}
            {/* 拇指：左边中间、下边中间（避开人像、号码） */}
            <ellipse cx="12" cy="46" rx="6" ry="10" fill="#e2b99a" stroke="#b78c6c" strokeWidth="1" />
            <ellipse cx="52" cy="78" rx="10" ry="6" fill="#e2b99a" stroke="#b78c6c" strokeWidth="1" />
          </>
        )}
      </svg>
      <p className="small">{t(passport ? "guest.capture.hold.passport" : "guest.capture.hold.card")}</p>
    </div>
  );
}
