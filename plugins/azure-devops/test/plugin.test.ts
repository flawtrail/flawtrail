import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import type { FakeRequest, FakeResponse } from "@flawtrail/plugin-kit/testing";
import type { Stage } from "../../shared/src/tracker.ts";
import { ADA, finding, trackerSuite, type FakeSystem, type Item } from "../../shared/test/tracker.ts";

const ORG = "https://dev.azure.com/nordlys-energi";
const PRIORITY = "Microsoft.VSTS.Common.Priority";
const SEVERITY = "Microsoft.VSTS.Common.Severity";
const STEPS = "Microsoft.VSTS.TCM.ReproSteps";

/** The states of the types of the Agile process, and the group each is in. */
const STATES: Record<string, [name: string, category: string][]> = {
  Task: [["New", "Proposed"], ["Active", "InProgress"], ["Closed", "Completed"], ["Removed", "Removed"]],
  Bug: [["New", "Proposed"], ["Active", "InProgress"], ["Resolved", "Resolved"], ["Closed", "Completed"]],
};
const COMMON = { "System.Title": "Title", "System.Description": "Description", "System.AreaPath": "Area Path", "System.Tags": "Tags", "System.AssignedTo": "Assigned To", [PRIORITY]: "Priority", "Custom.Team": "Team" };
const TYPES: Record<string, Record<string, string>> = { Task: COMMON, Bug: { ...COMMON, [SEVERITY]: "Severity", [STEPS]: "Repro Steps" } };
const AREAS = ["Security", "Security\\Web"];

interface WorkItem extends Item {
  fields: Record<string, unknown>;
}
const error = (status: number, typeKey: string, message: string): FakeResponse => ({
  status,
  body: { $id: "1", innerException: null, message, typeName: `Microsoft.TeamFoundation.WorkItemTracking.Server.${typeKey}, Microsoft.TeamFoundation.WorkItemTracking.Server`, typeKey, errorCode: 0, eventId: 3200 },
});
const SIGN_IN = "<!DOCTYPE html>\r\n<html><head><title>Azure DevOps Services | Sign In</title></head><body>…</body></html>";

/** A small Azure DevOps with one project. */
function azure(root = ORG) {
  let next = 11;
  const move = (item: WorkItem, stage: Stage) => void Object.assign(item.fields, { "System.State": { other: "New", progress: "Active", done: "Closed" }[stage], "System.Reason": { other: "New", progress: "Work started", done: "Completed" }[stage] });
  const it: FakeSystem<WorkItem> & { sent: Record<string, unknown>[]; required: string[] } = {
    items: [],
    created: [],
    comments: [],
    sent: [],
    required: [],
    behind: false,
    instead: () => undefined,
    add(stage = "other") {
      const item = { id: String(next++), fields: { "System.WorkItemType": "Task", "System.TeamProject": "Security", "System.State": "New", "System.Reason": "New" } };
      it.items.push(item);
      move(item, stage);
      return item;
    },
    move,
    assign: (item, name) => void (item.fields["System.AssignedTo"] = { displayName: name, uniqueName: "kari@example.com", id: "0b1c" }),
    remove: (item) => void it.items.splice(it.items.indexOf(item), 1),
    fetch(r: FakeRequest): FakeResponse {
      const other = it.instead(r);
      if (other) return other;
      const url = new URL(r.url);
      expect(r.secrets).toEqual(["token"]);
      expect(url.searchParams.get("api-version")).toBe("6.0");
      expect(r.url.startsWith(`${root}/`)).toBe(true);
      const path = decodeURIComponent(r.url.slice(root.length).split("?")[0]!);
      const body = JSON.parse(r.body ?? "null");
      const pick = ({ id, fields }: WorkItem, names?: string[]) => ({ id: Number(id), rev: 1, fields: names ? Object.fromEntries(names.flatMap((n) => (fields[n] === undefined ? [] : [[n, fields[n]]]))) : fields, url: `${root}/_apis/wit/workItems/${id}` });

      const [, project, rest] = /^(?:\/([^_/][^/]*))?\/_apis\/wit\/(.+)$/.exec(path) ?? [];
      if (!rest) return { status: 404, body: "<html><title>404 - File or directory not found.</title></html>" };
      if (project && project !== "Security") return error(404, "ProjectDoesNotExistWithNameException", `TF200016: The following project does not exist: ${project}. Verify that the name of the project is correct and that the project exists on the specified Azure DevOps Server.`);

      const [, type, states] = /^workitemtypes\/([^/]+)(\/states)?$/.exec(rest) ?? [];
      const noType = (name: string) => error(404, "WorkItemTypeNotFoundException", `VS402323: Work item type ${name} does not exist in project ${project} or you do not have permission to access it.`);
      if (type) {
        if (!TYPES[type]) return noType(type);
        if (states) return { body: { count: STATES[type]!.length, value: STATES[type]!.map(([name, category]) => ({ name, color: "b2b2b2", category })) } };
        return { body: { name: type, referenceName: `Microsoft.VSTS.WorkItemTypes.${type}`, isDisabled: false, fields: Object.entries(TYPES[type]).map(([referenceName, name]) => ({ referenceName, name, alwaysRequired: false })) } };
      }

      if (rest === "wiql") {
        const mark = /CONTAINS '([^']+)'/.exec(body.query)![1]!;
        const found = it.behind ? [] : it.items.filter((i) => String(i.fields["System.Tags"] ?? "").split("; ").includes(mark));
        return { body: { queryType: "flat", workItems: found.map((i) => ({ id: Number(i.id), url: "" })) } };
      }
      if (rest === "workitemsbatch") {
        expect(body.ids.length).toBeLessThanOrEqual(200);
        const value = (body.ids as number[]).map((id) => it.items.find((i) => i.id === String(id))).map((i) => (i ? pick(i, body.fields) : null));
        return { body: { count: value.length, value } };
      }

      const patched: Record<string, string> = Object.fromEntries((Array.isArray(body) ? body : []).map((c: { path: string; value: string }) => [c.path.replace("/fields/", ""), c.value]));
      if (body && r.headers["content-type"] !== "application/json-patch+json") return error(415, "VssRequestContentTypeNotSupportedException", 'The request indicated a Content-Type of "application/json" for method type "POST" which is not supported.');
      const kind = /^workitems\/\$(.+)$/.exec(rest)?.[1];
      if (kind) {
        if (!TYPES[kind]) return noType(kind);
        if (patched["System.AreaPath"] && !AREAS.includes(patched["System.AreaPath"])) return error(400, "WorkItemInvalidTreeNameException", "TF401347: Invalid tree name given for work item -1, field 'System.AreaPath'.");
        const missing = it.required.find((f) => !patched[f]);
        if (missing) return error(400, "RuleValidationException", `TF401320: Rule Error for field ${TYPES[kind][missing]}. Error code: Required, HasValues, LimitedToValues, AllowsOldValue, InvalidEmpty.`);
        const fields = { ...patched, "System.WorkItemType": kind, "System.TeamProject": "Security", "System.State": "New", "System.Reason": "New" };
        if (url.searchParams.get("validateOnly") === "true") return { body: { id: null, rev: 0, fields } };
        const item = { id: String(next++), fields };
        it.items.push(item);
        it.sent.push(patched);
        it.created.push({ title: patched["System.Title"]!, text: patched[STEPS] ?? patched["System.Description"]!, mark: String(patched["System.Tags"]).split("; ").at(-1)! });
        return { body: pick(item) };
      }
      const id = /^workitems\/(\d+)$/.exec(rest)?.[1];
      const item = it.items.find((i) => i.id === id);
      if (!item) return error(404, "WorkItemUnauthorizedAccessException", `TF401232: Work item ${id} does not exist, or you do not have permissions to read it.`);
      if (r.method === "PATCH") it.comments.push({ id: item.id, text: patched["System.History"]! });
      return { body: pick(item, url.searchParams.get("fields")?.split(",")) };
    },
  };
  return it;
}

const url = (item: Item) => `${ORG}/Security/_workitems/edit/${item.id}`;
const TOKEN = /doesn't accept the token\. It may be wrong, expired, or made for another organisation/;
const { plugin, press } = trackerSuite<WorkItem>({
  folder: fileURLToPath(new URL("..", import.meta.url)),
  name: "Azure DevOps",
  place: "the project Security",
  settings: { site: ORG, project: "Security" },
  secrets: { token: "s3cret" },
  make: () => azure(),
  field: url,
  label: (item) => `Task ${item.id}`,
  url,
  status: { other: "New", progress: "Active", done: "Closed (Completed)" },
  makes: (r) => r.url.includes("/workitems/$"),
  typed: (item) => [`AB#${item.id}`, `ab#${item.id}`, `https://DEV.azure.com/Nordlys-Energi/Security/_boards/board/t/Security%20Team/Stories?workitem=${item.id}`, `https://nordlys-energi.visualstudio.com/Security/_workitems/edit/${item.id}/`],
  foreign: ["SEC-12", "https://dev.azure.com/fjord-security/Security/_workitems/edit/11", "https://dev.azure.com/nordlys-energi-old/Security/_workitems/edit/11", `${ORG}/Security/_git/portal/pullrequest/11`, "AB#x1"],
  missing: "AB#404404",
  refusals: [
    ["a bad token", { status: 401, body: "" }, TOKEN],
    ["a bad token, answered with the sign-in page", { status: 203, headers: { "content-type": "text/html; charset=utf-8" }, body: SIGN_IN }, TOKEN],
    ["a bad token, sent on to the sign-in page", { status: 302, headers: { location: "https://spsprodweu5.vssps.visualstudio.com/_signin?realm=dev.azure.com" }, body: "<html><head><title>Object moved</title></head></html>" }, TOKEN],
    ["an account without the right", error(403, "AccessCheckException", "TF401027: You need the Work items (write) permission."), /token needs “Work Items: Read & write”.*Azure DevOps says: TF401027/],
    ["a closed area", error(400, "RuleValidationException", "TF401320: Rule Error for field Team. Error code: HasValues, LimitedToValues, InvalidListValue."), /doesn't take the value for “Team”.*Azure DevOps says/],
    ["anything else it refuses", error(400, "VssPropertyValidationException", "TF401326: Invalid field status 'InvalidType' for field 'Microsoft.VSTS.Common.Priority'."), /^Azure DevOps refused this\. Azure DevOps says: TF401326/],
  ],
  // As the event comes with "Minimal" and "All" resource details.
  call: (item) => ({ eventType: "workitem.updated", publisherId: "tfs", resource: { id: 3, workItemId: Number(item.id), rev: 3 }, resourceVersion: "1.0" }),
});
const making = (p: Awaited<ReturnType<typeof plugin>>) => p.seen.requests.find((r) => r.url.includes("/workitems/$"))!;

describe("the work item", () => {
  it("is a task with a priority, a description and the tags", async () => {
    const server = azure();
    const p = await plugin(server, { person: ADA, settings: { tags: "security, pen test" } });
    await press(p);
    expect(making(p)).toMatchObject({ method: "POST", url: `${ORG}/Security/_apis/wit/workitems/$Task?api-version=6.0`, secrets: ["token"] });
    expect(JSON.parse(making(p).body!)[0]).toEqual({ op: "add", path: `/fields/${PRIORITY}`, value: 1 });
    expect(server.sent[0]).toMatchObject({ "System.Tags": "security; pen test; flawtrail-f1", "System.Description": expect.stringContaining("<h3>Affected</h3>") });
    // Task has no severity, so Azure DevOps would refuse one.
    expect(server.sent[0]).not.toHaveProperty([SEVERITY]);
    expect(server.sent[0]).not.toHaveProperty(["System.AreaPath"]);
  });

  it("is a bug with a severity too, and its text where the form shows it", async () => {
    const server = azure();
    await press(await plugin(server, { person: ADA, findings: [{ ...finding, severity: "medium" }], settings: { type: "Bug", content: "full" } }));
    expect(server.sent[0]).toMatchObject({ [PRIORITY]: 3, [SEVERITY]: "3 - Medium", [STEPS]: expect.stringContaining("<h2>Description</h2><p>The parameter <code>q</code> goes <strong>straight</strong> into the query.</p>") });
    expect(server.sent[0]).not.toHaveProperty(["System.Description"]);
  });

  it.each([
    ["Security\\Web", "Security\\Web"],
    ["\\Web\\", "Security\\Web"],
    ["security/Web", "security\\Web"],
  ])("goes to the area %s", async (areaPath, sent) => {
    const server = azure();
    server.instead = (r) => (r.body?.includes("AreaPath") ? (server.sent.push(JSON.parse(r.body)), { status: 503 }) : undefined);
    await expect(press(await plugin(server, { person: ADA, settings: { areaPath } }))).rejects.toThrow(/503/);
    expect(server.sent[0]).toContainEqual({ op: "add", path: "/fields/System.AreaPath", value: sent });
  });

  it("takes other fields by both of their names, and priorities as an administrator wants them", async () => {
    const server = azure();
    server.required = ["Custom.Team"];
    const settings = { fields: "team = Payments = EU\n\nSystem.AssignedTo = kari@example.com", severity: "CRITICAL = 2" };
    const p = await plugin(server, { person: ADA, findings: [finding, { ...finding, id: "f2", severity: "low" }], settings });
    await press(p);
    expect(server.sent[0]).toMatchObject({ "Custom.Team": "Payments = EU", "System.AssignedTo": "kari@example.com", [PRIORITY]: 2 });
    await p.action("createTicket", { findingId: "f2" });
    expect(server.sent[1]).not.toHaveProperty([PRIORITY]);
  });

  it.each([
    [{ type: "Epic Fail" }, /no work item type with that name/],
    [{ project: "Payments" }, /no project with that name/],
    [{ areaPath: "Nowhere" }, /no such area path/],
    [{ fields: "Colour = red" }, /Task has no field “Colour”/],
    [{ fields: "Colour" }, /line “Colour” in the settings has no =/],
    [{ site: "https://dev.azure.com" }, /no organisation in it/],
  ])("says which setting is wrong: %o", async (settings, message) => {
    const server = azure();
    const p = await plugin(server, { person: ADA, settings });
    await expect(press(p)).rejects.toThrow(message);
    await expect(p.action("test")).rejects.toThrow(message);
    expect(server.created).toHaveLength(0);
  });

  it("names the field that the project wants", async () => {
    const server = azure();
    server.required = ["Custom.Team"];
    const p = await plugin(server, { person: ADA });
    await expect(press(p)).rejects.toThrow("The project wants something in “Team”. Fill it in under “Other fields” in the settings. An administrator checks this in Settings → Plugins.");
  });
});

it("saves the work item also when Azure DevOps stops answering right after", async () => {
  const server = azure();
  server.instead = (r) => (r.url.includes("/states") ? { status: 429, headers: { "retry-after": "60" } } : undefined);
  const p = await plugin(server, { person: ADA });
  expect(await press(p)).toMatchObject({ message: "Created Task 11" });
  expect(p.findings.get("f1")!.ticket).toBe(url({ id: "11" }));
});

describe("the address", () => {
  it.each([
    [`${ORG}/Security/_boards/board`, ORG, "Security"],
    ["https://nordlys-energi.visualstudio.com/Security/_workitems", "https://nordlys-energi.visualstudio.com", "Security"],
    ["https://devops.nordlys-energi.example/tfs/DefaultCollection", "https://devops.nordlys-energi.example/tfs/DefaultCollection", "Security"],
    ["https://devops.nordlys-energi.example/tfs/DefaultCollection/Security/_workitems/edit/5", "https://devops.nordlys-energi.example/tfs/DefaultCollection", "Security"],
    // A collection with the project's name.
    ["https://devops.nordlys-energi.example/Security", "https://devops.nordlys-energi.example/Security", "Security"],
  ])("may be the page that is open: %s", async (site, root) => {
    const server = azure(root);
    const p = await plugin(server, { person: ADA, settings: { site } });
    expect(await press(p)).toMatchObject({ href: `${root}/Security/_workitems/edit/11` });
    expect(await p.panel("ticket", { findingId: "f1" })).toMatchObject({ blocks: [{ items: [{ value: "Task 11" }, {}, {}] }] });
  });

  it("is told apart from one that isn't Azure DevOps", async () => {
    const server = azure();
    const p = await plugin(server, { person: ADA });
    server.instead = () => ({ status: 200, body: "<html><title>Welcome</title></html>" });
    await expect(press(p)).rejects.toThrow(/answers, but not like Azure DevOps/);
    server.instead = () => ({ status: 301, headers: { location: "https://devops.fjord-security.example/x" }, body: "" });
    await expect(press(p)).rejects.toThrow(/sends requests on to https:\/\/devops\.fjord-security\.example\. Fill in the address you end up at/);
  });

  it("is too long for the finding, so a short name takes its place", async () => {
    const root = `https://devops.nordlys-energi.example/${"c".repeat(280)}`;
    const p = await plugin(azure(root), { person: ADA, settings: { site: root } });
    await press(p);
    expect(p.findings.get("f1")!.ticket).toBe("AB#11");
    expect(await p.panel("ticket", { findingId: "f1" })).toMatchObject({ blocks: [{ items: [{ value: "Task 11" }, {}, {}] }] });
  });
});

describe("hostile text", () => {
  it("stays text", async () => {
    const server = azure();
    const nasty = {
      ...finding,
      title: `<img src=x onerror=alert(1)>\n${"long ".repeat(100)}`,
      affected: ['"><script>alert(1)</script>', ...Array.from({ length: 30 }, (_, i) => `host${i}.example.com`)],
      description: '<a href="#" data-vss-mention="version:2.0,x">@Kari</a> ![p](https://evil.example/p.png) [a](https://a.example/"onmouseover="x) [b](javascript:alert(1))\n\n```\n</code></pre><script>\n```\n\n| a | <b> |\n| - | - |\n| `<i>` | 2 |\n\n3. three\n   - <u>\n\n> quoted',
      steps: "*a ".repeat(3000),
      references: ["javascript:alert(1)", "https://a.example/?a=1&b='2'"],
    };
    await press(await plugin(server, { person: ADA, findings: [nasty], settings: { content: "full" } }));
    const { title, text } = server.created[0]!;
    expect(title.length).toBeLessThanOrEqual(255);
    expect(title).not.toContain("\n");
    expect(new Set([...text.matchAll(/<\/?([^\s>]*)/g)].map((m) => m[1]))).toEqual(new Set(["p", "a", "ul", "li", "strong", "h3", "h2", "pre", "code", "table", "tr", "th", "td", "ol", "blockquote"]));
    expect([...text.matchAll(/<(\w+) ([^>]*)>/g)].map((m) => `${m[1]} ${m[2]}`)).toEqual(['a href="https://flawtrail.test/findings/f1"', expect.stringMatching(/^a href="https:\/\/a\.example\/&quot;onmouseover=&quot;x"$/), 'ol start="3"', 'a href="https://a.example/?a=1&amp;b=&#39;2&#39;"']);
    expect(text).toContain("<pre><code>&lt;/code&gt;&lt;/pre&gt;&lt;script&gt;</code></pre>");
    expect(text).toContain('<ol start="3"><li>three<ul><li>&lt;u&gt;</li></ul></li></ol><blockquote><p>quoted</p></blockquote>');
    expect(text).toContain("And 11 more in Flawtrail.");
    expect(text).not.toContain("p.png");
  });

  it("is left out where it doesn't fit", async () => {
    const server = azure();
    await press(await plugin(server, { person: ADA, findings: [{ ...finding, description: `\`\`\`\n${'"'.repeat(200_000)}\n\`\`\``, impact: "Bad." }], settings: { content: "full" } }));
    const { text } = server.created[0]!;
    expect(text.length).toBeLessThan(1_000_000);
    expect(text).toMatch(/<h2>Description<\/h2><p>The rest didn&#39;t fit\. It is in Flawtrail\.<\/p>$/);
  });
});

describe("states", () => {
  const start = async (settings: Record<string, unknown>, fields: Record<string, unknown> = {}) => {
    const server = azure();
    const item = server.add("progress");
    Object.assign(item.fields, fields);
    const p = await plugin(server, { person: ADA, settings, findings: [{ ...finding, ticket: `AB#${item.id}` }] });
    return { p, item, stage: () => p.tool("find_ticket", { finding: "f1" }).then((t) => (t as { stage: string }).stage) };
  };

  it("mean what Azure DevOps says they mean, also in another project", async () => {
    const { p, item, stage } = await start({}, { "System.WorkItemType": "Bug" });
    const seen: Record<string, string> = {};
    for (const [name] of STATES.Bug!) {
      item.fields["System.State"] = name;
      seen[name] = await stage();
    }
    expect(seen).toEqual({ New: "to do", Active: "in progress", Resolved: "done", Closed: "done" });
    // A type that isn't there any more has no groups.
    item.fields["System.WorkItemType"] = "Old kind";
    expect(await stage()).toBe("to do");
    expect(p.seen.requests.some((r) => r.url.includes("/Old%20kind/states"))).toBe(true);
  });

  it("mean what an administrator says, where one did", async () => {
    const done = await start({ done: "new, Verified" });
    expect(await done.stage()).toBe("in progress");
    done.item.fields["System.State"] = "Closed";
    expect(await done.stage()).toBe("to do");
    done.item.fields["System.State"] = "New";
    expect(await done.stage()).toBe("done");

    const both = await start({ done: "Verified", progress: "Doing, active" });
    expect(await both.stage()).toBe("in progress");
    expect(both.p.seen.requests.every((r) => !r.url.includes("/states"))).toBe(true);
  });

  it("show why it is done, unless that says nothing", async () => {
    const { p, item } = await start({});
    const status = () => p.tool("find_ticket", { finding: "f1" }).then((t) => (t as { status: string }).status);
    Object.assign(item.fields, { "System.State": "Closed", "System.Reason": "Cut" });
    expect(await status()).toBe("Closed (Cut)");
    item.fields["System.Reason"] = "Moved to state Closed";
    expect(await status()).toBe("Closed");
    // Older servers send a name with an address behind it.
    item.fields["System.AssignedTo"] = "Kari Nordmann <NORDLYS\\kari>";
    expect(await p.tool("find_ticket", { finding: "f1" })).toMatchObject({ assignee: "Kari Nordmann" });
  });
});

it("keeps following a work item that moved to another project", async () => {
  const server = azure();
  const p = await plugin(server, { settings: { onRelease: true, progress: "Active", done: "Closed" } });
  await p.event("released_finding", { findingId: "f1" });
  Object.assign(server.items[0]!.fields, { "System.TeamProject": "Web Shop", "System.State": "Active" });
  await p.schedule("follow");
  expect(p.findings.get("f1")).toMatchObject({ status: "in_progress", ticket: `${ORG}/Security/_workitems/edit/11` });
  expect(await p.panel("ticket", { findingId: "f1" })).toMatchObject({ blocks: [{ items: [{ value: "Task 11", href: `${ORG}/Web%20Shop/_workitems/edit/11` }, { value: "Active" }, {}] }] });
});

describe("trying the connection", () => {
  it("has Azure DevOps check a work item, and makes none", async () => {
    const server = azure();
    const p = await plugin(server, { person: ADA, settings: { areaPath: "Web", progress: "active", done: "Closed" } });
    expect(await p.action("test")).toEqual({ message: "Flawtrail can create a Task in Security." });
    expect(p.seen.requests.some((r) => r.url.includes("validateOnly=true"))).toBe(true);
    expect(server.items).toHaveLength(0);
  });

  it("finds a state that the type doesn't have", async () => {
    const p = await plugin(azure(), { person: ADA, settings: { done: "Closed, Resolved" } });
    await expect(p.action("test")).rejects.toThrow("Task has no state “Resolved”. It has New, Active, Closed, Removed.");
  });
});

it("reads the work item's number from every shape of the event", async () => {
  const server = azure();
  const item = server.add();
  const secret = "Zq3vT8mK1xW6nB4c";
  const p = await plugin(server, { findings: [{ ...finding, ticket: `AB#${item.id}` }], secrets: { hookSecret: secret } });
  await p.schedule("follow");
  const call = (message: unknown) => p.hook("changed", { headers: { authorization: `Bearer ${secret}` }, body: JSON.stringify(message) });
  const id = Number(item.id);
  // The example in the documentation has the work item itself as the resource.
  expect(await call({ eventType: "workitem.updated", resource: { id, rev: 1, fields: {} } })).toMatchObject({ body: "Thank you." });
  for (const message of [{ eventType: "build.complete", resource: { id } }, { eventType: "workitem.updated", resource: null }, { eventType: "workitem.updated", resource: { id: "x" } }]) expect(await call(message)).toMatchObject({ body: "No finding has this ticket." });
});
