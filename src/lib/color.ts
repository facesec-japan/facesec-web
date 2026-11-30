const HEX = /^#[0-9a-fA-F]{6}$/;
export const DEFAULT_PRIMARY = "#1f2937";

function luminance(hex: string): number {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const [r, g, b] = c.map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastRatio(a: string, b: string): number {
  const [l1, l2] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (l1 + 0.05) / (l2 + 0.05);
}

/** 租户主色（不合法就用默认色）和它上面的文字色：平台给了且对比度够就用平台的，否则在黑白里选对比度高的 */
export function brandColors(primary: string | undefined, onPrimary: string | undefined): { primary: string; onPrimary: string } {
  const p = primary && HEX.test(primary) ? primary : DEFAULT_PRIMARY;
  if (onPrimary && HEX.test(onPrimary) && contrastRatio(p, onPrimary) >= 4.5) return { primary: p, onPrimary };
  return { primary: p, onPrimary: contrastRatio(p, "#ffffff") >= contrastRatio(p, "#000000") ? "#ffffff" : "#000000" };
}
