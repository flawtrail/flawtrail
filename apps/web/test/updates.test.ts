import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { githubRepository, newerThan, readReleases } from "../server/utils/updates";

const { requestOutbound, queueSecurityUpdate } = vi.hoisted(() => ({ requestOutbound: vi.fn(), queueSecurityUpdate: vi.fn() }));
vi.mock("@flawtrail/db", () => ({ db: "db", requestOutbound, queueSecurityUpdate, OutboundError: class extends Error {} }));

const release = (o: Record<string, unknown> = {}) => JSON.stringify({ tag_name: "v1.2.0", draft: false, prerelease: false, published_at: "2026-12-20T10:00:00Z", html_url: "https://evil.example/", body: "", ...o });

describe("where to ask", () => {
  it.each([
    ["https://github.com/owner/name", "owner/name"],
    ["https://github.com/owner/name.git", "owner/name"],
    ["https://github.com/owner/name/tree/our-changes", "owner/name"],
    ["https://github.com/owner/name/", "owner/name"],
    ["https://gitlab.example/owner/name", null],
    ["https://github.com.evil.example/owner/name", null],
    ["https://github.com/owner", null],
    ["http://github.com/owner/name", null],
    ["", null],
  ])("%s", (source, repository) => expect(githubRepository(source)).toBe(repository));
});

const readRelease = (text: string, repository: string) => readReleases(text, repository)[0];

describe("what counts as a new version", () => {
  it("reads a release, and makes its address itself", () => {
    expect(readRelease(release(), "o/n")).toEqual({ version: "1.2.0", url: "https://github.com/o/n/releases/tag/v1.2.0", published: "2026-12-20T10:00:00.000Z", security: false, trial: "" });
  });
  it("says when it is about security", () => {
    expect(readRelease(release({ body: "## 1.2.0\r\n\r\n### Security\r\n\r\n- Fixed" }), "o/n")!.security).toBe(true);
    expect(readRelease(release({ body: "Nothing about security here" }), "o/n")!.security).toBe(false);
  });
  it.each([
    ["v1.2.0-beta.1", true, "beta"],
    ["v1.2.0-rc.2", true, "beta"],
    ["v1.2.0-alpha.12", true, "alpha"],
    // Whoever publishes it can forget to mark it, or mark one that has no such name.
    ["v1.2.0-alpha.1", false, "alpha"],
    ["v1.2.0", true, "beta"],
  ])("knows that %s is a trial", (tag_name, prerelease, trial) => expect(readRelease(release({ tag_name, prerelease }), "o/n")).toMatchObject({ version: tag_name.slice(1), trial }));
  it.each([
    ["a draft", release({ draft: true })],
    ["a trial with a name of its own", release({ tag_name: "v1.2.0-nightly" })],
    ["a tag that is something else", release({ tag_name: "../../evil" })],
    ["no release", "null"],
    ["not JSON", "<html>"],
  ])("leaves out %s", (_, text) => expect(readReleases(text, "o/n")).toEqual([]));
  it("copes with an odd date", () => expect(readRelease(release({ published_at: "soon" }), "o/n")!.published).toBeNull());
});

describe("which ones somebody hears about", () => {
  const list = (...tags: string[]) => readReleases(`[${tags.map((t) => release({ tag_name: t.replace("!", ""), prerelease: t.includes("-"), body: t.endsWith("!") ? "### Security" : "" })).join()}]`, "o/n");
  const all = list("v1.3.0-alpha.2", "v1.3.0-alpha.1!", "v1.2.0", "v1.2.0-rc.1", "v1.2.0-beta.10", "v1.2.0-beta.9", "v1.1.0");
  it.each([
    ["1.1.0", "stable", "1.2.0"],
    ["1.1.0", "beta", "1.2.0"],
    ["1.1.0", "alpha", "1.3.0-alpha.2"],
    ["1.2.0", "stable", undefined],
    ["1.2.0", "beta", undefined],
    ["1.3.0-alpha.2", "alpha", undefined],
    // A trial of what is finished now.
    ["1.2.0-beta.9", "stable", "1.2.0"],
    // The next trial of the one they run, also when they want finished ones.
    ["1.3.0-alpha.1", "stable", "1.3.0-alpha.2"],
  ] as const)("on %s with %s: %s", (version, channel, hears) => expect(newerThan(version, all, channel)?.version).toBe(hears));
  it("counts betas as numbers, and leaves alphas out of them", () => {
    const early = list("v1.2.0-alpha.11", "v1.2.0-beta.9", "v1.2.0-beta.10", "v2.0.0-alpha.1");
    expect(newerThan("1.1.0", early, "beta")?.version).toBe("1.2.0-beta.10");
    expect(newerThan("1.1.0", early, "stable")).toBeNull();
  });
  it("says so when any version in between is about security", () => {
    expect(newerThan("1.1.0", all, "alpha")!.security).toBe(true);
    expect(newerThan("1.3.0-alpha.1", all, "alpha")!.security).toBe(false);
  });
});

describe("asking", () => {
  let settings: { updateCheck: boolean; updateChannel: string };
  let version: string;
  let sourceUrl: string;
  const fresh = async () => (vi.resetModules(), (await import("../server/utils/updates")).updateStatus);
  const says = (status: number, body = "") => requestOutbound.mockResolvedValue({ status, headers: {}, body: Buffer.from(body) });

  beforeEach(() => {
    vi.useFakeTimers();
    settings = { updateCheck: true, updateChannel: "stable" };
    version = "1.1.0";
    sourceUrl = "https://github.com/o/n";
    vi.stubGlobal("orgSettings", async () => settings);
    vi.stubGlobal("useRuntimeConfig", () => ({ public: { version, sourceUrl } }));
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    requestOutbound.mockReset();
    queueSecurityUpdate.mockReset();
  });

  it("asks once for everybody, twice a day, and doesn't say which version runs here", async () => {
    says(200, release());
    const status = await fresh();
    const [a, b] = await Promise.all([status(), status()]);
    expect(a).toMatchObject({ version: "1.1.0", possible: true, enabled: true, error: "", newer: { version: "1.2.0" } });
    expect(b.newer).toEqual(a.newer);
    vi.advanceTimersByTime(11 * 3_600_000);
    await status();
    expect(requestOutbound).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(requestOutbound.mock.calls)).not.toContain("1.1.0");
    vi.advanceTimersByTime(2 * 3_600_000);
    await status();
    expect(requestOutbound).toHaveBeenCalledTimes(2);
  });
  it.each(["v1.1.0", "v1.0.9"])("says nothing when the newest is %s", async (tag_name) => {
    says(200, release({ tag_name }));
    expect((await (await fresh())()).newer).toBeNull();
  });
  it("stays quiet before the first release, and tries again an hour after a failure", async () => {
    says(404);
    expect(await (await fresh())()).toMatchObject({ error: "", newer: null });
    says(503);
    const status = await fresh();
    expect(await status()).toMatchObject({ error: "GitHub answered with status 503.", newer: null });
    says(200, release());
    expect((await status()).newer).toBeNull();
    vi.advanceTimersByTime(3_600_001);
    expect((await status()).newer).not.toBeNull();
  });
  it("asks once for all of them, whichever ones somebody wants to hear about", async () => {
    says(200, `[${release({ tag_name: "v1.3.0-beta.1", prerelease: true })},${release()}]`);
    const status = await fresh();
    expect(await status()).toMatchObject({ channel: "stable", newer: { version: "1.2.0" } });
    settings.updateChannel = "beta";
    expect(await status()).toMatchObject({ channel: "beta", newer: { version: "1.3.0-beta.1", trial: "beta" } });
    settings.updateChannel = "nonsense";
    version = "1.3.0-beta.0";
    expect(await status()).toMatchObject({ channel: "stable", newer: { version: "1.3.0-beta.1" } });
    expect(requestOutbound.mock.calls.map(([url]) => url)).toEqual(["https://api.github.com/repos/o/n/releases?per_page=50"]);
  });
  it("tells Home of a security update, also when versions without one followed, and never waits for GitHub", async () => {
    vi.resetModules();
    const { securityUpdate, updateStatus } = await import("../server/utils/updates");
    const fixed = release({ tag_name: "v1.1.1", body: "### Security\n\n- Fixed" });
    says(200, `[${release()},${fixed}]`);
    expect(await securityUpdate()).toBeNull();
    expect(requestOutbound).not.toHaveBeenCalled();
    await updateStatus();
    const update = { version: "1.2.0", url: "https://github.com/o/n/releases/tag/v1.2.0" };
    expect(await securityUpdate()).toEqual(update);
    // GitHub can't be reached now: what was known still counts.
    vi.advanceTimersByTime(13 * 3_600_000);
    says(503);
    expect((await updateStatus()).error).toContain("503");
    expect(await securityUpdate()).toEqual(update);
    settings.updateCheck = false;
    expect(await securityUpdate()).toBeNull();
    settings.updateCheck = true;
    version = "1.1.1";
    expect(await securityUpdate()).toBeNull();
  });
  it("tells administrators by email which version fixes something, and which one to update to", async () => {
    vi.resetModules();
    const { lookForUpdate } = await import("../server/utils/updates");
    says(200, `[${release()},${release({ tag_name: "v1.1.1", body: "### Security\n\n- Fixed" })}]`);
    await lookForUpdate();
    expect(queueSecurityUpdate.mock.calls).toEqual([["db", { from: "1.1.0", to: "1.2.0", fixedIn: "1.1.1" }]]);
    version = "1.1.1";
    await lookForUpdate();
    settings.updateCheck = false;
    version = "1.1.0";
    await lookForUpdate();
    expect(queueSecurityUpdate).toHaveBeenCalledTimes(1);
  });
  it("asks nobody when it is turned off, or the source isn't on GitHub", async () => {
    settings.updateCheck = false;
    expect(await (await fresh())()).toMatchObject({ enabled: false, possible: true, checkedAt: null, newer: null });
    settings.updateCheck = true;
    sourceUrl = "";
    expect(await (await fresh())()).toMatchObject({ enabled: true, possible: false, newer: null });
    expect(requestOutbound).not.toHaveBeenCalled();
  });
});
