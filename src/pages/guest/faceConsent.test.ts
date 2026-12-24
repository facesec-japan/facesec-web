import { describe, expect, it } from "vitest";
import type { Schemas } from "../../lib/api";
import { askableGuests, consentedGuests, everyoneAgreed, hasFaceConsent, joinNames, shouldAskFace } from "./faceConsent";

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
  it("完成页要不要先问：刷脸没全员同意；或平台改成了密码、登记前是刷脸、谁都没答过", () => {
    expect(shouldAskFace("FACE", [g("a", ok), g("b")], false)).toBe(true);
    expect(shouldAskFace("FACE", [g("a", ok)], false)).toBe(false);
    // 开关开着：平台在登记完成时改成密码
    expect(shouldAskFace("PASSCODE", [g("a"), g("b")], true)).toBe(true);
    // 房东事先选了密码（登记前就不是刷脸）
    expect(shouldAskFace("PASSCODE", [g("a"), g("b")], false)).toBe(false);
    // 有人撤回过就不再问
    expect(shouldAskFace("PASSCODE", [g("a", withdrawn), g("b")], true)).toBe(false);
    // 同意了刷脸以后又加了一位，新的人登记完平台又改成密码 → 照样问（T20 第五次第 1 条）
    expect(shouldAskFace("PASSCODE", [g("a", ok), g("b")], true)).toBe(true);
    // 都答过了（同意）就不问
    expect(shouldAskFace("PASSCODE", [g("a", ok), g("b", ok)], true)).toBe(false);
    expect(shouldAskFace("OTP", [g("a")], true)).toBe(false);
  });
  it("完成页多人版只问这台手机登记的、还没答的人（T20 第八次第 2 条）", () => {
    const mine = (id: string) => (x: Schemas["Guest"]) => x.id === id || x.id === "a";
    // 刷脸：这台登的 a 没答 → 问 a；b 是别的手机登的，不问
    expect(askableGuests("FACE", [g("a"), g("b")], true, mine("a")).map((x) => x.id)).toEqual(["a"]);
    // A 同意了、B 选了密码 → A 再打开：不问
    expect(askableGuests("PASSCODE", [g("a", ok), g("b")], true, mine("a"))).toEqual([]);
    // A 没答、B 选了密码（没同意）→ 不问 A（整间反正是密码）
    expect(askableGuests("PASSCODE", [g("a"), g("b")], true, mine("a"))).toEqual([]);
    // A 没答、B 同意了、平台在最后一位登记完时改成了密码 → 问 A
    expect(askableGuests("PASSCODE", [g("a"), g("b", ok)], true, mine("a")).map((x) => x.id)).toEqual(["a"]);
    // 这台手机的意图清掉了（答过）→ 不问
    expect(askableGuests("PASSCODE", [g("a"), g("b", ok)], false, mine("a"))).toEqual([]);
  });
});
