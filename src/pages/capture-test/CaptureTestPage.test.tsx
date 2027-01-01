import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { I18nProvider } from "../../i18n";
import ja from "../../i18n/ja.json";

// 真的 LiveCapture 要相机：换成一个按钮，按了就像拍到一张（onCapture 拿到一张假图）
let lastCapture: ((jpeg: Blob) => Promise<unknown>) | null = null;
vi.mock("../guest/capture/LiveCapture", () => ({
  LiveCapture: (p: { docType: string; onCapture: (jpeg: Blob) => Promise<unknown> }) => {
    lastCapture = p.onCapture;
    return <div data-testid="live">{p.docType}</div>;
  },
}));
import { CaptureTestPage } from "./CaptureTestPage";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  lastCapture = null;
});

describe("证件拍照测试页（/capture-test?capdebug=1）", () => {
  it("写明不发送；选证件才开相机；拍到的图不上传（没有任何网络请求）", async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    render(
      <I18nProvider initial="ja">
        <CaptureTestPage />
      </I18nProvider>,
    );
    expect(screen.getByRole("note").textContent).toBe(ja["captureTest.noUpload"]);
    expect(screen.queryByTestId("live")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: ja["guest.doc.RESIDENCE_CARD"] }));
    expect(screen.getByTestId("live").textContent).toBe("RESIDENCE_CARD");
    const r = await lastCapture!(new Blob(["x"], { type: "image/jpeg" }));
    expect(r).toEqual({ ok: true });
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(await screen.findByTestId("capture-test-taken")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: ja["captureTest.again"] }));
    expect(screen.getByTestId("live").textContent).toBe("RESIDENCE_CARD");
  });
});
