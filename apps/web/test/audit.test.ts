import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import type { H3Event } from "h3";
import { describe, expect, it, vi } from "vitest";
import { activityMetadata } from "../server/utils/activity";
import { askedForByPerson } from "../server/utils/download";

// Every request that changes something leaves a line in the audit history
// (Activity). A new route that forgets to call recordActivity fails here.
const SERVER = join(import.meta.dirname, "../server");

/** Routes that change nothing, with the reason. */
const CHANGE_NOTHING: Record<string, string> = {
  "api/collab.post.ts": "hands out a ticket for the collaboration socket; edits made over it are recorded in utils/collab.ts",
  "api/demo/enter.post.ts": "everybody walks into a demo; the audit log there shows what they do",
  "api/home/layout.put.ts": "how somebody arranges their own home page; nobody else sees it",
  "api/home/note.put.ts": "a note to oneself; nobody else can read it, so the audit log doesn't tell of it",
  "api/spelling.post.ts": "checks a passage with the spelling server and stores nothing",
  "api/settings/ai-test.post.ts": "tries the AI provider connection and stores nothing",
  "api/settings/email-test.post.ts": "sends one email to whoever asks and stores nothing",
  "api/auth/passkey/options.post.ts": "hands out a challenge; the sign-in is recorded in verify.post.ts",
  "api/auth/session.post.ts": "keeps somebody signed in who is still there, as everything else they do does",
  "api/auth/second-step/start.post.ts": "hands out a secret that counts for nothing yet; turning it on is recorded in turn-on.post.ts",
  "api/account/second-step/start.post.ts": "hands out a secret that counts for nothing yet; turning it on is recorded in turn-on.post.ts",
  "api/engagements/[id]/lock/index.post.ts": "makes a passphrase that locks nothing yet; locking with it is recorded in confirm.post.ts",
  "api/shared/look.post.ts": "says whether a link works; getting the report with it is recorded in open.post.ts",
  "api/oauth/register.post.ts": "hands out a signed client_id and stores nothing",
  "api/oauth/token.post.ts": "hands out tokens; allowing is recorded in authorize.post.ts and a token used twice in utils/connections.ts",
  "api/oauth/revoke.post.ts": "ending a connection is recorded in utils/connections.ts",
  "api/v1/themes/check.post.ts": "says what is wrong with a theme and stores nothing",
  "api/v1/uploads/index.post.ts": "says how to send a file; the file is recorded in uploads/[...name].put.ts",
  "api/agents/connections/[id].delete.ts": "ending a connection is recorded in utils/connections.ts",
  "api/account/connections/[id].delete.ts": "ending a connection is recorded in utils/connections.ts",
  "api/plugins/refresh.post.ts": "looks for new versions of plugins; installs nothing",
  "api/themes/market/refresh.post.ts": "looks for new versions of themes; installs nothing",
  "api/plugins/[id]/tools/[tool]/review.post.ts": "shows what a tool would send and stores nothing",
  "api/findings/[id]/assets/index.post.ts": "linking an asset is recorded in utils/inventory/findings.ts",
  "api/findings/[id]/assets/several.post.ts": "each asset that is linked is recorded in utils/inventory/findings.ts",
  "api/inventory/import/files/index.post.ts": "keeps a file for whoever chose it until they import it; that is recorded in import/index.post.ts",
  "api/inventory/import/files/[id].delete.ts": "throws away a file that was chosen and not imported",
  "api/inventory/sources/[id]/try.post.ts": "says what a source's record would do and stores nothing",
  "api/plugins/inspect.post.ts": "shows what a plugin asks for and stores nothing",
  "api/inventory/bulk/[id]/index.delete.ts": "stops a change of one's own, which state.post.ts or tags.post.ts recorded",
  "api/inventory/bulk/[id]/next.post.ts": "the worker goes on with a change that state.post.ts or tags.post.ts recorded",
  "api/plugins/jobs/[id].post.ts": "what the plugin changes is recorded in utils/plugins/calls.ts",
  "api/test-requests/[id]/index.delete.ts": "throws away a draft that nobody else has seen; one that was sent is withdrawn, and recorded, in withdraw.post.ts",
  "api/account/passkeys/options.post.ts": "hands out a challenge; the new passkey is recorded in index.post.ts",
};

function walk(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]));
}

const files = [...walk(join(SERVER, "api")), ...walk(join(SERVER, "routes"))].map((f) => relative(SERVER, f).split(sep).join("/")).sort();
const routes = files.filter((f) => /\.(post|put|patch|delete)\.ts$/.test(f));
/** Programs bring a key to these, which a browser doesn't send along by itself. */
const downloads = files.filter((f) => /\.get\.ts$/.test(f) && !f.startsWith("api/v1/") && /\brecordActivity\(/.test(readFileSync(join(SERVER, f), "utf8")));

describe("audit history", () => {
  it("leaves private request context out of activity feed details", () => {
    const event = { name: "Brief", requestContext: { device: "Chrome", method: "PUT" } };
    expect(activityMetadata(event)).toEqual({ name: "Brief" });
    expect(activityMetadata(null)).toEqual({});
    expect(event.requestContext.method).toBe("PUT");
  });

  it("finds the routes", () => {
    expect(routes.length).toBeGreaterThan(40);
  });

  // streamDesign (utils/ai/designer.ts) and askAssistant (utils/inventory/assistant.ts) record the use of the assistant themselves.
  it.each(routes.filter((r) => !(r in CHANGE_NOTHING)))("%s records activity", (route) => {
    expect(readFileSync(join(SERVER, route), "utf8")).toMatch(/\b(recordActivity|documentActivity|streamDesign|askAssistant)\(/);
  });

  it.each(Object.keys(CHANGE_NOTHING))("the exception %s still exists", (route) => {
    expect(routes).toContain(route);
  });

  it("notes what a key fetches, wherever evidence and reports are handed out", () => {
    const calls = (file: string, what: RegExp) => readFileSync(join(SERVER, file), "utf8").match(what)?.length ?? 0;
    const hand = files.filter((f) => calls(f, /\b(readEvidence|agentReadReport)\(/g));
    expect(hand).toEqual(["api/mcp.post.ts", "api/v1/engagements/[id]/report.get.ts", "api/v1/evidence/[id].get.ts"]);
    for (const f of hand) expect(calls(f, /\brecordFetch\(event, me, audit\)/g), f).toBe(calls(f, /\b(readEvidence|agentReadReport)\(/g));
  });

  it.each(downloads)("%s is noted only when a person asks for it", (route) => {
    expect(readFileSync(join(SERVER, route), "utf8")).toMatch(/defineEventHandler\(async \(event\) => \{\s+askedForByPerson\(event\);/);
  });

  it("knows a picture in a text from a person who downloads", () => {
    vi.stubGlobal("createError", (o: { statusMessage: string }) => new Error(o.statusMessage));
    vi.stubGlobal("getHeader", (e: { dest?: string }, name: string) => (name === "sec-fetch-dest" ? e.dest : undefined));
    expect(downloads.length).toBeGreaterThan(4);
    const ask = (dest?: string) => () => askedForByPerson({ dest } as unknown as H3Event);
    for (const dest of ["image", "style", "font", "iframe", "script"]) expect(ask(dest), dest).toThrow("It can't be shown in a page.");
    for (const dest of [undefined, "document", "empty"]) expect(ask(dest), dest).not.toThrow();
  });
});
