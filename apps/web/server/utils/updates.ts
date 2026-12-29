import { updateChannelOf, type UpdateChannel } from "@flawtrail/core";
import { db, OutboundError, queueSecurityUpdate, requestOutbound } from "@flawtrail/db";
import { compareVersions } from "@flawtrail/plugin-kit";

// Whether a newer version is out. Asked at most twice a day
// (plugins/update-check.ts). The question goes to GitHub and says nothing about
// this installation, not even which version runs here.

export interface Release {
  version: string;
  /** What is new, and how to install it. */
  url: string;
  published: string | null;
  /** It fixes a vulnerability: its notes have a heading "Security", or those of a version between it and this one. */
  security: boolean;
  /** Not finished yet: for people who want to help try it. */
  trial: "" | "beta" | "alpha";
}

/** "owner/name" when the source code is on GitHub. Nobody else is asked. */
export const githubRepository = (source: string) => /^https:\/\/github\.com\/([\w-]+\/[\w.-]+?)(?:\.git)?(?:\/.*)?$/.exec(source.trim())?.[1] ?? null;

/** What GitHub says about a release or a list of them. Left out: whatever isn't a version people can install. */
export function readReleases(text: string, repository: string): Release[] {
  let said: unknown;
  try {
    said = JSON.parse(text);
  } catch {
    return [];
  }
  return (Array.isArray(said) ? said : [said]).flatMap((r: Record<string, unknown> | null) => readRelease(r, repository) ?? []);
}

const VERSION = /^v?(\d{1,6}\.\d{1,6}\.\d{1,6}(?:-(alpha|beta|rc)\.\d{1,4})?)$/;

function readRelease(r: Record<string, unknown> | null, repository: string): Release | null {
  const [, version, kind] = VERSION.exec(String(r?.tag_name)) ?? [];
  if (!r || !version || r.draft) return null;
  const published = typeof r.published_at === "string" ? new Date(r.published_at) : null;
  return {
    version,
    // Put together here: an address in the answer could lead anywhere.
    url: `https://github.com/${repository}/releases/tag/${r.tag_name}`,
    published: published && !Number.isNaN(published.getTime()) ? published.toISOString() : null,
    security: /^#+\s*security\b/im.test(typeof r.body === "string" ? r.body : ""),
    // A release candidate is a beta that hopes to be the last one.
    trial: kind === "alpha" ? "alpha" : kind || r.prerelease ? "beta" : "",
  };
}

const core = (version: string) => version.split("-")[0];

/** The newest one worth telling somebody about who runs `version`, or null. `fixedIn` is the newest that fixes a vulnerability, which can be an earlier one. */
export function newerThan(version: string, releases: Release[], channel: UpdateChannel): (Release & { fixedIn: string | null }) | null {
  const wanted = (r: Release) =>
    !r.trial || channel === "alpha" || (channel === "beta" && r.trial === "beta") ||
    // Whoever runs a trial hears of the next one of the same version: it is the one that mends theirs.
    (version.includes("-") && core(r.version) === core(version));
  const newer = releases.filter((r) => compareVersions(r.version, version) > 0 && wanted(r)).sort((a, b) => compareVersions(b.version, a.version));
  const fixedIn = newer.find((r) => r.security)?.version ?? null;
  return newer[0] ? { ...newer[0], security: !!fixedIn, fixedIn } : null;
}

const HOUR = 3_600_000;
interface Answer {
  from: string;
  at: number;
  releases: Release[];
  /** Why there is no answer, or "". */
  error: string;
}
let last: Answer | null = null;
let asking: { from: string; answer: Promise<Answer> } | null = null;

async function ask(from: string, repository: string): Promise<Answer> {
  // What was known stays known while GitHub can't be reached.
  const answer = (releases: Release[], error = "") => ({ from, at: Date.now(), releases: error && last?.from === from ? last.releases : releases, error });
  try {
    const r = await requestOutbound(from, {
      method: "GET", headers: { "user-agent": "Flawtrail", accept: "application/vnd.github+json" }, body: null, timeoutMs: 8000, maxBytes: 4 * 1024 * 1024, allowed: "", setting: "",
    });
    // Not a problem: nothing was released yet.
    if (r.status === 404) return answer([]);
    if (r.status !== 200) return answer([], `GitHub answered with status ${r.status}.`);
    return answer(readReleases(r.body.toString("utf8"), repository));
  } catch (e) {
    if (!(e instanceof OutboundError)) console.error("[updates] could not ask for the newest version", e);
    return answer([], "GitHub couldn't be reached.");
  }
}

const listOf = (repository: string) => `https://api.github.com/repos/${repository}/releases?per_page=50`;

/** The last ones, and not only the newest: a vulnerability may have been fixed in one between it and what runs here. A failure is tried again after an hour, an answer is kept for twelve. */
async function releasesOf(repository: string): Promise<Answer> {
  const from = listOf(repository);
  if (last?.from === from && Date.now() - last.at < (last.error ? 1 : 12) * HOUR) return last;
  if (asking?.from !== from) asking = { from, answer: ask(from, repository).finally(() => (asking = null)) };
  return (last = await asking.answer);
}

async function wanted() {
  const { version, sourceUrl } = useRuntimeConfig().public;
  const { updateCheck: enabled, updateChannel } = await orgSettings();
  return { version, repository: githubRepository(sourceUrl), enabled, channel: updateChannelOf(updateChannel) };
}

export async function updateStatus() {
  const { version, repository, enabled, channel } = await wanted();
  const answer = enabled && repository ? await releasesOf(repository) : null;
  return {
    version,
    /** Whether there is a place to ask. */
    possible: !!repository,
    enabled,
    channel,
    checkedAt: answer ? new Date(answer.at).toISOString() : null,
    error: answer?.error ?? "",
    newer: answer && newerThan(version, answer.releases, channel),
  };
}

/** The version to update to when it fixes a vulnerability in this one, for Home. Only what is known already, so nobody waits for GitHub. */
export async function securityUpdate(): Promise<{ version: string; url: string } | null> {
  const { version, repository, enabled, channel } = await wanted();
  if (!enabled || !repository || last?.from !== listOf(repository)) return null;
  const newer = newerThan(version, last.releases, channel);
  return newer?.security ? { version: newer.version, url: newer.url } : null;
}

/** Looks for a new version, and tells administrators by email when one fixes a vulnerability in this one. */
export async function lookForUpdate(): Promise<void> {
  const { version, newer } = await updateStatus();
  if (newer?.fixedIn) await queueSecurityUpdate(db, { from: version, to: newer.version, fixedIn: newer.fixedIn });
}

export type UpdateStatus = Awaited<ReturnType<typeof updateStatus>>;
