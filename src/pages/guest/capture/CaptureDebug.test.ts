import { afterEach, describe, expect, it, vi } from "vitest";
import { debugEnabled } from "./CaptureDebug";

const at = (search: string) => vi.stubGlobal("location", { ...window.location, search });

describe("debugEnabled（证件拍照调试栏）", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("不设 VITE_CAPDEBUG：地址带 capdebug=1 才开", () => {
    at("?capdebug=1");
    expect(debugEnabled()).toBe(true);
    at("?room=101");
    expect(debugEnabled()).toBe(false);
    at("?capdebug=0");
    expect(debugEnabled()).toBe(false);
  });

  it('VITE_CAPDEBUG="off"（prod 构建）：地址带 capdebug=1 也不开', () => {
    vi.stubEnv("VITE_CAPDEBUG", "off");
    at("?capdebug=1");
    expect(debugEnabled()).toBe(false);
  });
});
