import { describe, expect, it } from "vitest";
import { assess, DEFAULT_THRESHOLDS, frameDiff, glareRatio, laplacianVariance, SteadyTimer, toGray, type Gray, type Rect } from "./metrics";

const W = 480;
const H = 340;
// 取景框在中间，上下留边缘带
const INNER: Rect = { x: 0.06, y: 0.12, w: 0.88, h: 0.76 };

/** 合成一张“证件在框里”的灰度图：框外是平的桌面，框内是有字有图案的卡面（伪随机、可复现） */
function scene(opts: { doc?: boolean; blur?: number; glare?: Rect; shift?: number; seed?: number } = {}): Gray {
  const { doc = true, blur = 0, glare, shift = 0, seed = 1 } = opts;
  const data = new Uint8Array(W * H).fill(90);
  let s = seed;
  const rnd = () => ((s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  if (doc) {
    const x0 = Math.floor(INNER.x * W) + shift, y0 = Math.floor(INNER.y * H);
    const x1 = Math.floor((INNER.x + INNER.w) * W) + shift, y1 = Math.floor((INNER.y + INNER.h) * H);
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) data[y * W + x] = 200;
    // “文字”：随机的深色小块
    for (let k = 0; k < 2600; k++) {
      const x = x0 + Math.floor(rnd() * (x1 - x0 - 3)), y = y0 + Math.floor(rnd() * (y1 - y0 - 3));
      for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 3; dx++) data[(y + dy) * W + x + dx] = 30;
    }
  }
  let g: Gray = { data, width: W, height: H };
  for (let i = 0; i < blur; i++) g = boxBlur(g);
  if (glare) {
    for (let y = Math.floor(glare.y * H); y < Math.floor((glare.y + glare.h) * H); y++)
      for (let x = Math.floor(glare.x * W); x < Math.floor((glare.x + glare.w) * W); x++) g.data[y * W + x] = 255;
  }
  return g;
}

function boxBlur(g: Gray): Gray {
  const out = new Uint8Array(g.data.length);
  for (let y = 1; y < g.height - 1; y++)
    for (let x = 1; x < g.width - 1; x++) {
      let s = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) s += g.data[(y + dy) * g.width + x + dx]!;
      out[y * g.width + x] = Math.round(s / 9);
    }
  return { data: out, width: g.width, height: g.height };
}

describe("证件取景的画面判断", () => {
  it("RGBA → 灰度", () => {
    const g = toGray(new Uint8ClampedArray([255, 255, 255, 255, 0, 0, 0, 255]), 2, 1);
    expect([...g.data]).toEqual([255, 0]);
  });

  it("清楚、无反光、拿稳 → ok", () => {
    const a = assess(scene(), scene(), "PASSPORT", INNER);
    expect(a.hint).toBe("ok");
    expect(a.sharpness).toBeGreaterThan(DEFAULT_THRESHOLDS.sharpness);
  });

  it("框里没有证件 → 请对准框", () => {
    expect(assess(scene({ doc: false }), scene({ doc: false }), "PASSPORT", INNER).hint).toBe("fitFrame");
  });

  it("模糊 → blur；模糊越重拉普拉斯方差越小", () => {
    const sharp = laplacianVariance(scene(), INNER);
    const soft = laplacianVariance(scene({ blur: 3 }), INNER);
    expect(soft).toBeLessThan(sharp / 3);
    const b = scene({ blur: 4 });
    expect(assess(b, b, "CARD", INNER).hint).toBe("blur");
  });

  it("人像区反光 → glare（护照人像在左、卡片人像在右）", () => {
    const left: Rect = { x: INNER.x + 0.05 * INNER.w, y: INNER.y + 0.3 * INNER.h, w: 0.15 * INNER.w, h: 0.2 * INNER.h };
    const g = scene({ glare: left });
    expect(assess(g, g, "PASSPORT", INNER).hint).toBe("glare");
    // 同一块反光在卡片的人像区外面、整框占比又不到上限 → 不算
    expect(assess(g, g, "CARD", INNER).portraitGlare).toBe(0);
    expect(glareRatio(g, INNER, 248)).toBeLessThan(DEFAULT_THRESHOLDS.glare);
  });

  it("晃动 → hold；第一帧没有上一帧也先等", () => {
    expect(assess(scene(), null, "PASSPORT", INNER).hint).toBe("hold");
    expect(assess(scene({ shift: 6 }), scene(), "PASSPORT", INNER).hint).toBe("hold");
    expect(frameDiff(scene(), scene())).toBe(0);
  });

  it("连续合格满 0.5 秒才自动拍，中间断了重来", () => {
    const t = new SteadyTimer(500);
    expect(t.push(true, 0)).toBe(false);
    expect(t.push(true, 300)).toBe(false);
    expect(t.push(false, 400)).toBe(false);
    expect(t.push(true, 500)).toBe(false);
    expect(t.push(true, 1000)).toBe(true);
  });
});
