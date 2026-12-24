import { describe, expect, it } from "vitest";
import { buildMatchBody, interpretMatch, LINK_TOKEN_SKIPS_DATE, normalizePhone, parseLinkToken, parseRoom, validateMatch, type MatchForm } from "./matchLogic";
import { guestSlots, isAllDone, needsSetup } from "./progress";
import { initialForm, nationalityDefaulted, toFields, validateFields } from "./FieldsStep";
import { loadSession, loadToken, sessionKey } from "./session";
import { addUnreadable, resetUnreadable, unreadableCount, UNREADABLE_LIMIT } from "./unreadable";
import type { Schemas } from "../../lib/api";

const form = (o: Partial<MatchForm> = {}): MatchForm => ({
  checkInDate: "2026-12-01",
  method: "phone",
  phoneLast4: "1234",
  leadGuestName: "",
  confirmationCode: "",
  ...o,
});

describe("对预约", () => {
  it("房间码和重发参数：不合法就忽略", () => {
    expect(parseRoom("101")).toBe("101");
    expect(parseRoom("2F")).toBe("2F");
    expect(parseRoom("a1")).toBe("A1");
    expect(parseRoom("1234567")).toBeUndefined();
    expect(parseRoom("../x")).toBeUndefined();
    expect(parseLinkToken("abc_DEF-123")).toBe("abc_DEF-123");
    expect(parseLinkToken("a b")).toBeUndefined();
  });

  it("全角数字也能输手机号", () => {
    expect(normalizePhone("１２３４")).toBe("1234");
    expect(normalizePhone("12-34")).toBe("1234");
  });

  it("校验：手机号 4 位、姓名必填、要确认码时必填", () => {
    expect(validateMatch(form(), false)).toEqual([]);
    expect(validateMatch(form({ phoneLast4: "123" }), false)).toEqual(["phoneLast4"]);
    expect(validateMatch(form({ method: "name" }), false)).toEqual(["leadGuestName"]);
    expect(validateMatch(form(), true)).toEqual(["confirmationCode"]);
    // 1.41.0：带 t= 不问日期
    expect(validateMatch(form({ checkInDate: "" }), false)).toEqual(["checkInDate"]);
    expect(validateMatch(form({ checkInDate: "" }), false, true)).toEqual([]);
  });

  it("请求体：带房间和重发参数，只在要确认码时带确认码", () => {
    expect(buildMatchBody(form({ confirmationCode: "HM1" }), { room: "101" }, false)).toEqual({ checkInDate: "2026-12-01", phoneLast4: "1234", room: "101" });
    // 带 t= 不问日期要等 platform #463（LINK_TOKEN_SKIPS_DATE），关着时照旧带日期
    expect(buildMatchBody(form({ confirmationCode: " HM1 " }), { linkToken: "t1" }, true)).toEqual({
      ...(LINK_TOKEN_SKIPS_DATE ? {} : { checkInDate: "2026-12-01" }),
      phoneLast4: "1234",
      confirmationCode: "HM1",
      linkToken: "t1",
    });
    expect(buildMatchBody(form({ method: "name", leadGuestName: " Sample Taro " }), {}, false)).toEqual({ checkInDate: "2026-12-01", leadGuestName: "Sample Taro" });
  });

  it("错误码 → 页面动作", () => {
    const fail = (code: string, params = {}) => ({ ok: false as const, status: 422, code, params });
    expect(interpretMatch(fail("GUEST_MATCH_NEEDS_CODE")).kind).toBe("needsCode");
    expect(interpretMatch(fail("GUEST_MATCH_NOT_FOUND")).kind).toBe("notFound");
    // 1.41.0 发16：运营者还没同意规约 → E9
    expect(interpretMatch({ ok: false as const, status: 409, code: "TERMS_VERSION_MISMATCH", params: {} }).kind).toBe("notOpen");
    expect(interpretMatch(fail("GUEST_LINK_LOCKED")).kind).toBe("linkLocked");
    expect(interpretMatch(fail("GUEST_MATCH_LOCKED", { retryAfterSeconds: 61 }))).toEqual({ kind: "rateLimited", retryAfterMinutes: 2 });
    expect(interpretMatch(fail("UPSTREAM_UNAVAILABLE")).kind).toBe("error");
  });

  it("对上了但令牌已到期（已过退房）→ ended，不保存令牌", () => {
    const ok = (expiresAt: string) => ({ ok: true as const, status: 200, data: { token: "t", expiresAt, reservationId: "r" } });
    const now = Date.parse("2026-12-13T12:00:00Z");
    expect(interpretMatch(ok("2026-12-11T01:00:00.000Z"), now)).toEqual({ kind: "ended" });
    expect(interpretMatch(ok("2026-12-14T01:00:00.000Z"), now).kind).toBe("matched");
  });
});

const guest = (o: Partial<Schemas["Guest"]> = {}): Schemas["Guest"] => ({ id: crypto.randomUUID(), isPrimary: false, status: "NOT_STARTED", ...o });
const reservation = (o: Partial<Schemas["GuestReservation"]> = {}): Schemas["GuestReservation"] => ({
  id: "r",
  kind: "LODGING",
  propertyCode: "01",
  checkInDate: "2026-12-01",
  checkOutDate: "2026-12-02",
  verificationDeadline: "2026-12-01T23:59:00+09:00",
  guests: [],
  guestCount: 2,
  consentRequired: false,
  ...o,
});

describe("登记进度", () => {
  it("没同意 → 先做同意（人数按预约，没有人数也不用住客定，CR-1247）", () => {
    expect(needsSetup(reservation({ guestCount: null }))).toBe(false);
    expect(needsSetup(reservation({ consentRequired: true }))).toBe(true);
    expect(needsSetup(reservation())).toBe(false);
  });

  it("代表者排第一，没添加的是空格", () => {
    const a = guest();
    const p = guest({ isPrimary: true });
    const slots = guestSlots(reservation({ guests: [a, p], guestCount: 3 }));
    expect(slots.map((g) => g?.id ?? null)).toEqual([p.id, a.id, null]);
    // 预约里没有人数：已登记的后面留一格
    expect(guestSlots(reservation({ guests: [a, p], guestCount: null })).map((g) => g?.id ?? null)).toEqual([p.id, a.id, null]);
  });

  it("全员完成才算完成", () => {
    expect(isAllDone(reservation({ guests: [guest({ status: "ONLINE_DONE" })] }))).toBe(false);
    expect(isAllDone(reservation({ guests: [guest({ status: "ONLINE_DONE" }), guest({ status: "ARRIVED" })] }))).toBe(true);
    expect(isAllDone(reservation({ overallStatus: "ONLINE_DONE", guestCount: null }))).toBe(true);
    expect(isAllDone(reservation({ overallStatus: "ONLINE_DONE", guests: [guest({ status: "ONLINE_DONE" }), guest({ status: "MANUALLY_VERIFIED" })] }))).toBe(true);
    // 完成以后又加了人（ISSUE-0953「宿泊者を追加する」）：平台的 overallStatus 还是完成，也算没完
    expect(isAllDone(reservation({ overallStatus: "ONLINE_DONE", guestCount: 3, guests: [guest({ status: "ONLINE_DONE" }), guest({ status: "ONLINE_DONE" })] }))).toBe(false);
  });
});

describe("名簿字段", () => {
  it("个人编号卡不收番号；日本居住者住址必填", () => {
    const g = guest({ residesInJapan: true });
    const f = initialForm(g, "MY_NUMBER_FRONT", null);
    expect(f.nationality).toBe("JPN");
    expect(f.terminalLanguage).toBe("ja");
    const v = validateFields({ ...f, fullName: "見本 太郎", birthDate: "1980-01-01" }, "MY_NUMBER_FRONT", true);
    expect(v).toEqual(["address"]);
    const body = toFields({ ...f, fullName: "見本 太郎", birthDate: "1980-01-01", address: "東京都", docNumber: "999" }, "MY_NUMBER_FRONT");
    expect(body.docNumber).toBeNull();
    expect(body.docType).toBe("MY_NUMBER_FRONT");
  });

  it("终端语言默认按国籍", () => {
    const g = guest({ residesInJapan: false, terminalLanguage: "ja" });
    const analysis = { documentId: "d", docType: "PASSPORT", issues: [], agreement: "ALL_MATCH", fields: { fullName: "A", nationality: "KOR", birthDate: "1990-01-01", docType: "PASSPORT", docNumber: "M1" } } as Schemas["DocAnalysis"];
    expect(initialForm(g, "PASSPORT", analysis).terminalLanguage).toBe("ko");
  });

  it("日本的证件识别没给国籍：先填 JPN 但标出来请确认", () => {
    const g = guest({ residesInJapan: true });
    expect(nationalityDefaulted(null, "MY_NUMBER_FRONT")).toBe(true);
    const withNat = { documentId: "d", docType: "DRIVERS_LICENSE", issues: [], agreement: "ALL_MATCH", fields: { fullName: "A", nationality: "VNM", birthDate: "1990-01-01", docType: "DRIVERS_LICENSE", docNumber: "1" } } as Schemas["DocAnalysis"];
    expect(nationalityDefaulted(withNat, "DRIVERS_LICENSE")).toBe(false);
    expect(nationalityDefaulted(null, "PASSPORT")).toBe(false);
    expect(initialForm(g, "DRIVERS_LICENSE", withNat).nationality).toBe("VNM");
  });

  it("识别草稿只带 docType（契约 1.4.0：读不出的字段不给）：表单留空让住客填，日本证件国籍先填 JPN", () => {
    const g = guest({ residesInJapan: true });
    const draft = {
      documentId: "d",
      docType: "DRIVERS_LICENSE",
      issues: [],
      agreement: "ALL_MATCH",
      fields: { docType: "DRIVERS_LICENSE" },
    } satisfies Schemas["DocAnalysis"];
    const f = initialForm(g, "DRIVERS_LICENSE", draft);
    expect(f.fullName).toBe("");
    expect(f.birthDate).toBe("");
    expect(f.docNumber).toBe("");
    expect(f.nationality).toBe("JPN");
    expect(nationalityDefaulted(draft, "DRIVERS_LICENSE")).toBe(true);
    expect(validateFields(f, "DRIVERS_LICENSE", true)).toEqual(["fullName", "birthDate", "address", "docNumber"]);
  });

  it("护照号必填、国籍 3 个大写字母", () => {
    const g = guest();
    const f = { ...initialForm(g, "PASSPORT", null), fullName: "A", birthDate: "1990-01-01" };
    expect(validateFields({ ...f, nationality: "us" }, "PASSPORT", false)).toEqual(["nationality", "docNumber"]);
  });
});

describe("住客令牌", () => {
  it("过期的令牌不用并清掉", () => {
    const key = sessionKey("p1", "101");
    localStorage.setItem(key, JSON.stringify({ token: "x", expiresAt: "2000-01-01T00:00:00Z", reservationId: "r" }));
    expect(loadToken(key)).toBeUndefined();
    expect(localStorage.getItem(key)).toBeNull();
    localStorage.setItem(key, JSON.stringify({ token: "y", expiresAt: "2999-01-01T00:00:00Z", reservationId: "r" }));
    expect(loadToken(key)?.token).toBe("y");
  });

  it("保存过的令牌到期 → expired，回到对预约时提示", () => {
    const key = sessionKey("p1", "102");
    expect(loadSession(key)).toEqual({ token: undefined, expired: false });
    localStorage.setItem(key, JSON.stringify({ token: "x", expiresAt: "2000-01-01T00:00:00Z", reservationId: "r" }));
    expect(loadSession(key)).toEqual({ token: undefined, expired: true });
    expect(loadSession(key)).toEqual({ token: undefined, expired: false });
  });
});

describe("证件读不出的次数", () => {
  it("按住客累计，读出来清零", () => {
    expect(unreadableCount("g9")).toBe(0);
    expect(addUnreadable("g9")).toBe(1);
    expect(addUnreadable("g9")).toBe(UNREADABLE_LIMIT);
    expect(unreadableCount("g8")).toBe(0);
    resetUnreadable("g9");
    expect(unreadableCount("g9")).toBe(0);
  });
});
