#!/usr/bin/env python3
"""
证件实时取景的假摄像头视频（ISSUE-20261222-1619）。只用 e2e/fixtures/doc-ok.mjpeg 里那张
虚构国 UTOPIA 的样例资料页（印着 SAMPLE / NOT A REAL DOCUMENT），不用任何真证件。

  python3 scripts/make-capture-fixtures.py      # 要 opencv-python、numpy

生成 e2e/fixtures/ 下：
  doc-handheld.mjpeg     拿在手里：倾斜 7°、轻微透视、杂乱背景、两个拇指压在边上（不挡人像、MRZ）、手抖
  doc-far.mjpeg          离太远：证件只占框宽一半
  doc-near.mjpeg         离太近：证件比框大、四边出框
  doc-finger-mrz.mjpeg   拿在手里，拇指盖住 MRZ
  doc-glare-mrz.mjpeg    平放，MRZ 上一片反光
Chrome 的 --use-file-for-fake-video-capture 读 .mjpeg：一帧一张 JPEG 连在一起，循环播放。
"""
import math
import pathlib

import cv2
import numpy as np

ROOT = pathlib.Path(__file__).resolve().parent.parent
FIX = ROOT / "e2e" / "fixtures"
W, H = 1080, 1440


def doc_texture() -> np.ndarray:
    cap = cv2.VideoCapture(str(FIX / "doc-ok.mjpeg"))
    ok, f = cap.read()
    assert ok, "读不到 doc-ok.mjpeg"
    g = cv2.cvtColor(f, cv2.COLOR_BGR2GRAY)
    cnts, _ = cv2.findContours((g > 150).astype(np.uint8), cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    x, y, w, h = cv2.boundingRect(max(cnts, key=cv2.contourArea))
    return f[y : y + h, x : x + w].copy()


def busy_background(seed: int) -> np.ndarray:
    """房间里拿在手上时的背景：渐变 + 一些色块和线（可复现）"""
    rng = np.random.default_rng(seed)
    yy, xx = np.mgrid[0:H, 0:W]
    bg = np.zeros((H, W, 3), np.float32)
    bg[..., 0] = 70 + 60 * xx / W
    bg[..., 1] = 80 + 50 * yy / H
    bg[..., 2] = 95 + 40 * (1 - xx / W)
    for _ in range(14):
        x0, y0 = rng.integers(0, W), rng.integers(0, H)
        w, h = rng.integers(80, 420), rng.integers(60, 380)
        col = rng.integers(30, 220, 3).tolist()
        cv2.rectangle(bg, (int(x0), int(y0)), (int(x0 + w), int(y0 + h)), col, -1)
    for _ in range(10):
        p1 = (int(rng.integers(0, W)), int(rng.integers(0, H)))
        p2 = (int(rng.integers(0, W)), int(rng.integers(0, H)))
        cv2.line(bg, p1, p2, rng.integers(20, 240, 3).tolist(), int(rng.integers(2, 8)))
    bg = cv2.GaussianBlur(bg, (0, 0), 3)  # 背景比证件远，稍微虚一点
    return np.clip(bg, 0, 255).astype(np.uint8)


def flat_background() -> np.ndarray:
    return np.full((H, W, 3), (39, 47, 58), np.uint8)


def doc_quad(width: float, angle_deg: float = 0.0, cx: float = W / 2, cy: float = H / 2, persp: float = 0.0, aspect: float = 1.42):
    """证件四个角（左上、右上、右下、左下）：宽 width 像素，转 angle，persp>0 时上边比下边窄一点"""
    h = width / aspect
    pts = np.array([[-width / 2 * (1 - persp), -h / 2], [width / 2 * (1 - persp), -h / 2], [width / 2, h / 2], [-width / 2, h / 2]], np.float32)
    a = math.radians(angle_deg)
    rot = np.array([[math.cos(a), -math.sin(a)], [math.sin(a), math.cos(a)]], np.float32)
    return (pts @ rot.T + np.array([cx, cy], np.float32)).astype(np.float32)


def place(bg: np.ndarray, doc: np.ndarray, quad: np.ndarray) -> np.ndarray:
    h, w = doc.shape[:2]
    src = np.array([[0, 0], [w, 0], [w, h], [0, h]], np.float32)
    m = cv2.getPerspectiveTransform(src, quad)
    warped = cv2.warpPerspective(doc, m, (W, H), flags=cv2.INTER_LINEAR)
    mask = cv2.warpPerspective(np.full((h, w), 255, np.uint8), m, (W, H))
    mask = cv2.GaussianBlur(mask, (3, 3), 0).astype(np.float32)[..., None] / 255
    out = bg.astype(np.float32) * (1 - mask) + warped.astype(np.float32) * mask
    return np.clip(out, 0, 255).astype(np.uint8)


def doc_point(quad: np.ndarray, u: float, v: float) -> tuple[float, float]:
    """证件上的相对位置 (u, v) → 画面坐标（双线性）"""
    tl, tr, br, bl = quad
    top = tl + (tr - tl) * u
    bot = bl + (br - bl) * u
    p = top + (bot - top) * v
    return float(p[0]), float(p[1])


def thumb(img: np.ndarray, tip: tuple[float, float], base: tuple[float, float], width: float) -> None:
    """拇指：从 base（证件外、手掌那边）伸到 tip（压在证件上），皮肤色、有一点阴影"""
    tip_a, base_a = np.array(tip), np.array(base)
    d = tip_a - base_a
    length = float(np.linalg.norm(d))
    ang = math.degrees(math.atan2(d[1], d[0]))
    center = tuple(((tip_a + base_a) / 2).astype(int).tolist())
    overlay = img.copy()
    # 影子
    cv2.ellipse(overlay, (center[0] + 6, center[1] + 8), (int(length / 2), int(width / 2)), ang, 0, 360, (40, 50, 70), -1)
    img[:] = cv2.addWeighted(overlay, 0.35, img, 0.65, 0)
    # 手指（BGR：偏暖的肤色），指甲一侧亮一点
    cv2.ellipse(img, center, (int(length / 2), int(width / 2)), ang, 0, 360, (120, 150, 205), -1)
    nail = tuple((tip_a - d / length * width * 0.45).astype(int).tolist())
    cv2.ellipse(img, nail, (int(width * 0.32), int(width * 0.26)), ang, 0, 360, (165, 185, 225), -1)
    # 手掌（画面外那边一大块）
    palm = tuple((base_a - d / length * width * 0.6).astype(int).tolist())
    cv2.circle(img, palm, int(width * 1.3), (110, 140, 195), -1)


def glare_blob(img: np.ndarray, center: tuple[float, float], rx: float, ry: float) -> None:
    mask = np.zeros(img.shape[:2], np.float32)
    cv2.ellipse(mask, (int(center[0]), int(center[1])), (int(rx), int(ry)), 0, 0, 360, 1.0, -1)
    mask = cv2.GaussianBlur(mask, (0, 0), 6)
    core = np.zeros_like(mask)
    cv2.ellipse(core, (int(center[0]), int(center[1])), (int(rx * 0.8), int(ry * 0.7)), 0, 0, 360, 1.0, -1)
    out = img.astype(np.float32) * (1 - mask[..., None]) + 255 * mask[..., None]
    out[core > 0] = 255
    img[:] = np.clip(out, 0, 255).astype(np.uint8)


def write_mjpeg(name: str, frames: list[np.ndarray]) -> None:
    with open(FIX / name, "wb") as f:
        for fr in frames:
            ok, buf = cv2.imencode(".jpg", fr, [cv2.IMWRITE_JPEG_QUALITY, 82])
            assert ok
            f.write(buf.tobytes())
    print(name, len(frames), "frames", (FIX / name).stat().st_size // 1024, "KB")


def handheld(doc: np.ndarray, *, finger_on_mrz: bool) -> list[np.ndarray]:
    bg = busy_background(7)
    frames = []
    # 手抖：每帧挪 1–3 像素、转 0.2°
    for k, (dx, dy, da) in enumerate([(0, 0, 0), (2, -1, 0.2), (-1, 2, -0.15), (1, 1, 0.1)]):
        q = doc_quad(930, 7 + da, W / 2 + dx, H / 2 + 20 + dy, persp=0.04)
        img = place(bg, doc, q)
        # 右手拇指压在右边中间（护照右边是文字，不挡人像、MRZ）
        thumb(img, doc_point(q, 0.93, 0.42), doc_point(q, 1.10, 0.48), 70)
        # 左手拇指压在左上角、人像上方
        thumb(img, doc_point(q, 0.08, 0.05), doc_point(q, -0.08, -0.06), 64)
        if finger_on_mrz:
            # 拇指从下边伸上来，盖住 MRZ 左半
            thumb(img, doc_point(q, 0.30, 0.84), doc_point(q, 0.22, 1.16), 84)
        frames.append(img)
        del k
    return frames


def main() -> None:
    doc = doc_texture()
    aspect = doc.shape[1] / doc.shape[0]
    write_mjpeg("doc-handheld.mjpeg", handheld(doc, finger_on_mrz=False))
    write_mjpeg("doc-finger-mrz.mjpeg", handheld(doc, finger_on_mrz=True))
    flat = flat_background()
    write_mjpeg("doc-far.mjpeg", [place(flat, doc, doc_quad(480, 0, aspect=aspect))] * 2)
    write_mjpeg("doc-near.mjpeg", [place(flat, doc, doc_quad(1320, 0, aspect=aspect))] * 2)
    q = doc_quad(886, 0, aspect=aspect)
    img = place(flat, doc, q)
    glare_blob(img, doc_point(q, 0.42, 0.88), 150, 46)
    write_mjpeg("doc-glare-mrz.mjpeg", [img, img])


if __name__ == "__main__":
    main()
