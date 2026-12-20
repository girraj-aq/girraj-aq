import { describe, expect, it } from "vitest";
import {
  checkInSchema,
  customerDetailsSchema,
  familyMemberSchema,
  fullNameSchema,
  mobileSchema,
  normaliseMobile,
  partySizeSchema,
  todayInIndia,
} from "@/lib/validation/customer";
import { cancelVisitSchema, correctVisitSchema } from "@/lib/validation/visit";
import { fromIndiaDateTimeInput, startOfTodayInIndia, toIndiaDateTimeInput } from "@/lib/format";

const KEY = "6f1c6f7e-3f43-4c7c-9a52-1f3f0c3c7a11";

describe("mobile numbers", () => {
  it.each([
    ["9876543210", "9876543210"],
    ["98765 43210", "9876543210"],
    ["+91 98765-43210", "9876543210"],
    ["919876543210", "9876543210"],
    ["09876543210", "9876543210"],
  ])("normalises %s", (input, expected) => {
    expect(normaliseMobile(input)).toBe(expected);
    expect(mobileSchema.parse(input)).toBe(expected);
  });

  it.each(["12345", "5876543210", "98765432101", "abcdefghij", ""])("rejects %s", (input) => {
    expect(mobileSchema.safeParse(input).success).toBe(false);
  });
});

describe("names", () => {
  it("accepts Indian and Hindi names", () => {
    for (const n of ["Asha Sharma", "D'Souza", "R. K. Mehta", "आशा शर्मा"]) {
      expect(fullNameSchema.safeParse(n).success, n).toBe(true);
    }
  });

  it("rejects empty, too short and script-like input", () => {
    for (const n of ["", " ", "A", "<script>", "Asha123"]) {
      expect(fullNameSchema.safeParse(n).success, n).toBe(false);
    }
  });
});

describe("customer details", () => {
  const valid = { fullName: "Asha Sharma", familyMemberCount: "4", partySize: "3", birthday: "", anniversary: "" };

  it("accepts the required fields with optional dates left blank", () => {
    const r = customerDetailsSchema.parse(valid);
    expect(r).toMatchObject({ fullName: "Asha Sharma", familyMemberCount: 4, partySize: 3 });
    expect(r.birthday).toBeUndefined();
  });

  it("rejects future birthdays and impossible dates", () => {
    expect(customerDetailsSchema.safeParse({ ...valid, birthday: "2999-01-01" }).success).toBe(false);
    expect(customerDetailsSchema.safeParse({ ...valid, birthday: "1850-01-01" }).success).toBe(false);
    expect(customerDetailsSchema.safeParse({ ...valid, anniversary: "not-a-date" }).success).toBe(false);
    expect(customerDetailsSchema.safeParse({ ...valid, birthday: todayInIndia() }).success).toBe(true);
  });

  it("limits party size", () => {
    expect(partySizeSchema.safeParse("0").success).toBe(false);
    expect(partySizeSchema.safeParse("51").success).toBe(false);
    expect(partySizeSchema.safeParse("2.5").success).toBe(false);
    expect(partySizeSchema.parse("12")).toBe(12);
  });

  it("validates family members", () => {
    expect(familyMemberSchema.safeParse({ name: "Kavya", relation: "", birthday: "" }).success).toBe(true);
    expect(familyMemberSchema.safeParse({ name: "Kavya", relation: "boss" }).success).toBe(false);
  });
});

describe("check-in payload", () => {
  const newCustomer = {
    kind: "new",
    submissionKey: KEY,
    mobile: "98765 43210",
    details: { fullName: "Asha Sharma", familyMemberCount: "2", partySize: "2", birthday: "", anniversary: "" },
    familyMembers: [],
    preferences: { dining_preference: "jain", favourite_food_categories: ["desserts"], seating_preference: "" },
    consent: true,
  };

  it("accepts a complete new-customer check-in", () => {
    const r = checkInSchema.parse(newCustomer);
    expect(r.mobile).toBe("9876543210");
  });

  it("requires consent from new customers", () => {
    expect(checkInSchema.safeParse({ ...newCustomer, consent: false }).success).toBe(false);
  });

  it("rejects unknown preference values", () => {
    const bad = { ...newCustomer, preferences: { ...newCustomer.preferences, favourite_food_categories: ["pizza!"] } };
    expect(checkInSchema.safeParse(bad).success).toBe(false);
  });

  it("returning customers send only mobile, party size and their reward choice", () => {
    const r = checkInSchema.parse({ kind: "returning", submissionKey: KEY, mobile: "9876543210", partySize: "3" });
    expect(r).toEqual({ kind: "returning", submissionKey: KEY, mobile: "9876543210", partySize: 3, offerId: null });
  });

  it("requires a valid submission key", () => {
    expect(
      checkInSchema.safeParse({ kind: "returning", submissionKey: "1", mobile: "9876543210", partySize: 3 }).success,
    ).toBe(false);
  });
});

describe("staff visit forms", () => {
  it("cancelling needs a reason", () => {
    expect(cancelVisitSchema.safeParse({ visitId: KEY, reason: "  " }).success).toBe(false);
    expect(cancelVisitSchema.safeParse({ visitId: KEY, reason: "Not present" }).success).toBe(true);
  });

  it("a correction must change something", () => {
    expect(correctVisitSchema.safeParse({ visitId: KEY, reason: "Typo", partySize: "", visitAt: null }).success).toBe(false);
    expect(correctVisitSchema.safeParse({ visitId: KEY, reason: "Typo", partySize: "4", visitAt: null }).success).toBe(true);
  });
});

describe("India time helpers", () => {
  it("converts between datetime inputs (IST) and ISO", () => {
    expect(fromIndiaDateTimeInput("2026-12-20T19:30")).toBe("2026-12-20T14:00:00.000Z");
    expect(toIndiaDateTimeInput("2026-12-20T14:00:00.000Z")).toBe("2026-12-20T19:30");
    expect(fromIndiaDateTimeInput("garbage")).toBeNull();
  });

  it("finds midnight in India", () => {
    // 20 Dec 2026, 01:00 IST is still 19 Dec in UTC.
    expect(startOfTodayInIndia(new Date("2026-12-19T19:30:00Z"))).toBe("2026-12-19T18:30:00.000Z");
    expect(todayInIndia(new Date("2026-12-19T19:30:00Z"))).toBe("2026-12-20");
  });
});
