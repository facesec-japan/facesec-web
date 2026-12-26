import type { CSSProperties, ReactNode } from "react";
import { brandColors } from "../lib/color";
import { useI18n } from "../i18n";
import { LanguageSwitcher } from "./LanguageSwitcher";

export interface Brand {
  name: string;
  logoUrl?: string | null;
  primaryColor?: string;
  textOnPrimaryColor?: string;
  /** 1.41.0 运营者（法1）：页脚「お困りのときは 電話」「運営：事業者名」 */
  operator?: { name: string; phone?: string | null; complaintContact?: { phone: string } | null } | null;
}

/**
 * 房东品牌的外框（T20 设计规范 v0.1 第 6 节）：顶栏固定白底、上面一条 4px 主色线，Logo 和名称、语言切换；
 * 底部固定两行「運営：房东名」「Tech service by FaceSec」（房东不能改）。
 */
/** 住客打给运营方的电话：苦情窗口优先，没有就用运营者的电话 */
export function operatorPhone(brand?: Brand): string | null {
  return brand?.operator?.complaintContact?.phone || brand?.operator?.phone || null;
}

export function BrandFrame({ brand, children }: { brand?: Brand; children: ReactNode }) {
  const { t } = useI18n();
  const helpPhone = operatorPhone(brand);
  const c = brandColors(brand?.primaryColor, brand?.textOnPrimaryColor);
  const style = {
    "--brand": c.primary,
    "--on-brand": c.onPrimary,
    "--brand-link": c.link,
    "--brand-link-decoration": c.linkUnderline ? "underline" : "none",
    "--brand-tint": c.tint,
  } as CSSProperties;
  return (
    <div className="frame" style={style}>
      <header className="brand-bar">
        <div className="brand-id">
          {brand?.logoUrl ? (
            <img className="brand-logo" src={brand.logoUrl} alt="" referrerPolicy="no-referrer" />
          ) : null}
          <span className="brand-name">{brand?.name ?? ""}</span>
        </div>
        <LanguageSwitcher />
      </header>
      <main className="content">{children}</main>
      <footer className="tech-footer">
        {helpPhone ? (
          <div className="help-phone">
            {t("common.helpPhone")}{" "}
            <a href={`tel:${helpPhone.replace(/[^0-9+]/g, "")}`}>
              <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.13.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.34 1.85.57 2.81.7A2 2 0 0 1 22 16.92z" />
              </svg>
              {helpPhone}
            </a>
          </div>
        ) : null}
        {brand?.name ? <div>{t("common.operatedBy", { name: brand.operator?.name || brand.name })}</div> : null}
        <div>Tech service by FaceSec</div>
      </footer>
    </div>
  );
}
