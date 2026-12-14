import { describe, expect, it } from "vitest";
import { isDesktop } from "./device";

const MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15";
const WIN = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1";
const ANDROID = "Mozilla/5.0 (Linux; Android 15; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36";
const mouse = { finePointer: true, hover: true };
const touch = { finePointer: false, hover: false };

describe("是不是电脑", () => {
  it("Mac、Windows 用鼠标 → 电脑；带触屏的 Windows 笔记本也算", () => {
    expect(isDesktop({ ua: MAC, maxTouchPoints: 0, ...mouse })).toBe(true);
    expect(isDesktop({ ua: WIN, maxTouchPoints: 0, ...mouse })).toBe(true);
    expect(isDesktop({ ua: WIN, maxTouchPoints: 10, ...mouse })).toBe(true);
  });

  it("手机、平板不算：iPhone、Android、报成 Mac 的 iPad（接了妙控板也不算）", () => {
    expect(isDesktop({ ua: IPHONE, maxTouchPoints: 5, ...touch })).toBe(false);
    expect(isDesktop({ ua: ANDROID, maxTouchPoints: 5, ...touch })).toBe(false);
    expect(isDesktop({ ua: MAC, maxTouchPoints: 5, ...touch })).toBe(false);
    expect(isDesktop({ ua: MAC, maxTouchPoints: 5, ...mouse })).toBe(false);
  });

  it("说不清的（没有鼠标、不能悬停）不劝", () => {
    expect(isDesktop({ ua: WIN, maxTouchPoints: 10, ...touch })).toBe(false);
  });
});
