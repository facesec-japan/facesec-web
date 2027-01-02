import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { I18nProvider } from "../../i18n";
import ja from "../../i18n/ja.json";
import type { ApiClient, Schemas } from "../../lib/api";
import { FaceConsentStep } from "./FaceConsentStep";

type G = Schemas["Guest"];
const me = (over: Partial<G> = {}): G => ({ id: "g1", isPrimary: true, status: "ONLINE_DONE", fields: { fullName: "見本 花子" }, faceConsent: null, ...over }) as unknown as G;

function setup(version: string, guests: G[] = [me()]) {
  const PUT = vi.fn().mockResolvedValue({ data: {}, error: undefined, response: { ok: true, status: 200 } });
  const client = { PUT } as unknown as ApiClient;
  const onFace = vi.fn();
  render(
    <I18nProvider initial="ja">
      <FaceConsentStep client={client} guests={guests} propertyName="デモハウス" roomCode="101" method="FACE" single version={version} onFace={onFace} onPasscode={vi.fn()} onTokenInvalid={vi.fn()} />
    </I18nProvider>,
  );
  return { PUT, onFace };
}

afterEach(cleanup);

describe("刷脸同意 G8b：版本和字是同一份（0409）", () => {
  it("1.1：出「顔でチェックイン・解錠」的字，送 1.1", async () => {
    const { PUT, onFace } = setup("1.1");
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(ja["guest.faceConsent.ci.title"]);
    for (const box of screen.queryAllByRole("checkbox")) if (!(box as HTMLInputElement).checked) fireEvent.click(box);
    fireEvent.click(screen.getByRole("button", { name: ja["guest.faceConsent.ci.submit"] }));
    await waitFor(() => expect(onFace).toHaveBeenCalled());
    expect(PUT.mock.calls[0]![1].body).toEqual({ consent: true, version: "1.1" });
  });

  it("只同意过 1.0、现在要 1.1：重新送（不是当成已经同意）", async () => {
    const { PUT, onFace } = setup("1.1", [me({ faceConsent: { version: "1.0", at: "2027-01-01T00:00:00Z", withdrawnAt: null } })]);
    for (const box of screen.queryAllByRole("checkbox")) if (!(box as HTMLInputElement).checked) fireEvent.click(box);
    fireEvent.click(screen.getByRole("button", { name: ja["guest.faceConsent.ci.submit"] }));
    await waitFor(() => expect(onFace).toHaveBeenCalled());
    expect(PUT).toHaveBeenCalledTimes(1);
    expect(PUT.mock.calls[0]![1].body).toEqual({ consent: true, version: "1.1" });
  });

  it("这边没有字的版本（例如 1.2）：不出同意、不送，请重新打开", () => {
    const { PUT } = setup("1.2");
    expect(screen.getByTestId("face-consent-unknown").textContent).toContain(ja["guest.setup.consent.missing"]);
    expect(screen.queryByTestId("face-consent")).toBeNull();
    expect(PUT).not.toHaveBeenCalled();
  });
});
