import { use } from "./agent-helpers";
import { test, expect } from "./fixtures";
import { apiAs, engagementIds } from "./helpers";

// The agent flow end to end: an agent submits a finding over its own API
// with a token, it lands in triage, a tester accepts it with one key, and
// it becomes a numbered draft. The test issues its own token and finding and
// removes both afterwards.
test.skip(({ isMobile }) => isMobile, "keyboard flow; the API part doesn't depend on the screen");

test("an agent's finding lands in triage and a person accepts it", async ({ page, playwright, baseURL }) => {
  const admin = await apiAs(playwright, baseURL!, "admin");
  const engagementId = (await engagementIds(admin))["PT-26-016"]!;
  const agents = (await (await admin.get("/api/agents")).json()) as { id: string; name: string }[];
  const recon = agents.find((a) => a.name === "Recon agent")!;
  const issued = await admin.post(`/api/agents/${recon.id}/tokens`, { data: { name: "e2e", scope: "write", expiresInDays: 1 } });
  expect(issued.ok()).toBe(true);
  const token = (await issued.json()) as { id: string; secret: string };
  // Only the token: inside a test, new contexts otherwise start with the admin's session.
  const agent = await playwright.request.newContext({ baseURL, storageState: { cookies: [], origins: [] }, extraHTTPHeaders: { authorization: `Bearer ${token.secret}` } });
  const title = `GraphQL introspection enabled on the meter API (e2e ${Date.now()})`;
  let findingId = "";
  try {
    const me = await agent.get("/api/v1/me");
    expect(me.status()).toBe(200);
    const submitted = await agent.post(`/api/v1/engagements/${engagementId}/findings`, {
      data: {
        title,
        severity: "low",
        system: "METER",
        affected: ["https://meter-api.nordlys.example/graphql"],
        description: "The GraphQL endpoint answers introspection queries without authentication.",
        evidence: [{ kind: "http", caption: "Introspection query", request: "POST /graphql HTTP/1.1\nHost: meter-api.nordlys.example\n\n{\"query\":\"{__schema{types{name}}}\"}", response: "HTTP/1.1 200 OK\n\n{\"data\":{\"__schema\":{…}}}" }, { kind: "note", body: "The schema names 41 types, six of them for staff." }],
      },
    });
    expect(submitted.status(), await submitted.text()).toBeLessThan(300);
    findingId = ((await submitted.json()) as { findingId: string }).findingId;
    // A file goes in with a pass of its own, and then on the finding.
    const way = (await (await agent.post("/api/v1/uploads")).json()) as { address: string; header: string };
    const sent = await agent.put(way.address, { data: Buffer.from("%PDF-1.4\n%%EOF"), headers: { authorization: way.header.slice("Authorization: ".length) } });
    const { fileId } = (await sent.json()) as { fileId: string };
    const added = await agent.post(`/api/v1/findings/${findingId}/evidence`, { data: { evidence: [{ kind: "file", fileId, caption: "The schema, printed" }] } });
    expect(added.status(), await added.text()).toBe(201);

    // The agent can't do what people do: no browser API, no QA.
    expect([401, 403]).toContain((await agent.get(`/api/findings/${findingId}`)).status());

    await page.goto(`/engagements/${engagementId}/triage`);
    const row = page.locator(`[data-triage="${findingId}"]`);
    await expect(row).toBeVisible();
    await expect(row).toContainText("Recon agent");
    await row.click();
    await page.keyboard.press("a");
    await expect(page.getByText(/^Accepted as F-\d+/)).toBeVisible();
    await expect(row).toHaveCount(0);

    const after = (await (await admin.get(`/api/findings/${findingId}`)).json()) as { state: string; number: number | null; createdBy: { name: string } | null };
    expect(after.state).toBe("draft");
    expect(after.number).not.toBeNull();

    // Accepted now, and it can still be given more proof and be talked about, with the team only.
    const more = await agent.post(`/api/v1/findings/${findingId}/evidence`, { data: { evidence: [{ kind: "text", caption: "Still open after the restart", body: "200 OK" }] } });
    expect(more.status(), await more.text()).toBe(201);
    const said = await agent.post(`/api/v1/findings/${findingId}/comments`, { data: { text: "Ask the owner about the staging copy." } });
    expect(said.status(), await said.text()).toBe(201);
    expect((await use(agent, "add_comment", { findingId, text: "The live one is clean." })).value).toMatchObject({ findingId, visibility: "internal" });
    await page.goto(`/findings/${findingId}`);
    await expect(page.getByRole("textbox", { name: "Caption" }).last()).toHaveValue("Still open after the restart");
    await expect(page.getByText("Ask the owner about the staging copy.")).toBeVisible();
    const read = (await (await agent.get(`/api/v1/findings/${findingId}`)).json()) as { evidence: { internal: boolean }[]; comments: { visibility: string; text: string }[] };
    expect(read.evidence.some((e) => e.internal)).toBe(false);
    expect(read.comments).toMatchObject([{ visibility: "internal", text: "Ask the owner about the staging copy." }, { visibility: "internal", text: "The live one is clean." }]);
    expect((await use(agent, "get_finding", { findingId })).value).toEqual(read);
  } finally {
    if (findingId) await admin.delete(`/api/findings/${findingId}`);
    await admin.delete(`/api/agents/tokens/${token.id}`);
    await agent.dispose();
    await admin.dispose();
  }
});
