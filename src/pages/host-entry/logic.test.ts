import { describe, expect, it } from "vitest";
import { toEntryBody, validateEntry, WHOLE, type EntryForm } from "./logic";

const f = (o: Partial<EntryForm> = {}): EntryForm => ({
  propertyCode: "01",
  areaId: "11111111-1111-4111-8111-111111111101",
  checkInDate: "2026-12-01",
  checkOutDate: "2026-12-03",
  phoneLast4: "1234",
  leadGuestName: "",
  guestCount: "",
  ...o,
});

describe("房东录入", () => {
  it("退房要晚于入住；手机号后 4 位和姓名至少一个", () => {
    expect(validateEntry(f())).toEqual([]);
    expect(validateEntry(f({ checkOutDate: "2026-12-01" }))).toEqual(["checkOutDate"]);
    expect(validateEntry(f({ phoneLast4: "" }))).toEqual(["identity"]);
    expect(validateEntry(f({ phoneLast4: "", leadGuestName: "Sample" }))).toEqual([]);
    expect(validateEntry(f({ phoneLast4: "12" }))).toEqual(["phoneLast4"]);
    expect(validateEntry(f({ areaId: "" }))).toEqual(["areaId"]);
    expect(validateEntry(f({ guestCount: "0" }))).toEqual(["guestCount"]);
  });

  it("整栋 → areaId null；空的可选项不发", () => {
    expect(toEntryBody(f({ areaId: WHOLE }))).toEqual({ propertyCode: "01", areaId: null, checkInDate: "2026-12-01", checkOutDate: "2026-12-03", phoneLast4: "1234" });
    expect(toEntryBody(f({ phoneLast4: "", leadGuestName: " A B ", guestCount: "3" }))).toMatchObject({ leadGuestName: "A B", guestCount: 3 });
  });
});
