import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { buildSetupSql } from "../../scripts/bundle-setup-sql.mjs";

describe("supabase/deploy/full-setup.sql", () => {
  it("is up to date with the migrations and seed (run `npm run db:bundle`)", () => {
    const root = join(__dirname, "..", "..");
    expect(readFileSync(join(root, "supabase/deploy/full-setup.sql"), "utf8")).toBe(buildSetupSql(root));
  });
});
