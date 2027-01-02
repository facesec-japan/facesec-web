import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { I18nProvider } from "../../i18n";
import ja from "../../i18n/ja.json";
import type { Schemas } from "../../lib/api";
import { CheckinGuide, checkinModeOf } from "./CheckinGuide";
import { outdatedFaceConsent, requiredFaceVersion } from "./faceConsent";

type R = Schemas["GuestReservation"];
type G = Schemas["Guest"];

const guest = (over: Partial<G>): G => ({ id: "g1", isPrimary: true, status: "ONLINE_DONE", fields: { fullName: "見本 花子" }, faceConsent: null, ...over }) as unknown as G;
const resv = (over: Partial<R>): R => ({ id: "r1", guests: [guest({})], doorMethod: "FACE", ...over }) as unknown as R;
const show = (r: R, method = "FACE", extra: Partial<Parameters<typeof CheckinGuide>[0]> = {}) =>
  render(
    <I18nProvider initial="ja">
      <CheckinGuide reservation={r} method={method} timeZone="Asia/Tokyo" {...extra} />
    </I18nProvider>,
  );

afterEach(cleanup);

describe("到店チェックイン那一段（0409，T20 G9c／G9d／G10b）", () => {
  it("OFF、没带（旧服务端）都不出", () => {
    expect(checkinModeOf({})).toBe("OFF");
    const { container } = show(resv({ checkinMode: "OFF" }));
    expect(container.textContent).toBe("");
    cleanup();
    expect(show(resv({})).container.textContent).toBe("");
  });

  it("全員（G9c）：三步、「お一人ずつ」、名单写谁做了（时刻）谁没做", () => {
    const r = resv({
      checkinMode: "EACH",
      guests: [guest({ id: "a", checkedInAt: "2027-01-04T06:42:00Z" }), guest({ id: "b", isPrimary: false, fields: { fullName: "見本 太郎" }, checkedInAt: null })],
    });
    show(r);
    const g = screen.getByTestId("checkin-guide");
    expect(g.textContent).toContain(ja["guest.checkin.title"]);
    expect(g.querySelectorAll("ol.steps > li")).toHaveLength(3);
    expect(g.textContent).toContain(ja["guest.checkin.note.each"]);
    const list = screen.getByTestId("checkin-list");
    expect(list.textContent).toContain("見本 花子");
    expect(list.textContent).toContain("チェックイン済み（15:42）");
    expect(list.textContent).toContain(`見本 太郎${ja["guest.checkin.status.not"]}`);
  });

  it("1人（G9d）：三步、「どなたかお一人」、没有名单", () => {
    show(resv({ checkinMode: "ONE" }));
    expect(screen.getByTestId("checkin-guide").textContent).toContain(ja["guest.checkin.note.one"]);
    expect(screen.queryByTestId("checkin-list")).toBeNull();
  });

  it("密码（G10b）：四步，第 2 步出码、第 3 步选名字", () => {
    show(resv({ checkinMode: "EACH", doorMethod: "PASSCODE" }), "PASSCODE", { passcode: "7K4P2X" });
    const g = screen.getByTestId("checkin-guide");
    expect(g.querySelectorAll("ol.steps > li")).toHaveLength(4);
    expect(screen.getByTestId("checkin-passcode").textContent).toBe("7K4P2X");
    expect(g.textContent).toContain(ja["guest.checkin.step.name"]);
  });

  it("名单页（compact）：步骤照出，不出名单", () => {
    show(resv({ checkinMode: "EACH" }), "FACE", { compact: true });
    expect(screen.getByTestId("checkin-guide")).toBeTruthy();
    expect(screen.queryByTestId("checkin-list")).toBeNull();
  });
});

describe("刷脸同意的版本（契约 1.98.0 faceConsentVersion）", () => {
  it("没带＝1.0；带了照它", () => {
    expect(requiredFaceVersion({})).toBe("1.0");
    expect(requiredFaceVersion({ faceConsentVersion: "1.1" })).toBe("1.1");
  });
  it("只同意过 1.0、现在要 1.1 ＝ 旧的；撤回了、没同意、同意过 1.1、要 1.0 的都不算", () => {
    const v = (version: string, withdrawnAt: string | null = null) => guest({ faceConsent: { version, at: "2027-01-01T00:00:00Z", withdrawnAt } });
    expect(outdatedFaceConsent(v("1.0"), "1.1")).toBe(true);
    expect(outdatedFaceConsent(v("1.1"), "1.1")).toBe(false);
    expect(outdatedFaceConsent(v("1.0", "2027-01-02T00:00:00Z"), "1.1")).toBe(false);
    expect(outdatedFaceConsent(guest({}), "1.1")).toBe(false);
    expect(outdatedFaceConsent(v("1.0"), "1.0")).toBe(false);
  });
  it("别的手机登记的人（没有 fields）不算：不能替他重新同意（T11-M 13:05）", () => {
    const other = guest({ fields: undefined, faceConsent: { version: "1.0", at: "2027-01-01T00:00:00Z", withdrawnAt: null } });
    expect(outdatedFaceConsent(other, "1.1")).toBe(false);
  });
});
