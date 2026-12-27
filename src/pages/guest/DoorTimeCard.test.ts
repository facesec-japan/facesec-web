import { describe, expect, it } from "vitest";
import { doorTimeOf } from "./DoorTimeCard";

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
