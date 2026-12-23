import type { CSSProperties, ReactNode } from "react";
import { brandColors } from "../lib/color";
import { useI18n } from "../i18n";
import { LanguageSwitcher } from "./LanguageSwitcher";

export interface Brand {
  name: string;
  logoUrl?: string | null;
  primaryColor?: string;
  textOnPrimaryColor?: string;
}

/**
 * 房东品牌的外框（T20 设计规范 v0.1 第 6 节）：顶栏固定白底、上面一条 4px 主色线，Logo 和名称、语言切换；
 * 底部固定两行「運営：房东名」「Tech service by FaceSec」（房东不能改）。
 */
export function BrandFrame({ brand, children }: { brand?: Brand; children: ReactNode }) {
  const { t } = useI18n();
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
        {brand?.name ? <div>{t("common.operatedBy", { name: brand.name })}</div> : null}
        <div>Tech service by FaceSec</div>
      </footer>
    </div>
  );
}
