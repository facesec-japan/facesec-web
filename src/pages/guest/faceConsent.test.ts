import { describe, expect, it } from "vitest";
import type { Schemas } from "../../lib/api";
import { consentedGuests, everyoneAgreed, hasFaceConsent, joinNames } from "./faceConsent";

const g = (id: string, faceConsent: Schemas["Guest"]["faceConsent"] = null): Schemas["Guest"] =>
  ({ id, isPrimary: id === "a", status: "ONLINE_DONE", faceConsent }) as Schemas["Guest"];
const ok = { version: "1.0", at: "2026-12-24T09:00:00+09:00", withdrawnAt: null };
const withdrawn = { ...ok, withdrawnAt: "2026-12-24T10:00:00+09:00" };

describe("刷脸同意（G8b）", () => {
  it("同意过没撤回才算", () => {
    expect(hasFaceConsent(g("a", ok))).toBe(true);
    expect(hasFaceConsent(g("a", withdrawn))).toBe(false);
    expect(hasFaceConsent(g("a"))).toBe(false);
    // 老平台没有这一栏（undefined）也当没同意
    expect(hasFaceConsent({ id: "x", isPrimary: true, status: "ONLINE_DONE" } as Schemas["Guest"])).toBe(false);
  });
  it("全员同意才算刷脸；没人时不算", () => {
    expect(everyoneAgreed([g("a", ok), g("b", ok)])).toBe(true);
    expect(everyoneAgreed([g("a", ok), g("b")])).toBe(false);
    expect(everyoneAgreed([g("a", ok), g("b", withdrawn)])).toBe(false);
    expect(everyoneAgreed([])).toBe(false);
  });
  it("改成密码时撤回同意过的人", () => {
    expect(consentedGuests([g("a", ok), g("b"), g("c", withdrawn)]).map((x) => x.id)).toEqual(["a"]);
  });
  it("名字按语言连起来", () => {
    expect(joinNames(["見本 太郎", "見本 次郎"], "ja")).toBe("見本 太郎、見本 次郎");
    expect(joinNames(["A", "B", "C"], "en")).toBe("A, B, and C");
    expect(joinNames(["A"], "en")).toBe("A");
  });
});
