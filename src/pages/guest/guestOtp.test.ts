import { describe, expect, it } from "vitest";
import { normalizeOtp, setupKey } from "./guestOtp";

describe("住客 OTP", () => {
  it("setupKey：取出密钥 4 个一组；不是 totp、没有 secret、不是 base32 回 null", () => {
    expect(setupKey("otpauth://totp/Demo:101?secret=jbswy3dpehpk3pxpjbswy3dp&issuer=Demo")).toBe("JBSW Y3DP EHPK 3PXP JBSW Y3DP");
    expect(setupKey("otpauth://totp/Demo:101?secret=JBSWY3DPEHPK3PXP%3D%3D&issuer=Demo")).toBe("JBSW Y3DP EHPK 3PXP");
    expect(setupKey("otpauth://hotp/Demo:101?secret=JBSWY3DPEHPK3PXP")).toBeNull();
    expect(setupKey("otpauth://totp/Demo:101?issuer=Demo")).toBeNull();
    expect(setupKey("otpauth://totp/Demo:101?secret=abc!def")).toBeNull();
  });
  it("normalizeOtp：全角、空格、横线", () => {
    expect(normalizeOtp("１２３ ４５６")).toBe("123456");
    expect(normalizeOtp("123-456")).toBe("123456");
  });
});
