import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { CaptureDebug, CSV_HEADER, debugEnabled, debugStore, toCsvLine } from "./CaptureDebug";
import type { Assessment } from "./metrics";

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

// 1/1：调试记录离开拍照那页也能复制（ISSUE-20261222-1619，12/30、1/1 老板都是走完了才发现拿不到）

const fakeA = {
  hint: "glare", zone: "portrait", sides: 4, size: 0.5, overflow: 0, offset: 0.1, sharpness: 120, mrzSharpness: 80, glare: 0.01,
  zoneGlare: { portrait: 0.02, number: 0, mrz: 0 }, occlusion: { portrait: 0, number: 0, mrz: 0 }, shake: 0.001, motion: 1, presence: 0.9, detail: 10,
} as unknown as Assessment;

describe("调试记录带证件种类、换页也能复制", () => {
  afterEach(() => {
    cleanup();
    debugStore.log = [];
    debugStore.panelOpen = 0;
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("CSV 最后一列是 doc（护照、在留卡一次复制也分得开）", () => {
    expect(CSV_HEADER.split(",").at(-1)).toBe("doc");
    const line = toCsvLine({ t: 1, scene: "反射", doc: "RESIDENCE_CARD", a: fakeA });
    expect(line.split(",")).toHaveLength(CSV_HEADER.split(",").length);
    expect(line.endsWith(",RESIDENCE_CARD")).toBe(true);
    expect(toCsvLine({ t: 1, scene: "", a: fakeA }).endsWith(",")).toBe(true);
  });

  it("拍照那页以外：有记录就出「調査ログ N 行」，按「コピー」复制全部；没记录不出", async () => {
    const { container, unmount } = render(<CaptureDebug.Carry />);
    expect(container.textContent).toBe("");
    unmount();
    debugStore.log = [
      { t: 1, scene: "反射", doc: "PASSPORT", a: fakeA },
      { t: 2, scene: "指", doc: "RESIDENCE_CARD", a: fakeA },
    ];
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
    render(<CaptureDebug.Carry />);
    expect(screen.getByTestId("cap-debug-carry").textContent).toContain("調査ログ 2 行");
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "コピー" })));
    const text = writeText.mock.calls[0]![0] as string;
    expect(text.split("\n")).toHaveLength(3);
    expect(text).toContain(",PASSPORT");
    expect(screen.getByTestId("cap-debug-carry").textContent).toContain("2 行コピー");
  });

  it("拍照那页开着（那里已经有「コピー」）：条不出", () => {
    debugStore.log = [{ t: 1, scene: "反射", doc: "PASSPORT", a: fakeA }];
    debugStore.panelOpen = 1;
    const { container } = render(<CaptureDebug.Carry />);
    expect(container.textContent).toBe("");
  });
});
