import { createHmac } from "node:crypto";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { closeSandboxes, testPlugin, type TestOptions } from "@flawtrail/plugin-kit/testing";
import { github, type FakeGitHub } from "../../shared/test/github.ts";
import type { Excerpt } from "../src/links.ts";
import type { Screen } from "../src/server.ts";

const folder = fileURLToPath(new URL("..", import.meta.url));
afterAll(closeSandboxes);

const SHA = "3f2a91c0b7d4e8f6a1c25b9d0e7f3a4b6c8d9e01";
const OLD = "9b1c0d2e3f4a5b6c7d8e9f0a1b2c3d4e5f6a7b8c";
const SEARCH = Array.from({ length: 120 }, (_, i) => `line ${i + 1}`).join("\n") + "\n";
const PORTAL = { id: "s1", key: "PORTAL", name: "Customer portal" };
/** As somebody on the test team sees it. */
const finding = { id: "f1", ref: "PT-26-001-F01", title: "SQL injection in search", system: PORTAL, canEdit: true, canRemediate: false };
/** As the owner of the system sees it. */
const owned = { ...finding, state: null, canEdit: false, canRemediate: true };
const ADA = { id: "u1", name: "Ada" };
const BO = { id: "u2", name: "Bo" };

function acme(o?: Parameters<typeof github>[0]) {
  const server = github(o);
  const portal = server.repository("acme/portal");
  server.commit(portal, SHA, { "src/search.ts": SEARCH, "src/å b/c#.md": "# One\r\nTwo\r\n", "logo.png": "\x89PNG\0\0", "package.json": "{}", "list.json": '[{"type":"file"}]' }, ["heads/main", "heads/feature/search", "tags/v1"], "Escape the search\n\nLong story.");
  server.commit(portal, OLD, { "src/search.ts": "old\n" }, ["tags/feature"]);
  return { server, portal };
}
async function start(o: TestOptions = {}, { server, portal } = acme()) {
  const p = await testPlugin(folder, { findings: [finding], person: ADA, secrets: { token: "s3cret", hookSecret: "a-long-random-text" }, fetch: (r) => server.fetch(r), ...o, settings: { repositories: "PORTAL = acme/portal", ...o.settings } });
  const call = <T>(name: string, input?: unknown, findingId = "f1") => p.call(name, input, { findingId }) as Promise<T>;
  return { p, server, portal, add: (address: string, findingId?: string) => call<Screen>("add", { address }, findingId), show: () => call<Screen>("links"), code: async (at = 0) => call<Excerpt>("code", { key: (await call<Screen>("links")).links[at]!.key }), call };
}
/** The same, started by Flawtrail itself, with something that is linked already. */
const later = async (s: Awaited<ReturnType<typeof start>>, o: TestOptions = {}) => {
  const t = await start({ findings: [{ ...owned, ...s.p.findings.get("f1") }], ...o, person: null }, { server: s.server, portal: s.portal });
  for (const [key, value] of s.p.seen.storage) t.p.seen.storage.set(key, value);
  return t;
};
const BLOB = "https://github.com/acme/portal/blob";

describe("linking code", () => {
  it("keeps the commit, not the branch, and never the code", async () => {
    const { p, add } = await start();
    const { links } = await add(`${BLOB}/main/src/search.ts#L40-L52`);
    expect(links).toMatchObject([{ kind: "code", title: "src/search.ts:40-52", detail: "acme/portal at 3f2a91c", url: `${BLOB}/${SHA}/src/search.ts#L40-L52`, code: true, removable: true }]);
    expect(JSON.stringify([...p.seen.storage])).not.toContain("line 40");
    expect(p.seen.requests.every((r) => r.method === "GET" && r.secrets.join() === "token")).toBe(true);
  });

  it.each([
    ["a branch with a slash in it", `${BLOB}/feature/search/src/search.ts#L7`, `${BLOB}/${SHA}/src/search.ts#L7`],
    ["a tag", `${BLOB}/v1/src/search.ts`, `${BLOB}/${SHA}/src/search.ts`],
    ["a commit", `${BLOB}/${OLD}/src/search.ts#L1`, `${BLOB}/${OLD}/src/search.ts#L1`],
    ["the start of a commit", `${BLOB}/9b1c0d2/src/search.ts`, `${BLOB}/${OLD}/src/search.ts`],
    ["the page that says who wrote it", `https://www.github.com/acme/portal/blame/main/src/search.ts#L9`, `${BLOB}/${SHA}/src/search.ts#L9`],
    ["a selection that ends in the middle of a line", `${BLOB}/main/src/search.ts#L12C3-L8C1`, `${BLOB}/${SHA}/src/search.ts#L8-L12`],
    ["signs in the name, and Markdown", `${BLOB}/main/src/%C3%A5%20b/c%23.md?plain=1#L2`, `${BLOB}/${SHA}/src/%C3%A5%20b/c%23.md?plain=1#L2`],
  ])("understands %s", async (_what, address, url) => {
    const { add } = await start();
    expect((await add(address)).links).toMatchObject([{ url }]);
  });

  it.each([
    ["not an address", "That isn't a full address. Paste the address of a file, a pull request or a commit."],
    ["https://gitlab.com/acme/portal/blob/main/a.ts", "That isn't an address at github.com."],
    ["https://github.com/acme/portal", "Paste the address of a file, a pull request or a commit."],
    ["https://github.com/acme/portal/tree/main/src", "That is a folder. Open a file in it, choose the lines, and paste that address."],
    ["https://github.com/acme/portal/blob/main/src", "That is a folder. Choose a file in it."],
    ["https://github.com/acme/portal/issues/4", "It belongs in the finding's Ticket field."],
    [`${BLOB}/main/src/%2e%2e%2f%2e%2e%2fsecret`, "That isn't an address at github.com."],
    [`${BLOB}/main/nothing.ts`, "GitHub can't find that file, or the token may not see it."],
    [`${BLOB}/nobranch/src/search.ts`, "GitHub can't find that file, or the token may not see it."],
    [`${BLOB}/main/src/search.ts#L119-L121`, "src/search.ts has 120 lines there, so it has no line 121."],
    [`${BLOB}/main/logo.png`, "That file isn't text"],
    ["https://github.com/acme/portal/pull/99", "GitHub can't find acme/portal#99, or the token may not see it."],
    ["https://github.com/acme/portal/commit/abcdef1234", "GitHub can't find that commit, or the token may not see it."],
    ["https://github.com/acme/other/pull/1", "acme/other isn't one of the repositories in the settings for this system. An administrator checks this in Settings → Plugins."],
  ])("explains what it can't link: %s", async (address, message) => {
    const { p, add } = await start();
    await expect(add(address)).rejects.toThrow(message);
    expect(p.seen.storage.size).toBe(0);
  });

  it("links the same thing once, and not without end", async () => {
    const { add } = await start();
    await add(`${BLOB}/main/src/search.ts#L1`);
    await expect(add(`${BLOB}/v1/src/search.ts#L1`)).rejects.toThrow("That is linked already.");
    for (let i = 2; i <= 20; i++) await add(`${BLOB}/main/src/search.ts#L${i}`);
    await expect(add(`${BLOB}/main/src/search.ts#L21`)).rejects.toThrow("A finding can have 20 links. Remove one first.");
  });

  it("reads a list in a file as a file", async () => {
    const { add, code } = await start();
    await add(`${BLOB}/main/list.json`);
    expect(await code()).toEqual({ from: 1, lines: ['[{"type":"file"}]'], more: 0 });
  });
});

describe("choosing a file", () => {
  it("shows repositories, branches and folders on the way", async () => {
    const s = acme();
    for (const name of ["acme/api", "other/thing"]) s.server.repository(name);
    const { call } = await start({ settings: { repositories: "PORTAL = acme/portal\nHR = acme/hr\nacme/*" } }, s);
    expect(await call("browse", {})).toEqual(["acme/api", "acme/portal"]);
    expect(await call("browse", { repository: "acme/portal" })).toEqual(["main", "feature/search"]);
    expect(await call("browse", { repository: "acme/portal", branch: "main", folder: "" })).toEqual(["src/", "logo.png", "package.json", "list.json"]);
    expect(await call("browse", { repository: "acme/portal", branch: "feature/search", folder: "src/" })).toEqual(["src/search.ts", "src/å b/"]);
    expect(await call("browse", { repository: "acme/portal", branch: "main", folder: "none/" })).toEqual([]);
    expect((await call<Screen>("add", { repository: "acme/portal", branch: "feature/search", path: "src/search.ts", lines: "52 - 40" })).links).toMatchObject([{ url: `${BLOB}/${SHA}/src/search.ts#L40-L52` }]);
  });

  it.each([
    [{ repository: "", branch: "main", path: "a" }, "Choose a repository."],
    [{ repository: "acme/portal", branch: "../main", path: "a" }, "Choose a branch, a tag or a commit."],
    [{ repository: "acme/portal", branch: "main", path: "../../user" }, "Choose a file."],
    [{ repository: "acme/portal", branch: "main", path: "src/search.ts", lines: "all" }, "Write the lines as 40 or 40-52."],
    [{ repository: "acme/portal", branch: "main", path: "src/none.ts" }, "src/none.ts isn't in main."],
    [{ repository: "acme/portal", branch: "none", path: "src/search.ts" }, "GitHub can't find none in acme/portal"],
    [{ repository: "acme/secret", branch: "main", path: "a" }, "acme/secret isn't one of the repositories in the settings"],
    [{ repository: "acme/portal", branch: "x".repeat(300), path: "a" }, "That is too long."],
  ])("explains what is wrong: %o", async (given, message) => {
    const { call } = await start();
    await expect(call("add", given)).rejects.toThrow(message);
  });

  it("doesn't leave the settings, nor the folder", async () => {
    const { p, call } = await start();
    await expect(call("browse", { repository: "acme/secret" })).rejects.toThrow("isn't one of the repositories");
    await expect(call("browse", { repository: "acme/portal", branch: "main", folder: "../../" })).rejects.toThrow("Choose a file.");
    expect(p.seen.requests).toEqual([]);
  });
});

describe("the code under a link", () => {
  it("is the linked lines, as they were", async () => {
    const { server, portal, add, code } = await start();
    await add(`${BLOB}/main/src/search.ts#L40-L42`);
    server.commit(portal, OLD, { "src/search.ts": "all new\n" }, ["heads/main"]);
    expect(await code()).toEqual({ from: 40, lines: ["line 40", "line 41", "line 42"], more: 0 });
  });

  it("is never very long or very wide", async () => {
    const { server, portal, add, code } = await start();
    server.commit(portal, "a".repeat(40), { "wide.js": `${"x".repeat(5000)}\n`, "long.js": "y\n".repeat(200_000) }, ["heads/build"]);
    await add(`${BLOB}/main/src/search.ts#L1-L120`);
    await add(`${BLOB}/main/src/search.ts`);
    await add(`${BLOB}/build/wide.js`);
    await add(`${BLOB}/build/long.js#L199999-L200000`);
    expect(await code(0)).toMatchObject({ lines: { length: 80 }, more: 40 });
    expect(await code(1)).toMatchObject({ from: 1, lines: { length: 30 }, more: 90 });
    expect((await code(2)).lines[0]).toHaveLength(401);
    expect(await code(3)).toEqual({ from: 199_999, lines: ["y", "y"], more: 0 });
  });

  it("is for people who can open the engagement in full, unless the settings say otherwise", async () => {
    const team = await start();
    await team.add(`${BLOB}/main/src/search.ts#L1`);
    const owner = async (settings = {}) => {
      const s = await start({ findings: [owned], person: BO, settings }, team);
      for (const [key, value] of team.p.seen.storage) s.p.seen.storage.set(key, value);
      return s;
    };
    const closed = await owner();
    expect(await closed.show()).toMatchObject({ links: [{ title: "src/search.ts:1", code: false, removable: false }], mayLink: true, mayBrowse: false, ownersSee: false });
    await expect(closed.code()).rejects.toThrow("Only people who can open the engagement in full see code.");
    await expect(closed.call("browse", {})).rejects.toThrow("Paste the address of the file instead.");
    expect(closed.p.seen.requests).toEqual([]);
    const open = await owner({ showCode: true });
    expect(await open.show()).toMatchObject({ links: [{ code: true }], mayBrowse: true, ownersSee: true });
    expect(await open.code()).toMatchObject({ lines: ["line 1"] });
  });

  it("goes away with the repository's place in the settings", async () => {
    const first = await start({ settings: { repositories: "acme/portal" } });
    await first.add(`${BLOB}/main/src/search.ts#L1`);
    first.portal.pulls.push({ id: 9, number: 9, title: "A fix", state: "open", draft: false, mergedAt: null });
    await first.add("https://github.com/acme/portal/pull/9");
    const after = await start({ settings: { repositories: "HR = acme/portal" } }, first);
    for (const [key, value] of first.p.seen.storage) after.p.seen.storage.set(key, value);
    expect(await after.show()).toMatchObject({ links: [{ code: false }, { state: "open" }] });
    await expect(after.code()).rejects.toThrow("acme/portal isn't one of the repositories in the settings for this system");
    expect(after.p.seen.requests).toEqual([]);
  });

  it("explains a file that is gone, and a key it doesn't know", async () => {
    const { portal, add, code, call } = await start();
    await add(`${BLOB}/main/src/search.ts#L1`);
    portal.commits[SHA]!.files = {};
    await expect(code()).rejects.toThrow("GitHub doesn't have this file any more, or the token may not see it.");
    for (const key of ["link:0000000000000000", "tested", "", 5]) await expect(call("code", { key })).rejects.toThrow("That link isn't there any more.");
  });
});

describe("who may link", () => {
  it("testers and people who follow the fix", async () => {
    const nobody = await start({ findings: [{ ...finding, canEdit: false }] });
    expect(await nobody.show()).toMatchObject({ mayLink: false, links: [] });
    await expect(nobody.add(`${BLOB}/main/src/search.ts`)).rejects.toThrow("Only the testers and the people who follow the fix can link something.");
    expect(nobody.p.seen.requests).toEqual([]);
  });

  it("owners remove what they linked themselves, testers everything", async () => {
    const owner = await start({ findings: [owned], person: BO });
    const { links } = await owner.add(`${BLOB}/main/src/search.ts#L1`);
    expect(links).toMatchObject([{ removable: true }]);
    const { key } = links[0]!;
    const as = async (o: TestOptions) => {
      const s = await start(o, owner);
      for (const [k, value] of owner.p.seen.storage) s.p.seen.storage.set(k, value);
      return s.call<Screen>("remove", { key });
    };
    await expect(as({ findings: [owned] })).rejects.toThrow("Only the testers and whoever linked this can remove it.");
    expect(await as({})).toMatchObject({ links: [] });
    expect(await owner.call("remove", { key })).toMatchObject({ links: [] });
  });
});

describe("pull requests and commits", () => {
  it("are shown as they are now", async () => {
    const { server, portal, add, show } = await start();
    const pull = server.pull(portal, { title: "Escape the\nsearch parameter", draft: true });
    await add("https://github.com/acme/portal/pull/1/files#diff-1");
    await add(`https://github.com/acme/portal/commit/${SHA.slice(0, 10)}`);
    expect((await show()).links).toMatchObject([
      { kind: "pull", title: "Escape the search parameter", detail: "acme/portal#1", state: "draft", url: "https://github.com/acme/portal/pull/1", code: false },
      { kind: "commit", title: "Escape the search", detail: "acme/portal at 3f2a91c", url: `https://github.com/acme/portal/commit/${SHA}` },
    ]);
    pull.draft = false;
    expect((await show()).links[0]).toMatchObject({ state: "open" });
    pull.state = "closed";
    expect((await show()).links[0]).toMatchObject({ state: "closed" });
    server.merge(pull, Date.parse("2026-02-03T10:00:00Z"));
    expect((await show()).links[0]).toMatchObject({ state: "merged", detail: "acme/portal#1, merged 2026-02-03" });
  });

  it("stay there when GitHub doesn't answer", async () => {
    const { p, server, portal, add, show } = await start();
    server.pull(portal);
    await add("https://github.com/acme/portal/pull/1");
    server.instead = () => ({ status: 500 });
    expect(await show()).toMatchObject({ links: [{ title: "A pull request", state: "open" }], problem: "GitHub answered with status 500." });
    expect(await p.panel("merged", { findingId: "f1" })).toBeNull();
  });
});

describe("a merged fix", () => {
  const MERGED = Date.parse("2026-02-03T10:00:00Z");
  async function linked(o: TestOptions = {}, more = 1) {
    const s = await start({ findings: [owned], person: BO, ...o });
    const all = Array.from({ length: more }, (_, i) => s.server.pull(s.portal, { title: `Fix ${i + 1}` }));
    for (const pull of all) await s.add(`https://github.com/acme/portal/pull/${pull.number}`);
    return { ...s, all };
  }

  it("is offered as a reason for a retest, to people who may ask for one", async () => {
    const { p, server, all } = await linked({}, 2);
    expect(await p.panel("merged", { findingId: "f1" })).toBeNull();
    server.merge(all[0]!, MERGED);
    expect(await p.panel("merged", { findingId: "f1" })).toEqual({ blocks: [{ type: "note", tone: "info", text: "acme/portal#1 is merged. acme/portal#2 is still open. Ask for a retest when the fix is in place." }], actions: ["askRetest"] });
    server.merge(all[1]!, MERGED);
    expect(await p.panel("merged", { findingId: "f1" })).toMatchObject({ blocks: [{ tone: "success", text: "acme/portal#1, acme/portal#2 are merged. Ask for a retest when the fix is in place." }] });
    expect(await p.action("askRetest", { findingId: "f1" })).toEqual({ message: "The testers were asked for a retest." });
    expect(p.seen.retests).toEqual([{ id: "f1", note: "acme/portal#1 is merged on GitHub: Fix 1\nhttps://github.com/acme/portal/pull/1\n\nacme/portal#2 is merged on GitHub: Fix 2\nhttps://github.com/acme/portal/pull/2" }]);
    expect(await p.panel("merged", { findingId: "f1" })).toBeNull();
    // It failed. The same pull request doesn't fix it now either.
    p.findings.get("f1")!.status = "open";
    expect(await p.panel("merged", { findingId: "f1" })).toBeNull();
    await expect(p.action("askRetest", { findingId: "f1" })).rejects.toThrow("No linked pull request was merged since the last retest.");
  });

  it("isn't offered to testers, nor for findings that aren't open", async () => {
    for (const change of [{ canRemediate: false }, { status: "resolved" as const }, { released: false }]) {
      const { p, server, all } = await linked({ findings: [{ ...owned, canEdit: true, ...change }] });
      server.merge(all[0]!);
      expect(await p.panel("merged", { findingId: "f1" }), JSON.stringify(change)).toBeNull();
    }
  });

  it("says nothing new when it was merged before a retest that failed", async () => {
    const first = await linked();
    first.server.merge(first.all[0]!, Date.parse("2026-01-01T10:00:00Z"));
    const s = await later(first, { settings: { retest: true } });
    await s.p.event("retest_failed", { findingId: "f1" });
    expect(await s.p.panel("merged", { findingId: "f1" })).toBeNull();
    await s.p.schedule("follow");
    expect(s.p.seen.retests).toEqual([]);
    const none = await start({ person: null });
    await none.p.event("retest_failed", { findingId: "f1" });
    expect(none.p.seen.storage.size).toBe(0);
  });

  it("asks by itself when that is turned on, once all of them are done", async () => {
    const first = await linked({}, 3);
    const off = await later(first);
    await off.p.schedule("follow");
    expect(off.p.seen.requests).toEqual([]);

    const s = await later(first, { settings: { retest: true } });
    const [a, b, c] = first.all;
    s.server.merge(a!);
    await s.p.schedule("follow");
    expect(s.p.seen.retests).toEqual([]);
    s.server.merge(b!);
    c!.state = "closed";
    await s.p.schedule("follow");
    expect(s.p.seen.retests).toEqual([{ id: "f1", note: expect.stringMatching(/#1 is merged[\s\S]+#2 is merged/) }]);
    expect(s.p.seen.retests[0]!.note).not.toContain("#3");
    // Everything is settled, so there is nothing left to ask about.
    s.p.findings.get("f1")!.status = "open";
    const asked = s.p.seen.requests.length;
    await s.p.schedule("follow");
    expect(s.p.seen.requests).toHaveLength(asked);
  });

  it("doesn't ask when they were all closed without a merge, or the number belongs to another one now", async () => {
    const first = await linked({}, 2);
    const s = await later(first, { settings: { retest: true } });
    first.all[0]!.state = "closed";
    s.server.merge(first.all[1]!);
    first.all[1]!.id = 5;
    await s.p.schedule("follow");
    expect(s.p.seen.retests).toEqual([]);
  });

  it("takes turns when there are very many, and stops when GitHub has enough", async () => {
    const first = await linked();
    const s = await later(first, { settings: { retest: true } });
    const [entry] = [...s.p.seen.storage.values()].filter((v) => v.key.startsWith("link:"));
    for (let i = 2; i <= 200; i++) {
      s.server.pull(s.portal);
      s.p.seen.storage.set(`f1||link:${i}`, { ...entry!, key: `link:${i}`, value: { ...(entry!.value as object), number: i, id: first.portal.pulls[i - 1]!.id, url: `https://github.com/acme/portal/pull/${i}` } });
    }
    await s.p.schedule("follow");
    await s.p.schedule("follow");
    expect(new Set(s.p.seen.requests.map((r) => r.url)).size).toBe(200);
    expect(s.p.seen.requests).toHaveLength(300);
    s.server.instead = () => ({ status: 429, headers: { "retry-after": "600" } });
    await expect(s.p.schedule("follow")).rejects.toThrow("Try again in 10 minutes");
    expect(s.p.seen.requests).toHaveLength(301);
  });

  it("comes at once with the webhook", async () => {
    const first = await linked();
    const send = (s: Awaited<ReturnType<typeof start>>, event: string, payload: unknown, secret = "a-long-random-text") => {
      const body = typeof payload === "string" ? payload : JSON.stringify(payload);
      return s.p.hook("changed", { headers: { "x-github-event": event, "x-hub-signature-256": `sha256=${createHmac("sha256", secret).update(body).digest("hex")}` }, body });
    };
    const closed = { action: "closed", pull_request: { id: first.all[0]!.id } };
    const off = await later(first);
    expect(await send(off, "pull_request", closed)).toMatchObject({ body: expect.stringContaining("nothing to do") });
    const s = await later(first, { settings: { retest: true } });
    expect(await send(s, "pull_request", closed, "wrong")).toMatchObject({ status: 401 });
    expect(await send(s, "ping", {})).toMatchObject({ status: 200, body: "Flawtrail is listening." });
    expect(await send(s, "push", {})).toMatchObject({ status: 200, body: "Flawtrail only needs the event “Pull requests”." });
    expect(await send(s, "pull_request", "payload=1")).toMatchObject({ status: 400 });
    for (const other of [{ ...closed, action: "synchronize" }, { action: "closed", pull_request: { id: 5 } }, "null"]) expect(await send(s, "pull_request", other)).toMatchObject({ status: 200, body: "Nothing to do." });
    expect(s.p.seen.requests).toEqual([]);
    // It is said to be merged, but GitHub itself doesn't say so.
    await send(s, "pull_request", { ...closed, pull_request: { ...closed.pull_request, merged: true } });
    expect(s.p.seen.retests).toEqual([]);
    s.server.merge(first.all[0]!);
    for (let i = 0; i < 2; i++) expect(await send(s, "pull_request", closed)).toMatchObject({ status: 200, body: "Thank you." });
    expect(s.p.seen.retests).toHaveLength(1);
    const without = await later(first, { secrets: { token: "s3cret" } });
    expect(await send(without, "pull_request", closed)).toMatchObject({ status: 403 });
  });
});

describe("the connection", () => {
  it("is tried for each repository and each right", async () => {
    const s = acme();
    const { p } = await start({ settings: { repositories: "PORTAL = acme/portal\nacme/*" } }, s);
    expect(await p.action("test")).toEqual({ message: "The token can read acme/portal, acme/*." });
    const wrong = async () => p.action("test").then(() => "", (e: Error) => e.message.split("\n")[0]);
    s.server.rights = { issues: "write" };
    expect(await wrong()).toBe("acme/portal: the token needs “Contents: Read-only”. And 1 more, under Latest runs on the plugin's page.");
    expect(p.seen.logs.join()).toContain("acme/portal: the token needs “Pull requests: Read-only”.");
    s.server.rights = { contents: "read", pull_requests: "read" };
    s.server.rename(s.portal, "acme/shop");
    expect(await wrong()).toBe("acme/portal is called acme/shop now. Add that name to the settings, and keep the old one for what is linked already.");
    s.server.instead = () => ({ status: 401, body: { message: "Bad credentials" } });
    expect(await wrong()).toMatch(/^acme\/portal: GitHub doesn't accept the token\. .+ GitHub says: Bad credentials$/);
  });

  it("still finds what was linked before a repository got another name", async () => {
    const { server, portal, add, code } = await start();
    await add(`${BLOB}/main/src/search.ts#L1`);
    server.rename(portal, "acme/shop");
    expect(await code()).toMatchObject({ lines: ["line 1"] });
  });

  it("goes to GitHub Enterprise Server at its own address only", async () => {
    const site = "https://github.nordlys.example";
    const { p, add } = await start({ settings: { server: site } }, acme({ site }));
    expect((await add(`${site}/acme/portal/blob/main/src/search.ts#L3`)).links).toMatchObject([{ url: `${site}/acme/portal/blob/${SHA}/src/search.ts#L3` }]);
    await expect(add(`${BLOB}/main/src/search.ts#L3`)).rejects.toThrow("That isn't an address at github.nordlys.example.");
    expect(p.seen.requests.every((r) => r.url.startsWith(`${site}/api/v3/`))).toBe(true);
    expect(p.manifest).toMatchObject({ permissions: ["read:findings", "read:drafts", "write:remediation"], hosts: ["api.github.com", "{server}"] });
  });
});

describe("agents", () => {
  const SCOUT = { id: "a1", name: "Scout", agent: true };
  const PULL = "https://github.com/acme/portal/pull/1";

  it("look up what is linked and whether the fix is merged, without the code", async () => {
    const s = await start();
    const pull = s.server.pull(s.portal, { title: "Escape the search" });
    await s.add(`${BLOB}/main/src/search.ts#L40-L52`);
    await s.add(PULL);
    const agent = await start({ person: SCOUT, findings: [{ ...finding, canEdit: false }] }, s);
    for (const [key, value] of s.p.seen.storage) agent.p.seen.storage.set(key, value);
    const find = () => agent.p.tool("find_links", { finding: "f1" });
    const code = { kind: "code", title: "src/search.ts:40-52", detail: "acme/portal at 3f2a91c", url: `${BLOB}/${SHA}/src/search.ts#L40-L52` };
    expect(await find()).toEqual({ links: [code, { kind: "pull", title: "Escape the search", detail: "acme/portal#1", url: PULL, state: "open" }] });
    s.server.merge(pull, Date.parse("2026-02-03T10:00:00Z"));
    expect(await find()).toMatchObject({ links: [code, { state: "merged", detail: "acme/portal#1, merged 2026-02-03" }] });
    expect(agent.p.seen.requests.every((r) => r.method === "GET")).toBe(true);
    pull.mergedAt = null;
    s.server.instead = () => ({ status: 500 });
    expect(await find()).toMatchObject({ links: [code, { state: "open" }], problem: "GitHub answered with status 500." });
  });

  it("ask to link something, and it is linked by whoever says yes", async () => {
    const { p, server, portal, show } = await start();
    server.pull(portal, { title: "Escape the search", draft: true });
    expect(await p.tool("link", { finding: "f1", address: PULL })).toMatchObject({ state: "waiting", finding: "f1", input: { address: PULL } });
    expect(await p.review("link", { finding: "f1", address: PULL })).toEqual({ notes: [{ tone: "info", text: "This is Escape the search (acme/portal#1, draft). Everyone who can open the finding sees the link, system owners too once it is released." }] });
    expect(p.seen.storage.size).toBe(0);

    expect(await p.approve("link", { finding: "f1", address: PULL })).toEqual({ message: "Linked Escape the search", href: PULL });
    expect([...p.seen.storage.values()]).toMatchObject([{ finding: "f1", value: { kind: "pull", number: 1, by: { id: "u1", name: "Ada" } } }]);
    expect((await show()).links).toMatchObject([{ url: PULL, state: "draft" }]);
    expect(p.seen.requests.every((r) => r.method === "GET")).toBe(true);
    await expect(p.tool("link", { finding: "f1", address: `${PULL}/files` })).rejects.toThrow("That is linked already.");
  });

  it("have the person told that a merge asks for a retest", async () => {
    const { p, server, portal } = await start({ settings: { retest: true } });
    const pull = server.pull(portal);
    const notes = async (address: string) => (await p.review("link", { finding: "f1", address }))!.notes;
    expect(await notes(PULL)).toMatchObject([{ tone: "info" }, { tone: "warning", text: "When it is merged and nothing else is open, Flawtrail asks the testers for a retest by itself." }]);
    expect(await notes(`${BLOB}/main/src/search.ts#L7`)).toHaveLength(1);
    server.merge(pull);
    expect(await notes(PULL)).toHaveLength(1);
  });

  it.each([
    ["https://github.com/acme/other/pull/1", "acme/other isn't one of the repositories in the settings for this system."],
    ["https://github.com/acme/portal/pull/99", "GitHub can't find acme/portal#99, or the token may not see it."],
    ["https://github.com/acme/portal", "Paste the address of a file, a pull request or a commit."],
  ])("hear at once what can't be linked: %s", async (address, message) => {
    const { p } = await start({ person: SCOUT });
    await expect(p.tool("link", { finding: "f1", address })).rejects.toThrow(message);
    expect(p.seen.asked).toEqual([]);
  });

  it("ask whoever may write the finding, also while it is a draft", async () => {
    const { p } = await start({ findings: [{ ...finding, released: false }] });
    expect(p.manifest.tools.map((t) => [t.id, t.level, t.who])).toEqual([["find_links", "read", "edit"], ["link", "ask", "edit"]]);
    expect(await p.approve("link", { finding: "f1", address: `${BLOB}/main/src/search.ts#L7` })).toMatchObject({ message: "Linked src/search.ts:7" });
    const nobody = await start({ findings: [{ ...finding, canEdit: false }] });
    await expect(nobody.p.approve("link", { finding: "f1", address: `${BLOB}/main/src/search.ts#L7` })).rejects.toThrow("Only the testers and the people who follow the fix can link something.");
  });
});
