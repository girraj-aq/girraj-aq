import { describe, expect, it } from "vitest";
import { daysFromOccasion, formatRupees, meetsOccasionRule, occasionRequirement, redeemWindowLabel } from "@/lib/rewards";
import { checkInSchema } from "@/lib/validation/customer";
import { offerFromForm } from "@/lib/validation/offer";
import { cancelRewardSchema, redeemRewardSchema, setVisitRewardSchema } from "@/lib/validation/reward";

const uuid = "4f7c1c1e-2b3a-4d5e-8f90-123456789abc";

describe("daysFromOccasion (same rule as the database)", () => {
  it("measures to the nearest yearly date, across the new year", () => {
    expect(daysFromOccasion("1990-12-30", "2027-01-01")).toBe(2);
    expect(daysFromOccasion("1990-01-02", "2026-12-31")).toBe(2);
    expect(daysFromOccasion("1985-06-10", "2027-06-20")).toBe(10);
  });

  it("treats 29 February as 28 February in non-leap years", () => {
    expect(daysFromOccasion("1992-02-29", "2027-02-28")).toBe(0);
    expect(daysFromOccasion("1992-02-29", "2028-02-29")).toBe(0);
  });

  it("returns null without a date", () => {
    expect(daysFromOccasion(null, "2027-01-01")).toBeNull();
    expect(daysFromOccasion("", "2027-01-01")).toBeNull();
  });
});

describe("meetsOccasionRule", () => {
  const decoration = { requiresOccasion: true, occasionWindowDays: 3 };

  it("allows ordinary offers without dates", () => {
    expect(meetsOccasionRule({ requiresOccasion: false, occasionWindowDays: 0 }, {}, "2027-05-10")).toBe(true);
  });

  it("needs a birthday or anniversary inside the window", () => {
    expect(meetsOccasionRule(decoration, { birthday: "1990-05-13" }, "2027-05-10")).toBe(true);
    expect(meetsOccasionRule(decoration, { anniversary: "2015-05-07" }, "2027-05-10")).toBe(true);
    expect(meetsOccasionRule(decoration, { birthday: "1990-05-14" }, "2027-05-10")).toBe(false);
    expect(meetsOccasionRule(decoration, {}, "2027-05-10")).toBe(false);
  });
});

describe("reward labels", () => {
  it("formats rupees the Indian way", () => {
    expect(formatRupees(1500)).toBe("₹1,500");
    expect(formatRupees(150000)).toBe("₹1,50,000");
    expect(formatRupees(99.5)).toBe("₹99.50");
  });

  it("describes the redeem window and occasion rule", () => {
    expect(redeemWindowLabel(1)).toBe("Redeem on the day of your visit");
    expect(redeemWindowLabel(7)).toBe("Redeem within 7 days of your visit");
    expect(occasionRequirement(0)).toBe("Needs a birthday or anniversary today.");
    expect(occasionRequirement(1)).toBe("Needs a birthday or anniversary within 1 day.");
  });
});

describe("check-in reward choice", () => {
  const base = { kind: "returning", submissionKey: uuid, mobile: "9876543210", partySize: "2" };

  it("defaults to no reward and accepts an offer id", () => {
    expect(checkInSchema.parse(base).offerId).toBeNull();
    expect(checkInSchema.parse({ ...base, offerId: uuid }).offerId).toBe(uuid);
  });

  it("rejects anything that is not an offer id", () => {
    expect(checkInSchema.safeParse({ ...base, offerId: "DESSERT" }).success).toBe(false);
  });
});

describe("staff reward forms", () => {
  it("validates the bill amount", () => {
    const ok = (billAmount: unknown) => redeemRewardSchema.safeParse({ redemptionId: uuid, billAmount }).success;
    expect(ok("1250.50")).toBe(true);
    expect(ok("0.1")).toBe(true);
    expect(ok("0")).toBe(true);
    expect(ok("")).toBe(false);
    expect(ok("-5")).toBe(false);
    expect(ok("10.555")).toBe(false);
    expect(ok("abc")).toBe(false);
  });

  it("requires a reason to cancel or change a reward", () => {
    expect(cancelRewardSchema.safeParse({ redemptionId: uuid, reason: "  " }).success).toBe(false);
    expect(cancelRewardSchema.safeParse({ redemptionId: uuid, reason: "Declined" }).success).toBe(true);
    expect(setVisitRewardSchema.safeParse({ visitId: uuid, offerId: "", reason: "Changed mind" }).success).toBe(false);
  });
});

describe("offer form", () => {
  function form(overrides: Record<string, string | null> = {}) {
    const values: Record<string, string | null> = {
      code: "free dessert",
      title: "Free Dessert",
      description: "",
      termsAndConditions: "One per table. Not with other offers.",
      minBillAmount: "",
      validFrom: "",
      validUntil: "",
      redeemWithinDays: "1",
      occasionWindowDays: "3",
      displayOrder: "2",
      isActive: "on",
      ...overrides,
    };
    const fd = new FormData();
    for (const [k, v] of Object.entries(values)) if (v !== null) fd.set(k, v);
    return offerFromForm(fd);
  }

  it("normalises the code and fills defaults", () => {
    const r = form();
    expect(r.success).toBe(true);
    expect(r.data).toMatchObject({
      code: "FREE_DESSERT",
      minBillAmount: 0,
      description: undefined,
      isActive: true,
      requiresOccasion: false,
    });
  });

  it("reads unticked checkboxes as false", () => {
    expect(form({ isActive: null }).data?.isActive).toBe(false);
    expect(form({ requiresOccasion: "on" }).data?.requiresOccasion).toBe(true);
  });

  it("rejects bad values", () => {
    expect(form({ code: "x" }).success).toBe(false);
    expect(form({ termsAndConditions: "short" }).success).toBe(false);
    expect(form({ redeemWithinDays: "0" }).success).toBe(false);
    expect(form({ occasionWindowDays: "31" }).success).toBe(false);
    expect(form({ minBillAmount: "-1" }).success).toBe(false);
    const dates = form({ validFrom: "2027-02-01", validUntil: "2027-01-01" });
    expect(dates.success).toBe(false);
    expect(dates.error?.issues[0].path).toEqual(["validUntil"]);
  });
});
