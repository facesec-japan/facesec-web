const HEX = /^#[0-9a-fA-F]{6}$/;
/** 房东没设主色时：平台蓝（T20 设计规范 v0.1 第 2 节） */
export const DEFAULT_PRIMARY = "#1765d1";
/** 正文色；主色当链接字对白不够 4.5 时改用它（加下划线） */
export const INK = "#303133";
/** 主色太浅、白字不够 4.5 时按钮上的深色字（设计规范第 6 节第 2 条） */
export const DARK_ON_PRIMARY = "#1f1a0e";

function luminance(hex: string): number {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const [r, g, b] = c.map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastRatio(a: string, b: string): number {
  const [l1, l2] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (l1 + 0.05) / (l2 + 0.05);
}

/** 主色混白（92% 白）：大面积的底用它，不用主色本身 */
export function tint(hex: string, white = 0.92): string {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return "#" + c.map((v) => Math.round(v * (1 - white) + 255 * white).toString(16).padStart(2, "0")).join("");
}

/**
 * 房东主色和由它算出来的几种颜色（设计规范第 6 节）：
 * - onPrimary：平台给了且对比度够就用；否则白字够 4.5 用白，不够用深色
 * - link：主色对白够 4.5 就用主色，不够用正文色（页面上再加下划线）
 * - tint：大面积底色
 */
export function brandColors(
  primary: string | undefined,
  onPrimary: string | undefined,
): { primary: string; onPrimary: string; link: string; linkUnderline: boolean; tint: string } {
  const p = primary && HEX.test(primary) ? primary.toLowerCase() : DEFAULT_PRIMARY;
  const on =
    onPrimary && HEX.test(onPrimary) && contrastRatio(p, onPrimary) >= 4.5
      ? onPrimary
      : contrastRatio(p, "#ffffff") >= 4.5
        ? "#ffffff"
        : DARK_ON_PRIMARY;
  const linkOk = contrastRatio(p, "#ffffff") >= 4.5;
  return { primary: p, onPrimary: on, link: linkOk ? p : INK, linkUnderline: !linkOk, tint: tint(p) };
}
