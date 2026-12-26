import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { boxed, oneTimePassword } from "../../../packages/db/src/setup/password";

const root = join(import.meta.dirname, "../../../packages/db/prisma/migrations");
const names = readdirSync(root, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);

describe("database migrations", () => {
  it.each(names)("%s happens completely or not at all", (name) => {
    const lines = readFileSync(join(root, name, "migration.sql"), "utf8").split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("--"));
    expect(lines[0]).toBe("BEGIN;");
    expect(lines.at(-1)).toBe("COMMIT;");
    expect(lines.filter((l) => /^(BEGIN|COMMIT|ROLLBACK)\b/i.test(l))).toHaveLength(2);
    // PostgreSQL refuses this inside a transaction.
    expect(lines.join("\n")).not.toMatch(/\bCONCURRENTLY\b/i);
  });

  it("are named by date, so they run in the order they were written", () => {
    for (const n of names) expect(n).toMatch(/^\d{14}_[a-z0-9_]+$/);
  });
});

describe("one-time passwords", () => {
  it("are long, random and easy to type", () => {
    const made = Array.from({ length: 200 }, oneTimePassword);
    for (const p of made) expect(p).toMatch(/^[a-hjkmnp-z2-9]{5}(-[a-hjkmnp-z2-9]{5}){3}$/);
    expect(new Set(made).size).toBe(200);
  });

  it("stand in a box that fits them", () => {
    const lines = boxed(["Password", "abc"]).split("\n");
    expect(new Set(lines.map((l) => l.length)).size).toBe(1);
  });
});
