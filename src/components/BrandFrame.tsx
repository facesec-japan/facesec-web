import type { CSSProperties, ReactNode } from "react";
import { brandColors } from "../lib/color";
import { LanguageSwitcher } from "./LanguageSwitcher";

export interface Brand {
  name: string;
  logoUrl?: string | null;
  primaryColor?: string;
  textOnPrimaryColor?: string;
}

/** 租户品牌的外框：顶部 Logo 和名称、语言切换；底部固定 “Tech service by FaceSec”（租户不能改） */
export function BrandFrame({ brand, children }: { brand?: Brand; children: ReactNode }) {
  const { primary, onPrimary } = brandColors(brand?.primaryColor, brand?.textOnPrimaryColor);
  const style = { "--brand": primary, "--on-brand": onPrimary } as CSSProperties;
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
      <footer className="tech-footer">Tech service by FaceSec</footer>
    </div>
  );
}
