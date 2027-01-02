import { describe, expect, it } from "vitest";
import { doorBlockOf, doorTimeOf } from "./DoorTimeCard";

const H = 3_600_000;
const start = Date.parse("2027-01-15T06:00:00Z"); // 15:00 JST
const end = Date.parse("2027-01-17T01:00:00Z"); // 10:00 JST
const iso = (ms: number) => new Date(ms).toISOString();
const r = (opens: number | null) => ({ doorOpensAt: opens === null ? undefined : iso(opens), startAt: iso(start), endAt: iso(end) });

describe("doorTimeOf（1.75.0 doorOpensAt，ISSUE-1517）", () => {
  it("旧平台没有 doorOpensAt：不出", () => {
    expect(doorTimeOf(r(null), start - H)).toBeNull();
  });
  it("没到时刻：before（就是入住时刻，不再提前 3 小时）", () => {
    expect(doorTimeOf(r(start), start - 3 * H)).toEqual({ kind: "before", at: iso(start) });
  });
  it("房东按了「今から入れるようにする」：入住时刻以前是 early，到了入住时刻是 open", () => {
    expect(doorTimeOf(r(start - 2 * H), start - H)).toEqual({ kind: "early" });
    expect(doorTimeOf(r(start - 2 * H), start + 1)).toEqual({ kind: "open", until: iso(end) });
  });
  it("上一组还没退，开门比现在晚：还是 before，写那个时刻", () => {
    expect(doorTimeOf(r(start - H), start - 2 * H)).toEqual({ kind: "before", at: iso(start - H) });
  });
  it("到了入住时刻：open 到退房；退房以后不出", () => {
    expect(doorTimeOf(r(start), start)).toEqual({ kind: "open", until: iso(end) });
    expect(doorTimeOf(r(start), end)).toBeNull();
  });
});

describe("doorBlockOf（时刻到了也开不了的三种，T20 1517 18:23）", () => {
  it("刷脸：有人同意就能开，没人同意 noFace", () => {
    expect(doorBlockOf("FACE", 1, null)).toBeNull();
    expect(doorBlockOf("FACE", 0, null)).toBe("noFace");
  });
  it("密码：码的状态没取到先不挡；没送到 sending；送到了能开", () => {
    expect(doorBlockOf("PASSCODE", 0, null)).toBeNull();
    expect(doorBlockOf("PASSCODE", 0, { issued: false })).toBe("sending");
    expect(doorBlockOf("PASSCODE", 0, { issued: true })).toBeNull();
  });
  it("认证 App：没设好 noOtp", () => {
    expect(doorBlockOf("OTP", 0, { issued: false, otp: { enrolled: false } })).toBe("noOtp");
    expect(doorBlockOf("OTP", 0, { issued: true, otp: { enrolled: true } })).toBeNull();
  });
});

describe("doorBlockOf＋门口机送到没有（契约 1.83.0 doorDelivery，T20 1517 12/28 15:06）", () => {
  const sent = { state: "SENT" } as const;
  const sending = { state: "SENDING" } as const;
  const offline = { state: "OFFLINE" } as const;
  it("没给（旧平台）、null、SENT：照以前", () => {
    for (const d of [undefined, null, sent]) {
      expect(doorBlockOf("FACE", 1, null, d)).toBeNull();
      expect(doorBlockOf("PASSCODE", 0, { issued: true }, d)).toBeNull();
      expect(doorBlockOf("OTP", 0, { issued: true, otp: { enrolled: true } }, d)).toBeNull();
    }
  });
  it("SENDING：蓝的「端末に送っています」；OFFLINE：红的", () => {
    expect(doorBlockOf("FACE", 2, null, sending)).toBe("sending");
    expect(doorBlockOf("FACE", 2, null, offline)).toBe("offline");
    expect(doorBlockOf("OTP", 0, { issued: true, otp: { enrolled: true } }, offline)).toBe("offline");
  });
  it("住客自己要做的先说（没人同意刷脸、认证 App 没设好）；断着比「码还没送到」要紧", () => {
    expect(doorBlockOf("FACE", 0, null, offline)).toBe("noFace");
    expect(doorBlockOf("OTP", 0, { issued: false, otp: { enrolled: false } }, offline)).toBe("noOtp");
    expect(doorBlockOf("PASSCODE", 0, { issued: false }, offline)).toBe("offline");
    expect(doorBlockOf("PASSCODE", 0, { issued: false }, sent)).toBe("sending");
  });
});

describe("doorBlockOf＋密码不给看（GUEST_PASSCODE_DISPLAY 关着，#5 C7 1/2）", () => {
  const offline = { state: "OFFLINE" as const };
  it("选密码、displayEnabled=false：hidden（不写绿的「開けられます」）", () => {
    expect(doorBlockOf("PASSCODE", 0, { issued: true, displayEnabled: false })).toBe("hidden");
    expect(doorBlockOf("PASSCODE", 0, { issued: false, displayEnabled: false })).toBe("hidden");
    // 看不到码，断不断网都开不了：先说这个
    expect(doorBlockOf("PASSCODE", 0, { issued: true, displayEnabled: false }, offline)).toBe("hidden");
  });
  it("displayEnabled=true 或旧平台没给：照以前", () => {
    expect(doorBlockOf("PASSCODE", 0, { issued: true, displayEnabled: true })).toBeNull();
    expect(doorBlockOf("PASSCODE", 0, { issued: true })).toBeNull();
  });
  it("刷脸、认证 App 不看这个开关", () => {
    expect(doorBlockOf("FACE", 1, { issued: true, displayEnabled: false })).toBeNull();
    expect(doorBlockOf("OTP", 0, { issued: true, displayEnabled: false, otp: { enrolled: true } })).toBeNull();
  });
});

describe("doorBlockOf＋没有门口机（契约 1.101.2 doorDelivery NO_DEVICE，hub 1517）", () => {
  const none = { state: "NO_DEVICE" as const };
  it("什么开门方式都先说没有门口机", () => {
    expect(doorBlockOf("FACE", 1, null, none)).toBe("noDevice");
    expect(doorBlockOf("FACE", 0, null, none)).toBe("noDevice");
    expect(doorBlockOf("PASSCODE", 0, { issued: false, displayEnabled: false }, none)).toBe("noDevice");
    expect(doorBlockOf("OTP", 0, { issued: false, otp: { enrolled: false } }, none)).toBe("noDevice");
  });
});
