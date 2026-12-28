import { describe, expect, it } from "vitest";
import { loadReportSource } from "@flawtrail/db";

// Who a report names as its team: the people, and the AI agents only where the engagement asks for them.

const member = (name: string, role: string, kind = "human") => ({ role, user: { name, kind, vendor: null } });
const engagement = (more: object) => ({
  id: "e", code: "PT-26-001", title: "Portal", type: "web_app", subtitle: "", versionLabel: "1.0", label: "internal", language: "en", fields: {}, startDate: null, endDate: null, deliveredAt: null, vendor: null, customer: null, themeId: null, themeVersionId: null, theme: null, pluginsExcluded: true,
  systems: [], scope: [], sections: [], paths: [], findings: [],
  members: [member("Recon agent", "agent", "agent"), member("Ingrid Solberg", "lead"), member("Jonas Berg", "tester")],
  agentsInReport: false, ...more,
});
async function team(more: object) {
  const none = { findMany: async () => [], findUnique: async () => null, findFirst: async () => null };
  const prisma = new Proxy({ $queryRaw: async () => [], engagement: { findUnique: async () => engagement(more) } } as Record<string, unknown>, { get: (o, key: string) => o[key] ?? none });
  return (await loadReportSource(prisma as never, "e"))!.data.team.map((m) => `${m.name}, ${m.role}${m.agent ? " (agent)" : ""}`);
}

describe("the team in a report", () => {
  it("is the people", async () => expect(await team({})).toEqual(["Ingrid Solberg, Lead", "Jonas Berg, Tester"]));
  it("has the AI agents after them when the engagement shows them", async () => expect(await team({ agentsInReport: true })).toEqual(["Ingrid Solberg, Lead", "Jonas Berg, Tester", "Recon agent, AI agent (agent)"]));
  it("names them in the language of the report", async () => expect(await team({ agentsInReport: true, language: "nb" })).toContain("Recon agent, AI-agent (agent)"));
});
