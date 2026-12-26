import { describe, expect, it } from "vitest";
import type { Schemas } from "../../lib/api";
import { remoteUnlocksOf } from "./RemoteUnlockNotices";

const r = (remoteUnlocks: unknown) => ({ remoteUnlocks }) as unknown as Schemas["GuestReservation"];

describe("remoteUnlocksOf（G14）", () => {
  it("没有这个字段（平台还没加）、不是数组 → 空", () => {
    expect(remoteUnlocksOf(r(undefined))).toEqual([]);
    expect(remoteUnlocksOf(r(null))).toEqual([]);
    expect(remoteUnlocksOf(r({}))).toEqual([]);
  });
  it("只留真开了、送了信号的；没开成的、不认得的结果不出（T20 v0.3 第 2 节）", () => {
    const ok = { at: "2026-01-16T05:02:00Z", result: "OPENED", reasonCode: "MAINTENANCE" };
    const sent = { at: "2026-01-16T06:00:00Z", result: "SIGNAL_SENT", reasonCode: "OTHER", reasonText: "x" };
    const list = remoteUnlocksOf(r([ok, { ...ok, result: "NOT_OPENED" }, { ...ok, result: "FAILED" }, sent, null, { result: "OPENED", reasonCode: "MAINTENANCE" }]));
    expect(list).toEqual([ok, sent]);
  });
  it("不认得的理由也出，当「その他」、不带原文（T20 12/26 20:55）", () => {
    const list = remoteUnlocksOf(r([{ at: "2026-01-16T05:02:00Z", result: "OPENED", reasonCode: "SOMETHING_NEW", reasonText: "?" }]));
    expect(list).toEqual([{ at: "2026-01-16T05:02:00Z", result: "OPENED", reasonCode: "OTHER", reasonText: null }]);
  });
});
