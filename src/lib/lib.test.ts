import { describe, expect, it } from "vitest";
import { brandColors, contrastRatio } from "./color";
import { addDays, formatLocalDate, isLocalDate, todayIn } from "./dates";
import { terminalLanguageFor } from "./languages";
import { detectLang, translate, translateError } from "../i18n";

describe("品牌颜色", () => {
  it("主色不合法用默认色；文字色对比度不够就自动选黑白", () => {
    expect(brandColors("red", undefined).primary).toBe("#1765d1");
    expect(brandColors("#ffff00", "#ffffff").onPrimary).toBe("#1f1a0e");
    expect(brandColors("#0f766e", "#ffffff").onPrimary).toBe("#ffffff");
    // 设计验收第 3 条：山吹 #E0A21B——按钮用深色字、链接改用正文色加下划线
    const y = brandColors("#E0A21B", undefined);
    expect(y.onPrimary).toBe("#1f1a0e");
    expect(contrastRatio(y.primary, y.onPrimary)).toBeGreaterThanOrEqual(4.5);
    expect(y.link).toBe("#303133");
    expect(y.linkUnderline).toBe(true);
    expect(brandColors("#1765d1", undefined)).toMatchObject({ onPrimary: "#ffffff", link: "#1765d1", linkUnderline: false });
    expect(contrastRatio(brandColors("#1765d1", undefined).tint, "#ffffff")).toBeLessThan(1.2);
    expect(contrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 0);
  });
});

describe("日期", () => {
  it("时区的今天、加减天数、合法性", () => {
    expect(todayIn("Asia/Tokyo", new Date("2026-11-30T16:00:00Z"))).toBe("2026-12-01");
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(isLocalDate("2026-02-30")).toBe(false);
    expect(formatLocalDate("2026-12-01", "en")).toContain("Dec");
  });
});

describe("语言", () => {
  it("国籍 → 终端语言，不认识的用英语", () => {
    expect(terminalLanguageFor("TWN")).toBe("zh-Hant");
    expect(terminalLanguageFor("CHN")).toBe("zh");
    expect(terminalLanguageFor("NOR")).toBe("en");
    // 终端只有日英中（简繁）韩（老板 12/3），其他国籍用英语
    expect(terminalLanguageFor("KOR")).toBe("ko");
    expect(terminalLanguageFor("THA")).toBe("en");
    expect(terminalLanguageFor("FRA")).toBe("en");
  });
  it("页面语言：日中英按浏览器，其他用英语", () => {
    expect(detectLang(["zh-TW"])).toBe("zh");
    expect(detectLang(["ko-KR", "ja"])).toBe("ja");
    expect(detectLang(["ko-KR"])).toBe("en");
    expect(detectLang([])).toBe("ja");
  });
  it("错误码文案：页面覆盖 > 契约默认 > 通用", () => {
    expect(translateError("ja", "NETWORK_ERROR")).toContain("通信");
    expect(translateError("en", "GUEST_LIMIT_REACHED", { guestCount: 3 })).toContain("3");
    expect(translateError("zh", "SOMETHING_NEW")).toBe(translate("zh", "error.unknown"));
  });
});
