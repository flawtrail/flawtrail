import { describe, expect, it } from "vitest";
import { INVENTORY_RELATIONS, inventoryLink } from "@flawtrail/plugin-kit";
import { assetSchema, RELATIONS } from "@flawtrail/core/inventory";
import { changeRelationship, relationshipQuery } from "../server/utils/inventory/relationship-input";
import { graphQuery } from "../server/utils/inventory/graph-input";
import { retainEvents } from "../server/utils/inventory/relationships";

describe("directed asset relationships", () => {
  it("lets a plugin submit every supported relationship without reporting asset activity", () => {
    const from = { type: "application", value: "Checkout", network: "prod", name: "Do not rename" } as const;
    const to = { type: "application", value: "Payment API", customer: "other" } as const;
    expect(INVENTORY_RELATIONS).toEqual(RELATIONS);
    for (const kind of INVENTORY_RELATIONS) {
      const report = inventoryLink(from, kind, to, "2026-04-08T10:30:00Z");
      expect(report).toEqual({
        type: "application", value: "Checkout", network: "prod", seen: false,
        relations: [{ kind, to: { type: "application", value: "Payment API" }, observedAt: "2026-04-08T10:30:00Z" }],
      });
      expect(assetSchema.safeParse(report).success).toBe(true);
    }
  });
  it("validates edits and keeps discovered graph edges read-only", () => {
    const add = { action: "add", from: "portal", to: "payment-api" };
    for (const kind of RELATIONS) expect(changeRelationship.parse({ ...add, kind })).toMatchObject({ ...add, kind });
    for (const kind of ["contains", "owned_by", "presents", "affects"]) expect(changeRelationship.safeParse({ ...add, kind }).success).toBe(false);
    expect(changeRelationship.safeParse({ ...add, kind: "uses", note: "a".repeat(1001) }).success).toBe(false);
    expect(changeRelationship.safeParse({ action: "end", relationshipId: "x" }).success).toBe(false);
    expect(changeRelationship.safeParse({ action: "edit", relationshipId: "x", note: "x" }).success).toBe(false);
  });
  it("defaults to active links in both directions and rejects invalid paging", () => {
    expect(relationshipQuery.parse({})).toEqual({ page: 1, status: "active", direction: "both" });
    expect(relationshipQuery.safeParse({ page: 0 }).success).toBe(false);
    expect(graphQuery.parse({ direction: "incoming" }).direction).toBe("incoming");
    expect(graphQuery.safeParse({ direction: "unrestricted" }).success).toBe(false);
  });
  it("keeps the latest changes or the retained months", () => {
    const events = ["2024-02-03", "2026-01-10", "2026-02-03"].map(at => ({ at, action: "edit" as const, by: "Admin", source: "manual", note: "" }));
    const now = new Date("2026-02-05"), policy = { changes: 1, months: 1 };
    expect(retainEvents(events, { ...policy, keep: "all" }, now)).toEqual(events);
    expect(retainEvents(events, { ...policy, keep: "changes" }, now)).toEqual(events.slice(-1));
    expect(retainEvents(events, { ...policy, keep: "months" }, now)).toEqual(events.slice(1));
  });
});
