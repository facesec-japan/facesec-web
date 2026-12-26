/**
 * 证件实时取景的画面质量判断（ISSUE-20261210-1520 A 段；ISSUE-20261222-1619 远近、分区反光、拿在手里）。
 * 不用任何库，只在手机内存里算，不存、不传。
 *
 * 输入是“取景框＋外面一圈”缩小后的图（约 480 宽；灰度，另给 RGBA 用来认手指）。算这些：
 * - 证件四条边：在框四边附近找“沿一条直线、大多数地方同一个方向明暗交界”的线，允许 ±15° 倾斜，四边各找各的（有透视也行）；
 *   手指压住一段不要紧，字的边缘方向乱，凑不成一条线。找到 3 条以上就推出四个角。
 * - 远近：证件占框多大（太小→靠近，太大／出框→离远一点）
 * - 反光：过亮像素占比；人像、号码、护照 MRZ 按四个角对到证件上分开算，比整体更严
 * - 手指：从证件外面伸进来、像皮肤、又和证件底色不一样的一块，盖到人像、号码、MRZ 就提示
 * - 清晰度：证件那块的拉普拉斯方差；MRZ 单算（字小）
 * - 拿稳：四个角和上一帧比挪了多少（手持时比整帧差可靠）；找不到四个角时用整帧差
 * 阈值是初值，老板拿 iPhone 定（ISSUE-1619 第 4 条；页面加 capdebug=1 看每帧的度量）。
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

export interface Pt {
  x: number;
  y: number;
}
/** 左上、右上、右下、左下（像素，分析图坐标） */
export type Quad = [Pt, Pt, Pt, Pt];

export type DocKind = "PASSPORT" | "DRIVERS_LICENSE" | "MY_NUMBER_FRONT" | "RESIDENCE_CARD";
export type DocShape = "PASSPORT" | "CARD";
export type Zone = "portrait" | "number" | "mrz";

export interface Layout {
  aspect: number;
  /** 都是相对证件的比例 */
  portrait: Rect;
  number: Rect | null;
  mrz: Rect | null;
}

const ID1 = 85.6 / 54;
/** 各证件的人像、号码、MRZ 在哪（相对证件；位置略放宽，真机再调） */
export const LAYOUTS: Record<DocKind, Layout> = {
  // ICAO 9303 TD3 资料页 125 × 88 mm：人像在左，MRZ 在底下两行（号码也在 MRZ 里）
  PASSPORT: { aspect: 125 / 88, portrait: { x: 0.03, y: 0.16, w: 0.3, h: 0.58 }, number: null, mrz: { x: 0.02, y: 0.76, w: 0.96, h: 0.22 } },
  // 运転免許証：人像在右，「第 … 号」在左下
  DRIVERS_LICENSE: { aspect: ID1, portrait: { x: 0.66, y: 0.18, w: 0.31, h: 0.68 }, number: { x: 0.02, y: 0.58, w: 0.62, h: 0.18 }, mrz: null },
  // 在留カード：人像在右，番号在右上
  RESIDENCE_CARD: { aspect: ID1, portrait: { x: 0.66, y: 0.18, w: 0.31, h: 0.68 }, number: { x: 0.55, y: 0.02, w: 0.43, h: 0.15 }, mrz: null },
  // マイナンバーカード（表）：人像在左下（T2 12/24 15:42 照老板那张核过：字是正的，兔子标志在右上，生年月日和追记栏在人像右边；
  // 原来画在右边，客户现场重拍了 5 张，ISSUE-20261222-1619 T2 12/25 00:53）；照真卡量的 x 0.07–0.25、y 0.35–0.83 四边各放宽 0.02（T2 #63）；
  // 个人编号在背面，正面不查号码
  MY_NUMBER_FRONT: { aspect: ID1, portrait: { x: 0.05, y: 0.33, w: 0.22, h: 0.52 }, number: null, mrz: null },
};
/** 兼容：按形状取（护照／卡） */
export const LAYOUT: Record<DocShape, Layout> = { PASSPORT: LAYOUTS.PASSPORT, CARD: LAYOUTS.DRIVERS_LICENSE };

export interface Thresholds {
  /** 拉普拉斯方差下限（证件那块） */
  sharpness: number;
  /** MRZ 区的拉普拉斯方差下限（字小，要更清楚） */
  mrzSharpness: number;
  /** 过亮像素（≥ glareLevel）占比上限：整个证件 */
  glare: number;
  /** 人像、号码、MRZ 区里的上限（更严） */
  zoneGlare: number;
  glareLevel: number;
  /** 找不到四条边时退回老办法：框内平均梯度至少是框外边缘带的几倍 */
  presence: number;
  /** 框内平均梯度下限（太暗、对着白墙时为 0 附近） */
  minDetail: number;
  /** 找边：沿线法向梯度多大算“这一点是边”（缩半、模糊后的 0–255 图） */
  edge: number;
  /** 找边：一条线上至少多少比例的点是同一方向的边，才算找到（手指压住一段也够） */
  edgeCoverage: number;
  /** 证件宽高占框的比例下限：低于它提示靠近 */
  sizeMin: number;
  /** 上限：高于它提示离远一点 */
  sizeMax: number;
  /** 角可以出框多少（相对框宽、高）：斜着拿角自然会出框，拍的时候按证件实际外框留边裁 */
  overflow: number;
  /** 证件中心偏离框中心多少算没对准（相对框宽、高） */
  offCenter: number;
  /** 手指挡住号码、MRZ 的宽度比例上限（文字行挡掉一两个字就读不全） */
  occlusion: number;
  /** 手指盖住人像的面积比例上限 */
  portraitOcclusion: number;
  /** 四个角和上一帧比最多挪多少（相对框宽） */
  shake: number;
  /** 找不到四个角时：和上一帧的平均灰度差上限 */
  motion: number;
}

export const DEFAULT_THRESHOLDS: Thresholds = {
  sharpness: 120,
  mrzSharpness: 160,
  glare: 0.04,
  zoneGlare: 0.02,
  // 只算“过曝到顶”的像素：白纸在亮处也有 245–250，真正的反光是 253 以上一片
  glareLevel: 253,
  presence: 1.6,
  minDetail: 6,
  edge: 22,
  edgeCoverage: 0.5,
  sizeMin: 0.7,
  sizeMax: 1.08,
  overflow: 0.15,
  offCenter: 0.15,
  occlusion: 0.04,
  portraitOcclusion: 0.12,
  shake: 0.02,
  motion: 10,
};

/** 先告诉住客最要紧的那一件 */
export type Hint = "fitFrame" | "closer" | "farther" | "occluded" | "glare" | "hold" | "blur" | "ok";

export interface Assessment {
  hint: Hint;
  /** glare、occluded 时是哪一块（整体反光为 null） */
  zone: Zone | null;
  quad: Quad | null;
  /** 找到了几条边 */
  sides: number;
  /** 证件占框的比例（宽、高平均） */
  size: number | null;
  /** 角出框多少 */
  overflow: number | null;
  /** 中心偏多少 */
  offset: number | null;
  sharpness: number;
  mrzSharpness: number | null;
  glare: number;
  zoneGlare: Partial<Record<Zone, number>>;
  occlusion: Partial<Record<Zone, number>>;
  presence: number;
  detail: number;
  motion: number | null;
  shake: number | null;
}

export interface Frame {
  gray: Gray;
  /** 有的话用来认手指（和 gray 同尺寸） */
  rgba?: Uint8ClampedArray;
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

/** 缩一半（2×2 平均）再 3×3 平均：找边用，字的细节抹平一点 */
function halfBlur(g: Gray): Gray {
  const w = g.width >> 1;
  const h = g.height >> 1;
  const half = new Uint8Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = 2 * y * g.width + 2 * x;
      half[y * w + x] = (g.data[i]! + g.data[i + 1]! + g.data[i + g.width]! + g.data[i + g.width + 1]!) >> 2;
    }
  // 边上一圈照抄（不然图边会冒出假的“边”）
  const out = Uint8Array.from(half);
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      out[i] = Math.round(
        (half[i - w - 1]! + half[i - w]! + half[i - w + 1]! + half[i - 1]! + half[i]! + half[i + 1]! + half[i + w - 1]! + half[i + w]! + half[i + w + 1]!) / 9,
      );
    }
  return { data: out, width: w, height: h };
}

type Side = "top" | "right" | "bottom" | "left";
/** 一条边：上下边 y = c + (x − mid)·slope；左右边 x = c + (y − mid)·slope（像素，分析图坐标） */
interface Line {
  side: Side;
  c: number;
  slope: number;
  mid: number;
  coverage: number;
}

const ANGLES = Array.from({ length: 13 }, (_, i) => ((-15 + i * 2.5) * Math.PI) / 180);

/** 在框的一边附近找证件的边（缩半的图上找，结果换回分析图坐标） */
function findSide(h: Gray, side: Side, f: { x0: number; y0: number; x1: number; y1: number }, t: Thresholds): Line | null {
  const w = h.width;
  const d = h.data;
  const horizontal = side === "top" || side === "bottom";
  const fw = f.x1 - f.x0;
  const fh = f.y1 - f.y0;
  const size = horizontal ? fh : fw;
  // 框外找 20%、框内找 40%（证件小到一半也找得到）
  const edgePos = side === "top" ? f.y0 : side === "bottom" ? f.y1 : side === "left" ? f.x0 : f.x1;
  const inward = side === "top" || side === "left" ? 1 : -1;
  // 离图边留 3 像素（图边本身不算证件的边）
  const limit = horizontal ? h.height - 4 : w - 4;
  const cFrom = Math.max(3, Math.min(edgePos - 0.2 * size * inward, edgePos + 0.4 * size * inward));
  const cTo = Math.min(limit, Math.max(edgePos - 0.2 * size * inward, edgePos + 0.4 * size * inward));
  // 沿边取中间 70%（角上可能有手指、透视）
  const sFrom = Math.round(horizontal ? f.x0 + 0.15 * fw : f.y0 + 0.15 * fh);
  const sTo = Math.round(horizontal ? f.x1 - 0.15 * fw : f.y1 - 0.15 * fh);
  const mid = (sFrom + sTo) / 2;
  const cands: { c: number; slope: number; cov: number }[] = [];
  let best = 0;
  for (const a of ANGLES) {
    const slope = Math.tan(a);
    const cs = Math.cos(a);
    const sn = Math.sin(a);
    for (let c = Math.ceil(cFrom); c <= cTo; c++) {
      let n = 0;
      let pos = 0;
      let neg = 0;
      for (let s = sFrom; s <= sTo; s += 2) {
        const o = c + (s - mid) * slope;
        const oi = Math.round(o);
        const x = horizontal ? s : oi;
        const y = horizontal ? oi : s;
        if (x < 1 || y < 1 || x >= w - 1 || y >= h.height - 1) continue;
        const i = y * w + x;
        const gx = d[i + 1]! - d[i - 1]!;
        const gy = d[i + w]! - d[i - w]!;
        // 法向梯度：上下边是 (−sin, cos)，左右边是 (cos, −sin)
        const g = horizontal ? -sn * gx + cs * gy : cs * gx - sn * gy;
        if (g > t.edge) pos++;
        else if (g < -t.edge) neg++;
        n++;
      }
      if (n < 10) continue;
      const cov = Math.max(pos, neg) / n;
      if (cov >= t.edgeCoverage) cands.push({ c, slope, cov });
      if (cov > best) best = cov;
    }
  }
  if (cands.length === 0) return null;
  // 差不多强的里面取最外面那条（证件的实际边，不是里面印的线）
  const strong = cands.filter((x) => x.cov >= best * 0.85);
  const pick = strong.reduce((a, b) => ((b.c - a.c) * inward < 0 ? b : a));
  return { side, c: pick.c * 2, slope: pick.slope, mid: mid * 2, coverage: pick.cov };
}

/** 上下边和左右边的交点 */
function intersect(hz: Line, vt: Line): Pt {
  // y = ch + (x − mh)·sh；x = cv + (y − mv)·sv
  const x = (vt.c + (hz.c - hz.mid * hz.slope - vt.mid) * vt.slope) / (1 - hz.slope * vt.slope);
  return { x, y: hz.c + (x - hz.mid) * hz.slope };
}

const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);

/** 找证件四个角；找到 3 条边就按证件宽高比补第 4 条 */
export function findDocument(g: Gray, inner: Rect, aspect: number, t: Thresholds = DEFAULT_THRESHOLDS): { quad: Quad | null; sides: number } {
  const h = halfBlur(g);
  const f = { x0: (inner.x * g.width) / 2, y0: (inner.y * g.height) / 2, x1: ((inner.x + inner.w) * g.width) / 2, y1: ((inner.y + inner.h) * g.height) / 2 };
  const found: Partial<Record<Side, Line>> = {};
  for (const s of ["top", "right", "bottom", "left"] as const) {
    const l = findSide(h, s, f, t);
    if (l) found[s] = l;
  }
  const sides = Object.keys(found).length;
  if (sides < 3) return { quad: null, sides };
  let { top, bottom, left, right } = found;
  // 补缺的那条：和对边平行，隔开按宽高比算的距离
  if (!top || !bottom) {
    const a = left!;
    const b = right!;
    const known = (top ?? bottom)!;
    const wDoc = dist(intersect(known, a), intersect(known, b));
    const shift = (wDoc / aspect) * Math.hypot(1, known.slope);
    const other: Line = { ...known, side: top ? "bottom" : "top", c: known.c + (top ? shift : -shift) };
    top = top ?? other;
    bottom = bottom ?? other;
  } else if (!left || !right) {
    const known = (left ?? right)!;
    const hDoc = dist(intersect(top, known), intersect(bottom, known));
    const shift = hDoc * aspect * Math.hypot(1, known.slope);
    const other: Line = { ...known, side: left ? "right" : "left", c: known.c + (left ? shift : -shift) };
    left = left ?? other;
    right = right ?? other;
  }
  const quad: Quad = [intersect(top, left!), intersect(top, right!), intersect(bottom!, right!), intersect(bottom!, left!)];
  // 太歪、太小的不要（多半是背景里的线）
  const wTop = dist(quad[0], quad[1]);
  const wBot = dist(quad[3], quad[2]);
  const hL = dist(quad[0], quad[3]);
  const hR = dist(quad[1], quad[2]);
  const fwPx = inner.w * g.width;
  if (Math.min(wTop, wBot) < 0.3 * fwPx || Math.max(wTop, wBot) > 2 * Math.min(wTop, wBot) || Math.max(hL, hR) > 2 * Math.min(hL, hR)) return { quad: null, sides };
  const ratio = (wTop + wBot) / (hL + hR);
  if (ratio < aspect * 0.6 || ratio > aspect * 1.6) return { quad: null, sides };
  return { quad, sides };
}

/** 证件上的相对位置 → 分析图像素（双线性） */
export function docPoint(q: Quad, u: number, v: number): Pt {
  const top = { x: q[0].x + (q[1].x - q[0].x) * u, y: q[0].y + (q[1].y - q[0].y) * u };
  const bot = { x: q[3].x + (q[2].x - q[3].x) * u, y: q[3].y + (q[2].y - q[3].y) * u };
  return { x: top.x + (bot.x - top.x) * v, y: top.y + (bot.y - top.y) * v };
}

/** 证件上的一块 → 分析图里的外接矩形（比例） */
export function zoneRect(q: Quad, r: Rect, g: Gray): Rect {
  const ps = [docPoint(q, r.x, r.y), docPoint(q, r.x + r.w, r.y), docPoint(q, r.x + r.w, r.y + r.h), docPoint(q, r.x, r.y + r.h)];
  const x0 = Math.max(0, Math.min(...ps.map((p) => p.x)));
  const y0 = Math.max(0, Math.min(...ps.map((p) => p.y)));
  const x1 = Math.min(g.width, Math.max(...ps.map((p) => p.x)));
  const y1 = Math.min(g.height, Math.max(...ps.map((p) => p.y)));
  return { x: x0 / g.width, y: y0 / g.height, w: Math.max(0, x1 - x0) / g.width, h: Math.max(0, y1 - y0) / g.height };
}

function inQuad(q: Quad, x: number, y: number): boolean {
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const a = q[i]!;
    const b = q[(i + 1) % 4]!;
    const cross = (b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x);
    if (cross !== 0) {
      const s = cross > 0 ? 1 : -1;
      if (sign === 0) sign = s;
      else if (s !== sign) return false;
    }
  }
  return true;
}

function scaleQuad(q: Quad, k: number): Quad {
  const cx = (q[0].x + q[1].x + q[2].x + q[3].x) / 4;
  const cy = (q[0].y + q[1].y + q[2].y + q[3].y) / 4;
  return q.map((p) => ({ x: cx + (p.x - cx) * k, y: cy + (p.y - cy) * k })) as Quad;
}

/** YCbCr（BT.601） */
function ycc(r: number, g: number, b: number): [number, number, number] {
  return [0.299 * r + 0.587 * g + 0.114 * b, 128 - 0.1687 * r - 0.3313 * g + 0.5 * b, 128 + 0.5 * r - 0.4187 * g - 0.0813 * b];
}

/**
 * 手指盖住各区的比例：像皮肤（YCbCr 常用范围）、又和证件底色明显不同的像素，
 * 从证件外面一圈开始连通（手指都是从边上伸进来的），落在各区里的占比。缩一半算。
 */
export function occlusion(rgba: Uint8ClampedArray, g: Gray, q: Quad, layout: Layout): Partial<Record<Zone, number>> {
  const w = g.width >> 1;
  const h = g.height >> 1;
  const sx = (x: number) => Math.min(g.width - 1, x * 2);
  const at = (x: number, y: number) => {
    const i = (Math.min(g.height - 1, y * 2) * g.width + sx(x)) * 4;
    return ycc(rgba[i]!, rgba[i + 1]!, rgba[i + 2]!);
  };
  // 证件底色：证件中间偏右上一块里比平均亮的像素（纸，不是字）
  const qh = q.map((p) => ({ x: p.x / 2, y: p.y / 2 })) as Quad;
  let ny = 0;
  let sumY = 0;
  const samples: [number, number, number][] = [];
  for (let v = 0.25; v <= 0.6; v += 0.05)
    for (let u = 0.4; u <= 0.9; u += 0.05) {
      const p = docPoint(qh, u, v);
      const c = at(Math.round(p.x), Math.round(p.y));
      samples.push(c);
      sumY += c[0];
      ny++;
    }
  const meanY = sumY / Math.max(1, ny);
  const paper = samples.filter((c) => c[0] >= meanY);
  const pY = paper.reduce((s, c) => s + c[0], 0) / Math.max(1, paper.length);
  const pCb = paper.reduce((s, c) => s + c[1], 0) / Math.max(1, paper.length);
  const pCr = paper.reduce((s, c) => s + c[2], 0) / Math.max(1, paper.length);
  const skin = new Uint8Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const [Y, Cb, Cr] = at(x, y);
      // 皮肤：偏红（Cr 高）、不偏蓝；太暗的不算（深色桌面、阴影）
      const like = Y > 60 && Cr >= 138 && Cr <= 180 && Cb >= 77 && Cb <= 127;
      const differs = Math.abs(Cr - pCr) + Math.abs(Cb - pCb) > 14 || Math.abs(Y - pY) > 45;
      if (like && differs) skin[y * w + x] = 1;
    }
  // 种子：证件外面一圈（外扩 12%）里的皮肤
  const outer = scaleQuad(qh, 1.12);
  const seen = new Uint8Array(w * h);
  const queue: number[] = [];
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (skin[i] && inQuad(outer, x, y) && !inQuad(qh, x, y)) {
        seen[i] = 1;
        queue.push(i);
      }
    }
  for (let k = 0; k < queue.length && k < 40_000; k++) {
    const i = queue[k]!;
    const x = i % w;
    const y = (i / w) | 0;
    for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1]) {
      if (j >= 0 && skin[j] && !seen[j]) {
        seen[j] = 1;
        queue.push(j);
      }
    }
  }
  const out: Partial<Record<Zone, number>> = {};
  const zones: [Zone, Rect | null][] = [
    ["portrait", layout.portrait],
    ["number", layout.number],
    ["mrz", layout.mrz],
  ];
  for (const [z, r] of zones) {
    if (!r) continue;
    // 区里均匀取点：人像按面积；号码、MRZ 按“挡住的宽度”（一列里 35% 以上是手指就算这一列挡住）
    const cols = 48;
    const rows = 10;
    let area = 0;
    let n = 0;
    let blocked = 0;
    for (let ci = 0; ci < cols; ci++) {
      const u = r.x + ((ci + 0.5) / cols) * r.w;
      let hit = 0;
      let m = 0;
      for (let ri = 0; ri < rows; ri++) {
        const v = r.y + ((ri + 0.5) / rows) * r.h;
        const p = docPoint(qh, u, v);
        const x = Math.round(p.x);
        const y = Math.round(p.y);
        if (x < 0 || y < 0 || x >= w || y >= h) continue;
        m++;
        if (seen[y * w + x]) hit++;
      }
      n += m;
      area += hit;
      if (m > 0 && hit / m >= 0.35) blocked++;
    }
    out[z] = z === "portrait" ? (n === 0 ? 0 : area / n) : blocked / cols;
  }
  return out;
}

/**
 * 判断一帧。`frame.gray` 是“取景框＋外面一圈”的图：框占 `inner`（比例）。
 * `prev` 是上一帧的灰度和四个角（没有就 null）。
 */
export function assess(
  frame: Frame | Gray,
  prev: { gray: Gray; quad: Quad | null } | Gray | null,
  kind: DocKind | DocShape,
  inner: Rect,
  t: Thresholds = DEFAULT_THRESHOLDS,
): Assessment {
  const { gray: g, rgba } = "data" in frame ? { gray: frame, rgba: undefined } : frame;
  const p = prev === null ? null : "data" in prev ? { gray: prev, quad: null } : prev;
  const layout = kind === "CARD" ? LAYOUT.CARD : LAYOUTS[kind];
  const W = g.width;
  const H = g.height;
  const fx0 = inner.x * W;
  const fy0 = inner.y * H;
  const fw = inner.w * W;
  const fh = inner.h * H;

  const detail = meanGradient(g, inner);
  // 框外边缘带：上下两条（老办法，找不到四条边时用）
  const band = Math.max(0.02, inner.y * 0.8);
  const outside =
    (meanGradient(g, { x: inner.x, y: Math.max(0, inner.y - band), w: inner.w, h: band }) +
      meanGradient(g, { x: inner.x, y: Math.min(1 - band, inner.y + inner.h), w: inner.w, h: band })) /
    2;
  const presence = detail / Math.max(outside, 1);

  const { quad, sides } = findDocument(g, inner, layout.aspect, t);
  let size: number | null = null;
  let overflow: number | null = null;
  let offset: number | null = null;
  if (quad) {
    const wDoc = (dist(quad[0], quad[1]) + dist(quad[3], quad[2])) / 2;
    const hDoc = (dist(quad[0], quad[3]) + dist(quad[1], quad[2])) / 2;
    size = (wDoc / fw + hDoc / fh) / 2;
    overflow = Math.max(0, ...quad.map((c) => Math.max((fx0 - c.x) / fw, (c.x - fx0 - fw) / fw, (fy0 - c.y) / fh, (c.y - fy0 - fh) / fh)));
    const cx = (quad[0].x + quad[1].x + quad[2].x + quad[3].x) / 4;
    const cy = (quad[0].y + quad[1].y + quad[2].y + quad[3].y) / 4;
    offset = Math.max(Math.abs(cx - (fx0 + fw / 2)) / fw, Math.abs(cy - (fy0 + fh / 2)) / fh);
  }

  // 证件那块（找不到四个角就用框）
  const docRect: Rect = quad ? zoneRect(quad, { x: 0.04, y: 0.06, w: 0.92, h: 0.88 }, g) : inner;
  const sharpness = laplacianVariance(g, docRect);
  const mrzRect = layout.mrz ? (quad ? zoneRect(quad, layout.mrz, g) : { x: inner.x + layout.mrz.x * inner.w, y: inner.y + layout.mrz.y * inner.h, w: layout.mrz.w * inner.w, h: layout.mrz.h * inner.h }) : null;
  const mrzSharpness = mrzRect ? laplacianVariance(g, mrzRect) : null;
  const glare = glareRatio(g, quad ? zoneRect(quad, { x: 0, y: 0, w: 1, h: 1 }, g) : inner, t.glareLevel);
  const zoneGlare: Partial<Record<Zone, number>> = {};
  for (const z of ["portrait", "number", "mrz"] as const) {
    const r = layout[z];
    if (!r) continue;
    const zr = quad ? zoneRect(quad, r, g) : { x: inner.x + r.x * inner.w, y: inner.y + r.y * inner.h, w: r.w * inner.w, h: r.h * inner.h };
    zoneGlare[z] = glareRatio(g, zr, t.glareLevel);
  }
  const occ = quad && rgba ? occlusion(rgba, g, quad, layout) : {};
  const motion = p ? frameDiff(g, p.gray) : null;
  const shake = quad && p?.quad ? Math.max(...quad.map((c, i) => dist(c, p.quad![i]!))) / fw : null;

  let hint: Hint = "ok";
  let zone: Zone | null = null;
  /** 超过上限的区里比例最大的那个（limit 可以按区给） */
  const worst = (m: Partial<Record<Zone, number>>, limit: number | ((z: Zone) => number)): Zone | null => {
    let z: Zone | null = null;
    let v = 0;
    for (const k of ["portrait", "mrz", "number"] as const) {
      const x = m[k];
      const lim = typeof limit === "number" ? limit : limit(k);
      if (x !== undefined && x > lim && x - lim > v) {
        v = x - lim;
        z = k;
      }
    }
    return z;
  };
  if (detail < t.minDetail) hint = "fitFrame";
  else if (!quad) {
    // 找不到四条边：内容一直铺到框外多半是离太近；平放在纯色桌面上的老办法还认得就当在框里
    if (presence >= t.presence) hint = "ok";
    else hint = outside >= detail * 0.8 && detail >= t.minDetail * 2 ? "farther" : "fitFrame";
  } else if (size! < t.sizeMin) hint = "closer";
  else if (size! > t.sizeMax) hint = "farther";
  else if (overflow! > t.overflow || offset! > t.offCenter) hint = "fitFrame";
  if (hint === "ok" && (zone = worst(occ, (z) => (z === "portrait" ? t.portraitOcclusion : t.occlusion)))) hint = "occluded";
  if (hint === "ok") {
    zone = worst(zoneGlare, t.zoneGlare);
    if (zone || glare > t.glare) hint = "glare";
  }
  if (hint === "ok") {
    const moving = shake !== null ? shake > t.shake : motion === null || motion > t.motion;
    if (moving) hint = "hold";
    else if (sharpness < t.sharpness || (mrzSharpness !== null && mrzSharpness < t.mrzSharpness)) hint = "blur";
  }
  if (hint !== "glare" && hint !== "occluded") zone = null;
  return { hint, zone, quad, sides, size, overflow, offset, sharpness, mrzSharpness, glare, zoneGlare, occlusion: occ, presence, detail, motion, shake };
}

/** 连续合格多久才自动拍（毫秒）：手持时多看几帧，从里面挑最清楚的 */
export const STEADY_MS = 600;

/** 合格帧计时：连续合格满 STEADY_MS 返回 true；中间连续 2 帧不合格才重来（手持时偶尔一帧晃一下不算） */
export class SteadyTimer {
  private since: number | null = null;
  private misses = 0;
  constructor(
    private readonly ms = STEADY_MS,
    private readonly grace = 1,
  ) {}
  push(ok: boolean, now: number): boolean {
    if (!ok) {
      this.misses += 1;
      if (this.misses > this.grace) this.since = null;
      return false;
    }
    this.misses = 0;
    if (this.since === null) this.since = now;
    return now - this.since >= this.ms;
  }
  /** 正在数（有合格帧、还没被打断） */
  get running(): boolean {
    return this.since !== null;
  }
  reset() {
    this.since = null;
    this.misses = 0;
  }
}

/** 挑最清楚的一帧：合格帧里清晰度最高的那帧更新 best（调用方当场把全分辨率画面画下来） */
export class BestFrame {
  private score = -1;
  /** 这帧比目前最好的清楚吗（是的话记下分数） */
  offer(a: Pick<Assessment, "sharpness" | "mrzSharpness">): boolean {
    const s = a.sharpness + (a.mrzSharpness ?? 0) * 0.5;
    if (s <= this.score) return false;
    this.score = s;
    return true;
  }
  get has(): boolean {
    return this.score >= 0;
  }
  reset() {
    this.score = -1;
  }
}
