import { describe, expect, it } from "vitest";
import { hasPrincipalHere, needsProxyConsent } from "./proxy";

describe("G4 替别人登记（CR-20261224-1702）", () => {
  const guests = [{ id: "a" }, { id: "b" }];

  it("这台手机记着的本人还在预约里 → 下一位是替别人登记", () => {
    expect(hasPrincipalHere("a", guests)).toBe(true);
  });

  it("没记着本人、或者本人已经不在了（房东「登録をやり直してもらう」、取消）→ 又是本人", () => {
    expect(hasPrincipalHere(null, guests)).toBe(false);
    expect(hasPrincipalHere(undefined, guests)).toBe(false);
    expect(hasPrincipalHere("gone", guests)).toBe(false);
    expect(hasPrincipalHere("a", [])).toBe(false);
  });

  it("平台回 CONSENT_REQUIRED {byProxy: true} 才出 G4；只是同意书换了版本的不算", () => {
    expect(needsProxyConsent("CONSENT_REQUIRED", { version: "1.3", byProxy: true })).toBe(true);
    expect(needsProxyConsent("CONSENT_REQUIRED", { version: "1.3" })).toBe(false);
    expect(needsProxyConsent("CONSENT_REQUIRED", { version: "1.3", byProxy: false })).toBe(false);
    expect(needsProxyConsent("GUEST_LIMIT_REACHED", { byProxy: true })).toBe(false);
  });
});
