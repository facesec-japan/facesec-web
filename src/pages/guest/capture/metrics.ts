/**
 * 证件实时取景的画面质量判断（ISSUE-20261210-1520 A 段）。不用任何库，只在手机内存里算，不存、不传。
 *
 * 输入是取景框里缩小后的灰度图（约 480×340）。算四样：
 * - 清晰度：拉普拉斯方差（越大越清楚）
 * - 反光：过亮像素占比（整框、人像区分开算；人像区要给自拍比对用）
 * - 证件在不在框里：框内梯度强度对框外边缘带（证件有字和图案，桌面、手掌比较平）
 * - 拿稳没有：和上一帧的平均差
 * 阈值是初值，真机测试时调（ISSUE-1520：12/15–16 老板拿手机定）。
 */

export interface Rect {
  /** 都是 0–1 的比例，相对整张图 */
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Gray {
  data: Uint8Array;
  width: number;
  height: number;
}

export type DocShape = "PASSPORT" | "CARD";

/** 取景框里各区域的位置（相对取景框）。护照资料页人像在左、MRZ 在底下两行；日本的卡人像在右 */
export const LAYOUT: Record<DocShape, { aspect: number; portrait: Rect; mrz: Rect | null }> = {
  // ICAO 9303 TD3 资料页 125 × 88 mm
  PASSPORT: { aspect: 125 / 88, portrait: { x: 0.03, y: 0.16, w: 0.3, h: 0.58 }, mrz: { x: 0.02, y: 0.76, w: 0.96, h: 0.22 } },
  // ID-1 卡 85.6 × 54 mm（运転免許証、マイナンバーカード、在留カード）
  CARD: { aspect: 85.6 / 54, portrait: { x: 0.66, y: 0.18, w: 0.31, h: 0.68 }, mrz: null },
};

export interface Thresholds {
  /** 拉普拉斯方差下限（整框） */
  sharpness: number;
  /** MRZ 区的拉普拉斯方差下限（字小，要更清楚） */
  mrzSharpness: number;
  /** 过亮像素（≥ glareLevel）占比上限 */
  glare: number;
  portraitGlare: number;
  glareLevel: number;
  /** 框内平均梯度至少是框外边缘带的几倍，才算证件在框里 */
  presence: number;
  /** 框内平均梯度下限（太暗、对着白墙时为 0 附近） */
  minDetail: number;
  /** 和上一帧的平均灰度差上限 */
  motion: number;
}

export const DEFAULT_THRESHOLDS: Thresholds = {
  sharpness: 120,
  mrzSharpness: 160,
  glare: 0.04,
  portraitGlare: 0.02,
  // 只算“过曝到顶”的像素：白纸在亮处也有 245–250，真正的反光是 253 以上一片
  glareLevel: 253,
  presence: 1.6,
  minDetail: 6,
  motion: 6,
};

/** 先告诉住客最要紧的那一件 */
export type Hint = "fitFrame" | "glare" | "blur" | "hold" | "ok";

export interface Assessment {
  sharpness: number;
  mrzSharpness: number | null;
  glare: number;
  portraitGlare: number;
  presence: number;
  detail: number;
  motion: number | null;
  hint: Hint;
}

/** RGBA → 灰度（ITU-R BT.601 的整数近似） */
export function toGray(rgba: Uint8ClampedArray, width: number, height: number): Gray {
  const data = new Uint8Array(width * height);
  for (let i = 0, j = 0; j < data.length; i += 4, j++) {
    data[j] = (rgba[i]! * 77 + rgba[i + 1]! * 150 + rgba[i + 2]! * 29) >> 8;
  }
  return { data, width, height };
}

function px(r: Rect, g: Gray) {
  const x0 = Math.max(1, Math.floor(r.x * g.width));
  const y0 = Math.max(1, Math.floor(r.y * g.height));
  const x1 = Math.min(g.width - 1, Math.ceil((r.x + r.w) * g.width));
  const y1 = Math.min(g.height - 1, Math.ceil((r.y + r.h) * g.height));
  return { x0, y0, x1, y1 };
}

/** 4 邻域拉普拉斯的方差 */
export function laplacianVariance(g: Gray, r: Rect = { x: 0, y: 0, w: 1, h: 1 }): number {
  const { x0, y0, x1, y1 } = px(r, g);
  const w = g.width;
  const d = g.data;
  let n = 0;
  let sum = 0;
  let sum2 = 0;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const i = y * w + x;
      const v = d[i - 1]! + d[i + 1]! + d[i - w]! + d[i + w]! - 4 * d[i]!;
      sum += v;
      sum2 += v * v;
      n++;
    }
  }
  if (n === 0) return 0;
  const mean = sum / n;
  return sum2 / n - mean * mean;
}

/** 过亮像素占比 */
export function glareRatio(g: Gray, r: Rect, level: number): number {
  const { x0, y0, x1, y1 } = px(r, g);
  let n = 0;
  let hot = 0;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      if (g.data[y * g.width + x]! >= level) hot++;
      n++;
    }
  }
  return n === 0 ? 0 : hot / n;
}

/** 平均梯度强度（|dx| + |dy|） */
export function meanGradient(g: Gray, r: Rect): number {
  const { x0, y0, x1, y1 } = px(r, g);
  const w = g.width;
  const d = g.data;
  let n = 0;
  let s = 0;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const i = y * w + x;
      s += Math.abs(d[i + 1]! - d[i - 1]!) + Math.abs(d[i + w]! - d[i - w]!);
      n++;
    }
  }
  return n === 0 ? 0 : s / n;
}

/** 两帧的平均灰度差（同尺寸） */
export function frameDiff(a: Gray, b: Gray): number {
  if (a.data.length !== b.data.length) return Infinity;
  let s = 0;
  // 隔 3 个取 1 个，够用且快
  for (let i = 0; i < a.data.length; i += 3) s += Math.abs(a.data[i]! - b.data[i]!);
  return s / Math.ceil(a.data.length / 3);
}

/**
 * 判断一帧。`g` 是包含取景框和外面一圈边缘带的图：框占中间 `inner`（比例），框外是边缘带。
 */
export function assess(
  g: Gray,
  prev: Gray | null,
  shape: DocShape,
  inner: Rect,
  t: Thresholds = DEFAULT_THRESHOLDS,
): Assessment {
  const layout = LAYOUT[shape];
  const within = (r: Rect): Rect => ({ x: inner.x + r.x * inner.w, y: inner.y + r.y * inner.h, w: r.w * inner.w, h: r.h * inner.h });
  const detail = meanGradient(g, inner);
  // 框外边缘带：上下两条
  const band = Math.max(0.02, inner.y * 0.8);
  const outside =
    (meanGradient(g, { x: inner.x, y: 0, w: inner.w, h: band }) + meanGradient(g, { x: inner.x, y: 1 - band, w: inner.w, h: band })) / 2;
  const presence = detail / Math.max(outside, 1);
  const sharpness = laplacianVariance(g, inner);
  const mrzSharpness = layout.mrz ? laplacianVariance(g, within(layout.mrz)) : null;
  const glare = glareRatio(g, inner, t.glareLevel);
  const portraitGlare = glareRatio(g, within(layout.portrait), t.glareLevel);
  const motion = prev ? frameDiff(g, prev) : null;

  let hint: Hint = "ok";
  if (detail < t.minDetail || presence < t.presence) hint = "fitFrame";
  else if (glare > t.glare || portraitGlare > t.portraitGlare) hint = "glare";
  else if (motion === null || motion > t.motion) hint = "hold";
  else if (sharpness < t.sharpness || (mrzSharpness !== null && mrzSharpness < t.mrzSharpness)) hint = "blur";
  return { sharpness, mrzSharpness, glare, portraitGlare, presence, detail, motion, hint };
}

/** 连续合格多久才自动拍（毫秒） */
export const STEADY_MS = 500;

/** 合格帧计时：连续合格满 STEADY_MS 返回 true；中间有一帧不合格就重来 */
export class SteadyTimer {
  private since: number | null = null;
  constructor(private readonly ms = STEADY_MS) {}
  push(ok: boolean, now: number): boolean {
    if (!ok) {
      this.since = null;
      return false;
    }
    if (this.since === null) this.since = now;
    return now - this.since >= this.ms;
  }
  reset() {
    this.since = null;
  }
}
