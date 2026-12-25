import { describe, expect, it } from "vitest";
import { assess, BestFrame, DEFAULT_THRESHOLDS, frameDiff, glareRatio, laplacianVariance, SteadyTimer, toGray, type Gray, type Rect } from "./metrics";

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
    const a = assess(g, g, "PASSPORT", INNER);
    expect(a.hint).toBe("glare");
    expect(a.zone).toBe("portrait");
    // 同一块反光在卡片的人像区外面、整框占比又不到上限 → 不算
    expect(assess(g, g, "CARD", INNER).zoneGlare.portrait).toBe(0);
    expect(glareRatio(g, INNER, 248)).toBeLessThan(DEFAULT_THRESHOLDS.glare);
  });

  it("マイナンバーカード（表）人像在左下：那里反光算人像区；驾照、在留卡人像在右（ISSUE-20261222-1619 T2 12/25）", () => {
    const leftLow: Rect = { x: INNER.x + 0.09 * INNER.w, y: INNER.y + 0.45 * INNER.h, w: 0.12 * INNER.w, h: 0.25 * INNER.h };
    const g = scene({ glare: leftLow });
    expect(assess(g, g, "MY_NUMBER_FRONT", INNER).zoneGlare.portrait).toBeGreaterThan(0);
    expect(assess(g, g, "DRIVERS_LICENSE", INNER).zoneGlare.portrait).toBe(0);
    expect(assess(g, g, "RESIDENCE_CARD", INNER).zoneGlare.portrait).toBe(0);
    const right: Rect = { x: INNER.x + 0.72 * INNER.w, y: INNER.y + 0.3 * INNER.h, w: 0.15 * INNER.w, h: 0.3 * INNER.h };
    const r = scene({ glare: right });
    expect(assess(r, r, "DRIVERS_LICENSE", INNER).zoneGlare.portrait).toBeGreaterThan(0);
    expect(assess(r, r, "MY_NUMBER_FRONT", INNER).zoneGlare.portrait).toBe(0);
    // 人像上反光，提示说的是人像（T2 #63 的例子）
    const face = scene({ glare: { x: INNER.x + 0.1 * INNER.w, y: INNER.y + 0.45 * INNER.h, w: 0.1 * INNER.w, h: 0.2 * INNER.h } });
    const a = assess(face, face, "MY_NUMBER_FRONT", INNER);
    expect(a.hint).toBe("glare");
    expect(a.zone).toBe("portrait");
  });

  it("晃动 → hold；第一帧没有上一帧也先等", () => {
    expect(assess(scene(), null, "PASSPORT", INNER).hint).toBe("hold");
    expect(assess(scene({ shift: 6 }), scene(), "PASSPORT", INNER).hint).toBe("hold");
    expect(frameDiff(scene(), scene())).toBe(0);
  });

  it("连续合格满 0.5 秒才自动拍；偶尔一帧不合格不算，连续两帧才重来", () => {
    const t = new SteadyTimer(500);
    expect(t.push(true, 0)).toBe(false);
    expect(t.push(true, 300)).toBe(false);
    expect(t.push(false, 400)).toBe(false);
    expect(t.running).toBe(true);
    expect(t.push(true, 500)).toBe(true);
    expect(t.push(false, 600)).toBe(false);
    expect(t.push(false, 700)).toBe(false);
    expect(t.running).toBe(false);
    expect(t.push(true, 800)).toBe(false);
    expect(t.push(true, 1300)).toBe(true);
  });

  it("挑最清楚的一帧：更清楚的才换", () => {
    const b = new BestFrame();
    expect(b.has).toBe(false);
    expect(b.offer({ sharpness: 300, mrzSharpness: 400 })).toBe(true);
    expect(b.offer({ sharpness: 250, mrzSharpness: 400 })).toBe(false);
    expect(b.offer({ sharpness: 320, mrzSharpness: 500 })).toBe(true);
    b.reset();
    expect(b.has).toBe(false);
  });
});

describe("拿在手里（ISSUE-20261222-1619）", () => {
  // 和 LiveCapture 一样：框外四边都留一圈
  const IN: Rect = { x: 0.14, y: 0.142, w: 0.72, h: 0.715 };
  const fwPx = IN.w * W;

  /** 杂乱背景上一张转了 angle°、宽为框宽 scale 倍的“护照资料页”（反向映射画，可复现） */
  function hand(opts: { angle: number; scale: number; dx?: number; glareMrz?: boolean; thumb?: "right" | "mrz" }) {
    const { angle, scale, dx = 0, glareMrz = false, thumb } = opts;
    const rgba = new Uint8ClampedArray(W * H * 4);
    let s = 7;
    const rnd = () => ((s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
    // 背景：几块偏蓝绿的圆（不像皮肤、没有和框平行的直线）
    const blobs = Array.from({ length: 9 }, () => ({ x: rnd() * W, y: rnd() * H, r: 30 + rnd() * 90, v: 40 + rnd() * 120 }));
    const dw = fwPx * scale;
    const dh = dw / (125 / 88);
    const cx = (IN.x + IN.w / 2) * W + dx;
    const cy = (IN.y + IN.h / 2) * H;
    const a = (angle * Math.PI) / 180;
    const cs = Math.cos(a);
    const sn = Math.sin(a);
    const ink = new Set<number>();
    for (let k = 0; k < 900; k++) ink.add(Math.floor((0.36 + rnd() * 0.58) * 80) * 1000 + Math.floor((0.1 + rnd() * 0.6) * 60));
    const at = (u: number, v: number) => ({ x: cx + cs * (u - 0.5) * dw - sn * (v - 0.5) * dh, y: cy + sn * (u - 0.5) * dw + cs * (v - 0.5) * dh });
    const t = thumb === "right" ? [at(0.93, 0.42), at(1.18, 0.45)] : thumb === "mrz" ? [at(0.3, 0.86), at(0.24, 1.3)] : null;
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        let r = 60;
        let g = 90;
        let b = 110;
        for (const bl of blobs)
          if ((x - bl.x) ** 2 + (y - bl.y) ** 2 < bl.r ** 2) {
            r = bl.v * 0.6;
            g = bl.v;
            b = bl.v * 1.1;
          }
        const px = x - cx;
        const py = y - cy;
        const u = (cs * px + sn * py) / dw + 0.5;
        const v = (-sn * px + cs * py) / dh + 0.5;
        if (u >= 0 && u <= 1 && v >= 0 && v <= 1) {
          r = 232;
          g = 228;
          b = 214;
          if (u > 0.03 && u < 0.33 && v > 0.16 && v < 0.74) r = g = b = 150;
          else if (v > 0.78 && v < 0.96 && u > 0.03 && u < 0.97 && Math.floor(u * 120) % 3 !== 0 && Math.floor(v * 40) % 2 === 0) r = g = b = 40;
          else if (ink.has(Math.floor(u * 80) * 1000 + Math.floor(v * 60))) r = g = b = 60;
          if (glareMrz && v > 0.8 && v < 0.95 && u > 0.3 && u < 0.6) r = g = b = 255;
        }
        if (t) {
          const ex = t[1]!.x - t[0]!.x;
          const ey = t[1]!.y - t[0]!.y;
          const k = Math.max(0, Math.min(1, ((x - t[0]!.x) * ex + (y - t[0]!.y) * ey) / (ex * ex + ey * ey)));
          if (Math.hypot(x - (t[0]!.x + k * ex), y - (t[0]!.y + k * ey)) < 0.04 * W) {
            r = 205;
            g = 150;
            b = 120;
          }
        }
        const i = (y * W + x) * 4;
        rgba[i] = r;
        rgba[i + 1] = g;
        rgba[i + 2] = b;
        rgba[i + 3] = 255;
      }
    return { gray: toGray(rgba, W, H), rgba };
  }

  it("斜 8°、杂乱背景 → 找到四个角，ok", () => {
    const f = hand({ angle: 8, scale: 0.92 });
    const a = assess(f, { gray: f.gray, quad: null }, "PASSPORT", IN);
    expect(a.sides).toBeGreaterThanOrEqual(3);
    expect(a.size!).toBeGreaterThan(0.85);
    expect(a.size!).toBeLessThan(1);
    expect(a.hint).toBe("ok");
  });
  it("离太远（只有框的一半）→ 靠近", () => {
    const f = hand({ angle: 0, scale: 0.5 });
    expect(assess(f, { gray: f.gray, quad: null }, "PASSPORT", IN).hint).toBe("closer");
  });
  it("离太近（比框大、出框）→ 离远一点", () => {
    const f = hand({ angle: 0, scale: 1.3 });
    expect(assess(f, { gray: f.gray, quad: null }, "PASSPORT", IN).hint).toBe("farther");
  });
  it("MRZ 上反光 → 说是 MRZ", () => {
    const f = hand({ angle: 0, scale: 0.92, glareMrz: true });
    const a = assess(f, { gray: f.gray, quad: null }, "PASSPORT", IN);
    expect(a.hint).toBe("glare");
    expect(a.zone).toBe("mrz");
  });
  it("拇指压在右边中间不算；从下边伸进来盖住 MRZ → 手指挡住了", () => {
    const ok = hand({ angle: 5, scale: 0.9, thumb: "right" });
    expect(assess(ok, { gray: ok.gray, quad: null }, "PASSPORT", IN).hint).toBe("ok");
    const bad = hand({ angle: 5, scale: 0.9, thumb: "mrz" });
    const a = assess(bad, { gray: bad.gray, quad: null }, "PASSPORT", IN);
    expect(a.hint).toBe("occluded");
    expect(a.zone).toBe("mrz");
  });
  it("拿稳按四个角算：挪 1 像素不算晃，挪 5% 框宽算晃", () => {
    const f0 = hand({ angle: 4, scale: 0.9 });
    const a0 = assess(f0, null, "PASSPORT", IN);
    const f1 = hand({ angle: 4, scale: 0.9, dx: 1 });
    expect(assess(f1, { gray: f0.gray, quad: a0.quad }, "PASSPORT", IN).hint).toBe("ok");
    const f2 = hand({ angle: 4, scale: 0.9, dx: Math.round(0.05 * fwPx) });
    expect(assess(f2, { gray: f0.gray, quad: a0.quad }, "PASSPORT", IN).hint).toBe("hold");
  });
});
