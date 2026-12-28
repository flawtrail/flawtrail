import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import type { FakeRequest, FakeResponse } from "@flawtrail/plugin-kit/testing";
import type { Stage } from "../../shared/src/tracker.ts";
import { ADA, finding, trackerSuite, type FakeSystem, type Item } from "../../shared/test/tracker.ts";

const SITE = "https://nordlys-energi.service-now.com";
const GROUP = "287ebd7da9fe198100f92cc8d1d2154e";
const STATES: Record<string, string> = { "1": "New", "2": "In Progress", "3": "On Hold", "6": "Resolved", "7": "Closed", "8": "Canceled" };
const INCIDENT = ["sys_id", "number", "state", "short_description", "description", "impact", "urgency", "assignment_group", "assigned_to", "work_notes", "comments", "correlation_id", "correlation_display", "category", "caller_id", "sys_created_on"];

interface Row extends Item {
  values: Record<string, string>;
}
const error = (status: number, message: string, detail: string | null = null): FakeResponse => ({ status, body: { error: { message, detail }, status: "failure" } });

/** A small ServiceNow with one table. Like the real one it says nothing about fields it doesn't know. */
function serviceNow({ table = "incident", columns = INCIDENT } = {}) {
  let next = 1;
  const move = (row: Row, stage: Stage) => void (row.values.state = { other: "1", progress: "2", done: "7" }[stage]);
  const it: FakeSystem<Row> & { sent: Record<string, string>[]; readOnly: string[] } = {
    items: [],
    created: [],
    comments: [],
    sent: [],
    /** Fields that the account may read but not fill in. */
    readOnly: [],
    behind: false,
    instead: () => undefined,
    add(stage = "other") {
      const id = String(next).padStart(32, "a");
      const row = { id, values: { ...Object.fromEntries(columns.map((c) => [c, ""])), sys_id: id, ...(columns.includes("number") && { number: `INC${String(10_000 + next)}` }) } as Record<string, string> };
      next++;
      it.items.push(row);
      move(row, stage);
      return row;
    },
    move,
    assign: (row, name) => void (row.values.assigned_to = `46d44a5dc0a8010e0000b2c0b2c0b2c0|${name}`),
    remove: (row) => void it.items.splice(it.items.indexOf(row), 1),
    fetch(r: FakeRequest): FakeResponse {
      const other = it.instead(r);
      if (other) return other;
      expect(r.secrets).toEqual(["secret"]);
      expect(r.url.length).toBeLessThanOrEqual(4000);
      const url = new URL(r.url);
      const [, asked, id] = /^\/api\/now\/table\/([^/]+)(?:\/([^/]+))?$/.exec(url.pathname)!;
      const query = url.searchParams.get("sysparm_query") ?? "";
      const all = url.searchParams.get("sysparm_display_value") === "all";
      const fields = url.searchParams.get("sysparm_fields")!.split(",");
      const show = (values: Record<string, string>) =>
        Object.fromEntries(
          fields.flatMap((f) => {
            if (values[f] === undefined) return [];
            const [value = "", name] = values[f].split("|");
            return [[f, all ? { display_value: name ?? (f === "state" ? (STATES[value] ?? value) : value), value } : value]];
          }),
        );
      if (asked === "sys_user_group") return { body: { result: /^name=security operations\^active=true$/i.test(query) ? [show({ sys_id: GROUP, name: "Security Operations" })] : [] } };
      if (asked !== table) return error(400, `Invalid table ${asked}`);

      if (r.method === "POST") {
        const row = it.add();
        const given: Record<string, string> = JSON.parse(r.body!);
        for (const [name, value] of Object.entries(given)) if (columns.includes(name) && !it.readOnly.includes(name)) row.values[name] = value;
        it.sent.push(given);
        it.created.push({ title: given.short_description!, text: given.description!, mark: given.correlation_id! });
        return { status: 201, headers: { location: `${r.url}/${row.id}` }, body: { result: show(row.values) } };
      }
      if (id) {
        const row = it.items.find((i) => i.id === id);
        if (!row) return error(404, "No Record found", "Record doesn't exist or ACL restricts the record retrieval");
        if (r.method === "PATCH") for (const [name, value] of Object.entries(JSON.parse(r.body!))) if (name === "work_notes" && columns.includes(name)) it.comments.push({ id, text: String(value) });
        return { body: { result: show(row.values) } };
      }
      // A part of the query with a field that isn't there is left out, and what is left can find anything.
      const parts = query.split(/\^OR(?!DERBY)/).map((p) => /^(\w+?)(=|IN)([^^]*)/.exec(p)).filter((p) => p && columns.includes(p[1]!));
      const found = it.items.filter((i) => !parts.length || parts.some((p) => p![3]!.split(",").includes(i.values[p![1]!]!)));
      const limit = Number(url.searchParams.get("sysparm_limit"));
      return { body: { result: (it.behind && query.startsWith("correlation_id") ? [] : found).slice(0, limit).map((i) => show(i.values)) } };
    },
  };
  return it;
}

const url = (item: Item) => `${SITE}/nav_to.do?uri=incident.do%3Fsys_id%3D${item.id}`;
const number = (row: Row) => row.values.number!;
const { plugin, press } = trackerSuite<Row>({
  folder: fileURLToPath(new URL("..", import.meta.url)),
  name: "ServiceNow",
  place: "the table incident",
  settings: { site: SITE, user: "flawtrail" },
  secrets: { secret: "s3cret" },
  make: () => serviceNow(),
  field: number,
  label: number,
  url,
  status: { other: "New", progress: "In Progress", done: "Closed" },
  makes: (r) => r.method === "POST",
  typed: (item) => [
    number(item).toLowerCase(),
    url(item),
    `${SITE}/incident.do?sys_id=${item.id}&sysparm_view=ess`,
    `${SITE}/incident.do?sysparm_view=ess&sys_id=${item.id}`,
    `${SITE}/now/nav/ui/classic/params/target/incident.do%3Fsys_id%3D${item.id}%26sysparm_stack%3D`,
    `${SITE}/now/sow/record/incident/${item.id}`,
  ],
  foreign: ["SEC-12", `https://fjord-security.service-now.com/incident.do?sys_id=${"a".repeat(32)}`, `${SITE}/problem.do?sys_id=${"a".repeat(32)}`, `${SITE}/incident.do?sys_id=1`, `${SITE}/now/sow/%`],
  missing: "INC0999999",
  refusals: [
    ["a bad password", error(401, "User Not Authenticated", "Required to provide Auth information"), /doesn't accept the user and password, or the API key.*ServiceNow says: User Not Authenticated/],
    ["an account without the role", error(403, "Operation Failed", "ACL Exception Insert Failed due to security constraints"), /account may not do this in incident.*right role.*ACL Exception Insert Failed/],
    ["a field that must be filled in", error(403, "Operation Failed", "Data Policy Exception: The following fields are mandatory: Business service, Caller"), /^ServiceNow wants something in Business service, Caller\. Fill it in under “Other fields” in the settings/],
    ["anything else it refuses", error(400, "Exception while reading request", "The payload is not valid JSON."), /^ServiceNow refused this\. ServiceNow says: Exception while reading request/],
    ["another address", { status: 302, headers: { location: "https://login.nordlys-energi.example/saml?x=1" }, body: "" }, /sends requests on to https:\/\/login\.nordlys-energi\.example\. Fill in the address of the instance itself/],
  ],
  call: (item) => ({ sys_id: item.id }),
});

describe("the ticket", () => {
  it("has impact, urgency, the group and the mark", async () => {
    const server = serviceNow();
    const p = await plugin(server, { person: ADA, settings: { group: "security operations", fields: "category = software\ncaller_id = 6816f79cc0a8016401c5a33be04be441" } });
    expect(await press(p)).toEqual({ message: "Created INC10001", href: url(server.items[0]!) });
    expect(p.seen.requests.map((r) => r.method)).toEqual(["GET", "GET", "POST"]);
    expect(server.sent[0]).toMatchObject({ impact: "1", urgency: "1", assignment_group: GROUP, category: "software", caller_id: "6816f79cc0a8016401c5a33be04be441", correlation_id: "flawtrail-f1" });
    expect(server.sent[0]!.description).toBe(
      "Open PT-26-001-F01 in Flawtrail (https://flawtrail.test/findings/f1)\n\n- Severity: Critical\n- CVSS: 9.1 (CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:N)\n- System: Customer portal\n\nAffected\n\n- https://portal.example.com/search\n\nThe full write-up is in Flawtrail.",
    );
  });

  it("goes in another table, by the names it has there", async () => {
    const server = serviceNow({ table: "u_security_hole", columns: ["sys_id", "short_description", "description", "u_status", "assigned_to", "u_flawtrail", "u_log"] });
    const settings = { table: "u_security_hole", state: "u_status", mark: "u_flawtrail", notes: "u_log", severity: "", progress: "Working", done: "Fixed" };
    const p = await plugin(server, { person: ADA, settings });
    // It has no number, so its address takes that place.
    const address = `${SITE}/nav_to.do?uri=u_security_hole.do%3Fsys_id%3D${"a".repeat(31)}1`;
    expect(await press(p)).toEqual({ message: "Created u_security_hole aaaaaaaa", href: address });
    expect(p.findings.get("f1")!.ticket).toBe(address);
    server.items[0]!.values.u_status = "Fixed";
    await p.schedule("follow");
    expect(p.seen.retests).toHaveLength(1);
    await p.event("retest_failed", { findingId: "f1" });
    expect(JSON.parse(p.seen.requests.at(-1)!.body!)).toEqual({ u_log: expect.stringContaining("still open") });
  });

  it("signs in with an API key", async () => {
    const server = serviceNow();
    const p = await plugin(server, { person: ADA, settings: { signIn: "key", user: "" } });
    expect(await press(p)).toMatchObject({ message: "Created INC10001" });
    const half = await plugin(server, { person: ADA, settings: { user: "" } });
    await expect(press(half)).rejects.toThrow(/needs a user name/);
  });

  it("is made without what ServiceNow doesn't take, and that is said", async () => {
    const server = serviceNow({ columns: INCIDENT.filter((c) => c !== "impact") });
    server.readOnly = ["urgency"];
    expect(await press(await plugin(server, { person: ADA }))).toMatchObject({ message: "Created INC10001. ServiceNow left out impact, urgency: incident doesn't have that, or the account may not fill it in." });
    const p = await plugin(server, { settings: { onRelease: true }, findings: [{ ...finding, id: "f2" }] });
    await p.event("released_finding", { findingId: "f2" });
    expect(p.seen.logs).toEqual([expect.stringContaining("left out impact, urgency")]);
  });

  it("isn't mixed up with another one when the table has no field for the mark", async () => {
    const server = serviceNow({ columns: INCIDENT.filter((c) => c !== "correlation_id") });
    server.add();
    const p = await plugin(server, { person: ADA });
    await expect(press(p)).rejects.toThrow(/table incident has no field correlation_id/);
    expect(server.created).toHaveLength(0);
  });

  it("isn't another one when the number isn't a field there", async () => {
    const server = serviceNow({ columns: INCIDENT.filter((c) => c !== "number") });
    server.add("progress");
    const p = await plugin(server, { person: ADA, findings: [{ ...finding, ticket: "INC10001" }] });
    await p.schedule("follow");
    expect(p.seen.updates).toHaveLength(0);
    expect(await p.panel("ticket", { findingId: "f1" })).toMatchObject({ blocks: [{ type: "note", text: expect.stringContaining("doesn't have INC10001") }] });
  });

  it.each([
    [{ table: "incidents" }, /has no table incidents/],
    [{ table: "Incident Table" }, /isn't the name of a table or field/],
    [{ group: "Blue Team" }, /no active group “Blue Team”/],
    [{ group: "x^ORactive=true" }, /no active group/],
    [{ fields: "Category = software" }, /isn't the name of a field/],
    [{ fields: "category" }, /has no =/],
  ])("says which setting is wrong: %o", async (settings, message) => {
    const server = serviceNow();
    const p = await plugin(server, { person: ADA, settings });
    await expect(press(p)).rejects.toThrow(message);
    expect(server.created).toHaveLength(0);
  });

  it("says so when the instance is asleep, or couldn't finish", async () => {
    const server = serviceNow();
    const p = await plugin(server, { person: ADA });
    server.instead = () => ({ status: 200, headers: { "content-type": "text/html" }, body: "<html><title>Instance Hibernating page</title></html>" });
    await expect(press(p)).rejects.toThrow(/answers with a page instead of data\. The instance may be asleep/);
    server.instead = () => ({ status: 200, body: { error: { message: "Transaction cancelled: maximum execution time exceeded", detail: "maximum execution time exceeded" }, status: "failure" } });
    await expect(press(p)).rejects.toThrow(/couldn't finish this\. ServiceNow says: Transaction cancelled/);
  });
});

it("says so when a comment has no field to go in", async () => {
  const server = serviceNow({ columns: INCIDENT.filter((c) => c !== "work_notes") });
  const item = server.add();
  const p = await plugin(server, { findings: [{ ...finding, ticket: number(item) }] });
  await expect(p.event("retest_failed", { findingId: "f1" })).rejects.toThrow(/no field work_notes/);
});

describe("hostile text", () => {
  it("never becomes HTML, and fits", async () => {
    const server = serviceNow();
    const code = "[code]<img src=x onerror=alert(1)>[/code]";
    const p = await plugin(server, {
      person: ADA,
      settings: { content: "full", longest: 600 },
      findings: [{ ...finding, title: `${code}\n${"long ".repeat(60)}`, affected: [code], description: `[**code**]<b>x</b>[/**code**] [ /CODE] ![p](https://evil.example/p.png)\n\n${"word ".repeat(1000)}` }],
    });
    await press(p);
    await p.approve("comment", { finding: "f1", text: `${code} [co*de*]x` });
    const { title, text } = server.created[0]!;
    for (const said of [title, text, server.comments[0]!.text]) expect(said).not.toMatch(/\[\/?code/i);
    expect(server.comments[0]!.text).toBe("[ code]<img src=x onerror=alert(1)>[ /code] [ code]x\n\nPT-26-001-F01 in Flawtrail (https://flawtrail.test/findings/f1)");
    expect(title.length).toBeLessThanOrEqual(160);
    expect(title).not.toContain("\n");
    expect(text).toHaveLength(600);
    expect(text).toMatch(/…\n\nThe rest didn't fit\. It is in Flawtrail\.$/);
    expect(text).not.toContain("p.png");
  });

  it("is plain text that people can read", async () => {
    const server = serviceNow();
    const description = "# Head\n\nOne **two** `co*de` [four](https://a.example/x) <https://b.example>  \nfive\n\n- a\n  1. b\n\n     ```sql\n     select 1\n     where 2\n     ```\n- c\n\n> q\n> r\n\n| h | i |\n| --- | --- |\n| 1 | 2 |\n\n---";
    await press(await plugin(server, { person: ADA, findings: [{ ...finding, description, steps: "" }], settings: { content: "full" } }));
    expect(server.created[0]!.text.split("\n\nDescription\n\n")[1]).toBe(
      "Head\n\nOne two `co*de` four (https://a.example/x) https://b.example\nfive\n\n- a\n  1. b\n     select 1\n     where 2\n- c\n\n> q r\n\nh | i\n1 | 2\n\n----",
    );
  });
});

describe("trying the connection", () => {
  it("says what it can see, and makes nothing", async () => {
    const server = serviceNow();
    const p = await plugin(server, { person: ADA, settings: { group: GROUP } });
    expect(await p.action("test")).toEqual({ message: "Flawtrail can read incident in ServiceNow. It shows no records, so check that the account may see them. Whether it can create a ticket shows with the first one." });
    server.add();
    expect(await p.action("test")).toEqual({ message: "Flawtrail can read incident in ServiceNow. Whether it can create a ticket shows with the first one." });
    expect(p.seen.requests.every((r) => r.method === "GET")).toBe(true);
  });

  it("finds a field that isn't there", async () => {
    const server = serviceNow();
    server.add();
    const p = await plugin(server, { person: ADA, settings: { notes: "u_log" } });
    await expect(p.action("test")).rejects.toThrow(/table incident has no field u_log/);
  });
});
