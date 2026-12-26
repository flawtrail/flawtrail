import { definePlugin, type FindingDetail, type FindingSummary, type Flawtrail } from "@flawtrail/plugin-kit";
import { ASK } from "../../shared/src/api.ts";
import { GitHubError } from "../../shared/src/github.ts";
import { line } from "../../shared/src/text.ts";
import { isOpen, linksOf, nameOf, settled, short, type Found, type Link, type Links, type PullLink, type PullState } from "./links.ts";

/** Pull requests asked about in one run. With more, they take turns. */
const MOST_PULLS = 150;

/** One link, as the screen shows it. */
export interface Shown {
  key: string;
  kind: Link["kind"];
  title: string;
  detail: string;
  url: string;
  state?: PullState;
  /** The code can be shown to this person. */
  code: boolean;
  removable: boolean;
}
export interface Screen {
  links: Shown[];
  mayLink: boolean;
  /** Choosing a file shows what is in a repository, so it is for people who may see code. */
  mayBrowse: boolean;
  /** Said under the code: who else sees it. */
  ownersSee: boolean;
  problem: string;
}

export default definePlugin({
  calls: {
    links: async ({ findingId }, flawtrail) => screen(await flawtrail.findings.get(findingId!), linksOf(flawtrail), flawtrail),

    async code({ input, findingId }, flawtrail) {
      const finding = await flawtrail.findings.get(findingId!);
      const github = linksOf(flawtrail);
      const link = await github.get(finding, word(input, "key", 40));
      if (link?.kind !== "code") throw new Error("That link isn't there any more.");
      if (!maySeeCode(finding, flawtrail)) throw new Error("Only people who can open the engagement in full see code.");
      return github.excerpt(finding, link);
    },

    async add({ input, findingId }, flawtrail) {
      const address = word(input, "address", 2000);
      const { finding, github } = await add(findingId!, address ? { address } : { repository: word(input, "repository", 200), branch: word(input, "branch", 250), path: word(input, "path", 1000), lines: word(input, "lines", 20) }, flawtrail);
      return screen(finding, github, flawtrail);
    },

    async remove({ input, findingId }, flawtrail) {
      const finding = await flawtrail.findings.get(findingId!);
      const github = linksOf(flawtrail);
      const key = word(input, "key", 40);
      const link = await github.get(finding, key);
      if (link && !mayRemove(finding, link, flawtrail)) throw new Error("Only the testers and whoever linked this can remove it.");
      if (link) await github.remove(finding, key);
      return screen(finding, github, flawtrail);
    },

    async browse({ input, findingId }, flawtrail) {
      const finding = await flawtrail.findings.get(findingId!);
      if (!mayLink(finding) || !maySeeCode(finding, flawtrail)) throw new Error("Paste the address of the file instead.");
      return linksOf(flawtrail).browse(finding, { repository: word(input, "repository", 200), branch: word(input, "branch", 250), folder: word(input, "folder", 1000) });
    },
  },

  tools: {
    async find_links({ finding }, flawtrail) {
      const { links, problem } = await screen(await flawtrail.findings.get(finding), linksOf(flawtrail), flawtrail);
      return { links: links.map(({ kind, title, detail, url, state }) => ({ kind, title, detail, url, state })), ...(problem && { problem }) };
    },

    async link({ finding, address }, flawtrail) {
      const { found } = await add(finding, { address }, flawtrail);
      return { message: `Linked ${line(wordsOf(found).title, 200)}`, href: found.url };
    },
  },

  reviews: {
    async link({ finding: id, address }, flawtrail) {
      const finding = await flawtrail.findings.get(id);
      const found = await linksOf(flawtrail).look(finding, { address });
      const { title, detail } = wordsOf(found);
      const state = found.kind === "pull" && !found.merged ? `, ${found.state}` : "";
      const asks = found.kind === "pull" && !settled(found) && flawtrail.settings.retest;
      return {
        notes: [
          { tone: "info", text: `This is ${line(title, 200)} (${detail}${state}). Everyone who can open the finding sees the link, system owners too once it is released.` },
          ...(asks ? [{ tone: "warning" as const, text: "When it is merged and nothing else is open, Flawtrail asks the testers for a retest by itself." }] : []),
        ],
      };
    },
  },

  panels: {
    /** Only there while there is something to do: a fix was merged, and nobody asked for a retest since. */
    async merged({ findingId }, flawtrail) {
      const finding = await flawtrail.findings.get(findingId!);
      if (!finding.canRemediate || !isOpen(finding)) return null;
      // When GitHub doesn't answer, the screen below says so.
      const { news, waiting } = await fixes(finding, linksOf(flawtrail), flawtrail).catch((e) => {
        if (e instanceof GitHubError) return { news: [], waiting: [] };
        throw e;
      });
      if (!news.length) return null;
      const text = `${names(news)} ${news.length === 1 ? "is" : "are"} merged.${waiting.length ? ` ${names(waiting)} ${waiting.length === 1 ? "is" : "are"} still open.` : ""} Ask for a retest when the fix is in place.`;
      return { blocks: [{ type: "note", tone: waiting.length ? "info" : "success", text }], actions: ["askRetest"] };
    },
  },

  actions: {
    async askRetest({ findingId }, flawtrail) {
      const finding = await flawtrail.findings.get(findingId!);
      const { news } = await fixes(finding, linksOf(flawtrail), flawtrail);
      if (!news.length) throw new Error("No linked pull request was merged since the last retest.");
      await ask(finding, news, flawtrail);
      return { message: "The testers were asked for a retest." };
    },

    /** Everything that would go wrong later, for each repository in the settings. */
    async test(_input, flawtrail) {
      const github = linksOf(flawtrail);
      const named = [...new Set(github.rules.map((r) => r.repository))];
      const wrong: string[] = [];
      for (const name of named.slice(0, 40)) {
        try {
          if (name.endsWith("/*")) {
            await github.request("/user/repos?per_page=1");
            continue;
          }
          const r = await github.repository(name);
          if (r.name.toLowerCase() !== name.toLowerCase()) wrong.push(`${name} is called ${r.name} now. Add that name to the settings, and keep the old one for what is linked already.`);
          // Asks for something that needs each of the two rights.
          for (const [path, right] of [["branches", "Contents"], ["pulls", "Pull requests"]]) {
            try {
              await github.request(`/repos/${r.name}/${path}?per_page=1`);
            } catch (e) {
              if (!(e instanceof GitHubError) || (e.status !== 403 && e.status !== 404)) throw e;
              wrong.push(`${name}: the token needs “${right}: Read-only”.`);
            }
          }
        } catch (e) {
          if (!(e instanceof GitHubError)) throw e;
          wrong.push(`${name}: ${e.message}`);
          // The token as a whole, or too many requests: the others say the same.
          if (e.status === 401 || e.status === 429) break;
        }
      }
      for (const w of wrong) flawtrail.log.warn(w);
      if (wrong.length) throw new Error(`${wrong[0]}${wrong.length > 1 ? ` And ${wrong.length - 1} more, under Latest runs on the plugin's page.` : ""}`);
      return { message: `The token can read ${named.slice(0, 3).join(", ")}${named.length > 3 ? ` and ${named.length - 3} more` : ""}.` };
    },
  },

  events: {
    /** What was merged before this didn't fix it. */
    async retest_failed({ findingId, time }, flawtrail) {
      const at = { finding: findingId! };
      if ((await flawtrail.storage.list("link:", at)).length) await flawtrail.storage.set(TESTED, time, at);
    },
  },

  schedules: {
    async follow(_input, flawtrail) {
      if (!flawtrail.settings.retest) return;
      const open = new Map<string, FindingSummary>();
      let after: string | undefined;
      do {
        const page = await flawtrail.findings.list({ status: ["open", "in_progress"], limit: 200, after });
        for (const f of page.items) if (f.released) open.set(f.id, f);
        after = page.next ?? undefined;
      } while (after);
      const waiting = (await pulls(flawtrail)).filter((p) => open.has(p.finding) && !settled(p.link));
      const pulled = Map.groupBy(waiting, (p) => p.link.url);
      const turn = pulled.size > MOST_PULLS ? ((await flawtrail.storage.get<number>("turn")) ?? 0) % pulled.size : 0;
      const some = [...pulled.values()];
      await look([...some.slice(turn), ...some.slice(0, turn)].slice(0, MOST_PULLS), (id) => Promise.resolve(open.get(id)!), flawtrail);
      if (pulled.size > MOST_PULLS) await flawtrail.storage.set("turn", turn + MOST_PULLS);
    },
  },

  hooks: {
    /** GitHub says which pull request changed. What became of it is read from GitHub itself. */
    async changed({ headers, body }, flawtrail) {
      if (!(await flawtrail.secrets.has("hookSecret"))) return { status: 403, body: "Fill in the webhook secret in Flawtrail first." };
      if (!(await flawtrail.secrets.verify("hookSecret", body, headers["x-hub-signature-256"] ?? ""))) return { status: 401, body: "The signature is wrong. Is the secret the same as in Flawtrail?" };
      if (headers["x-github-event"] === "ping") return { body: "Flawtrail is listening." };
      if (headers["x-github-event"] !== "pull_request") return { body: "Flawtrail only needs the event “Pull requests”." };
      let given: { action?: unknown; pull_request?: { id?: unknown } } | null;
      try {
        given = JSON.parse(body);
      } catch {
        return { status: 400, body: "Choose application/json as the content type of the webhook." };
      }
      if (!flawtrail.settings.retest) return { body: "Flawtrail doesn't ask for retests by itself, so there is nothing to do." };
      const about = given?.action === "closed" ? (await pulls(flawtrail)).filter((p) => p.link.id === given.pull_request?.id) : [];
      if (!about.length) return { body: "Nothing to do." };
      await look([about], (id) => flawtrail.findings.get(id), flawtrail);
      return { body: "Thank you." };
    },
  },
});

/** Up to when a merge says nothing new: a retest was asked for after it, or failed. */
const TESTED = "tested";
const names = (pulls: PullLink[]) => pulls.map(nameOf).join(", ").slice(0, 400);

// ── Who may do what ──

/** `state` is only there for people who can open the engagement in full. */
const maySeeCode = (f: FindingDetail, flawtrail: Flawtrail) => f.state !== null || !!flawtrail.settings.showCode;
const mayLink = (f: FindingDetail) => f.canEdit || f.canRemediate;
const mayRemove = (f: FindingDetail, link: Link, flawtrail: Flawtrail) => f.canEdit || (f.canRemediate && link.by.id === flawtrail.person?.id);

/** Links something, for whoever pastes it, or says yes to an agent that asked for it. */
async function add(findingId: string, given: Parameters<Links["look"]>[1], flawtrail: Flawtrail) {
  const finding = await flawtrail.findings.get(findingId);
  const github = linksOf(flawtrail);
  if (!mayLink(finding)) throw new Error("Only the testers and the people who follow the fix can link something.");
  return { finding, github, found: await github.add(finding, flawtrail.person!, given) };
}

/** One text from what the screen sent. */
function word(input: unknown, key: string, longest: number): string {
  const value = typeof input === "object" && input !== null ? (input as Record<string, unknown>)[key] : undefined;
  if (typeof value !== "string") return "";
  if (value.length > longest) throw new Error("That is too long.");
  return value.trim();
}

// ── What the screen shows ──

/** What a link is called, and where it is. */
function wordsOf(link: Found): { title: string; detail: string } {
  if (link.kind === "pull") return { title: link.title, detail: nameOf(link) + (link.merged ? `, merged ${link.merged.slice(0, 10)}` : "") };
  const lines = link.kind === "code" && link.lines;
  const title = link.kind === "commit" ? link.title : link.path + (lines ? `:${lines.from}${lines.to > lines.from ? `-${lines.to}` : ""}` : "");
  return { title, detail: `${link.repository} at ${short(link.sha)}` };
}

async function screen(finding: FindingDetail, github: Links, flawtrail: Flawtrail): Promise<Screen> {
  let problem = "";
  const links = await Promise.all(
    (await github.all(finding)).map(async ({ key, link }): Promise<Shown> => {
      const known = github.may(finding, link.repository);
      const common = { key, kind: link.kind, url: link.url, code: link.kind === "code" && known && maySeeCode(finding, flawtrail), removable: mayRemove(finding, link, flawtrail) };
      if (link.kind !== "pull") return { ...common, ...wordsOf(link) };
      // Merged is for good. Anything else can have changed.
      const now = link.merged || !known ? link : await github.pull(link.repository, link.number).catch((e: Error) => void (problem = e.message));
      const pull = { ...link, ...now };
      return { ...common, ...wordsOf(pull), state: pull.state };
    }),
  );
  return { links, mayLink: mayLink(finding), mayBrowse: mayLink(finding) && maySeeCode(finding, flawtrail), ownersSee: !!flawtrail.settings.showCode, problem };
}

// ── Pull requests and retests ──

/** The pull requests linked to anything. Only for runs that Flawtrail starts. */
const pulls = async (flawtrail: Flawtrail) =>
  (await flawtrail.storage.list<Link>("link:")).flatMap(({ key, value, finding }) => (finding && value.kind === "pull" ? [{ key, finding, link: value }] : []));

/** What was merged since the last retest, and what is still open. */
async function fixes(finding: FindingSummary, github: Links, flawtrail: Flawtrail, fresh = true): Promise<{ news: PullLink[]; waiting: PullLink[] }> {
  const all: PullLink[] = [];
  for (const { link } of await github.all(finding)) {
    if (link.kind !== "pull" || !github.may(finding, link.repository)) continue;
    const now = fresh && !link.merged ? await github.pull(link.repository, link.number) : null;
    all.push({ ...link, ...now });
  }
  const tested = Date.parse((await flawtrail.storage.get<string>(TESTED, { finding: finding.id })) ?? "") || 0;
  return { news: all.filter((p) => p.merged && Date.parse(p.merged) > tested), waiting: all.filter((p) => !settled(p)) };
}

async function ask(finding: FindingSummary, news: PullLink[], flawtrail: Flawtrail): Promise<void> {
  await flawtrail.findings.requestRetest(finding.id, news.map((p) => `${nameOf(p)} is merged on GitHub: ${line(p.title, 200)}\n${p.url}`).join("\n\n").slice(0, 4000));
  await flawtrail.storage.set(TESTED, new Date().toISOString(), { finding: finding.id });
}

/** Asks GitHub about these pull requests, each with the findings it is linked to, and for a retest where the last one is done. */
async function look(groups: { key: string; finding: string; link: PullLink }[][], findingOf: (id: string) => Promise<FindingSummary>, flawtrail: Flawtrail): Promise<void> {
  const github = linksOf(flawtrail);
  const moved = new Set<string>();
  const wrong = new Set<string>();
  for (const group of groups) {
    const { repository, number } = group[0]!.link;
    try {
      const now = await github.pull(repository, number);
      if (!now) flawtrail.log.warn(`GitHub doesn't have ${repository}#${number} any more, or the token may not see it. ${ASK}`);
      for (const { key, finding, link } of group) {
        // A repository made anew has another one with this number.
        if (!now || now.id !== link.id || (now.state === link.state && !settled(now))) continue;
        await flawtrail.storage.set(key, { ...link, ...now } satisfies PullLink, { finding });
        if (settled(now)) moved.add(finding);
      }
    } catch (e) {
      if (!(e instanceof GitHubError)) throw e;
      wrong.add(e.message);
      if (e.status === 401 || e.status === 429) break;
    }
  }
  for (const id of moved) {
    const finding = await findingOf(id);
    if (!isOpen(finding)) continue;
    const { news, waiting } = await fixes(finding, github, flawtrail, false);
    if (!news.length || waiting.length) continue;
    try {
      await ask(finding, news, flawtrail);
    } catch (e) {
      // Someone was faster.
      flawtrail.log.warn(`${finding.ref}: ${(e as Error).message}`);
    }
  }
  if (wrong.size) throw new Error([...wrong].join("\n"));
}
