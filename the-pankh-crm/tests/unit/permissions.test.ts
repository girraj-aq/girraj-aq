import { describe, expect, it } from "vitest";
import { assignableRoles, hasPermission, isAdminRole, PERMISSIONS, permissionsFor } from "@/lib/permissions";

describe("role-based permissions", () => {
  it("gives the owner every permission", () => {
    for (const p of PERMISSIONS) expect(hasPermission("owner", p)).toBe(true);
  });

  it("lets a manager run daily operations", () => {
    for (const p of [
      "dashboard.view",
      "customers.view",
      "customers.manage",
      "visits.view",
      "visits.confirm",
      "offers.view",
      "rewards.redeem",
      "complaints.manage",
      "reports.view",
    ] as const) {
      expect(hasPermission("manager", p)).toBe(true);
    }
  });

  it("denies a manager owner-only actions", () => {
    for (const p of [
      "offers.manage",
      "admins.manage",
      "settings.manage",
      "customers.delete",
      "audit.view",
      "reports.export",
    ] as const) {
      expect(hasPermission("manager", p)).toBe(false);
    }
  });

  it("denies everything to missing or unknown roles", () => {
    expect(hasPermission(null, "dashboard.view")).toBe(false);
    expect(hasPermission(undefined, "dashboard.view")).toBe(false);
    // @ts-expect-error — simulating a tampered value
    expect(hasPermission("superuser", "dashboard.view")).toBe(false);
  });

  it("only lets an owner assign roles, so a manager cannot create an owner", () => {
    expect(assignableRoles("owner")).toEqual(["owner", "manager"]);
    expect(assignableRoles("manager")).toEqual([]);
  });

  it("validates role strings", () => {
    expect(isAdminRole("owner")).toBe(true);
    expect(isAdminRole("manager")).toBe(true);
    expect(isAdminRole("Owner")).toBe(false);
    expect(isAdminRole(1)).toBe(false);
  });

  it("lists a manager's permissions as a strict subset of the owner's", () => {
    const manager = permissionsFor("manager");
    const owner = permissionsFor("owner");
    expect(manager.every((p) => owner.includes(p))).toBe(true);
    expect(manager.length).toBeLessThan(owner.length);
  });
});
