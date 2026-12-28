import { definePlugin, type Flawtrail } from "@flawtrail/plugin-kit";
import { needsManager, personOf } from "./access.ts";
import { addressOf } from "./desk.ts";
import { fetchAll } from "./fetch.ts";
import { loadFetched, loadReport } from "./kept.ts";
import { besides, dropBeside, loadDraft, type PageState, pageState, previewDraft, promises, publishDraft, readBeside, readYaml, saveBeside, saveDraft, takePublished } from "./page.ts";
import { KEYS } from "./protocol.ts";
import { count, discard, dontSend, handled, note, overview, read, remove, reply, type Reply, tryAgain } from "./reports.ts";
import { dropReply, savedReplies, saveReply } from "./replies.ts";
import { listReports, readReport, reviewReply, sendReply } from "./tools.ts";
import { today } from "./dates.ts";
import { nextBy, standing, turnOf } from "./turn.ts";

/** The screen, at one report. */
export const pageOf = (box: string) => `/plugins/letterbox/reports?at=${box}`;

export interface Setup extends PageState {
  address: string;
  /** What the page's server needs to know. */
  owner: string;
  made: string;
  /** The page answered. */
  found: boolean;
  error: string;
  version: string;
}
async function setup(f: Flawtrail): Promise<Setup> {
  needsManager(f);
  const [{ signing, made }, fetched, state] = await Promise.all([f.keys.public(KEYS), loadFetched(f), pageState(f)]);
  return { address: addressOf(f), owner: signing, made, found: !!fetched.at && !fetched.error, error: fetched.error, version: fetched.version, ...state };
}
const text = (v: unknown): string => (typeof v === "string" ? v : "");
const fields = (v: unknown) => (v && typeof v === "object" ? v : {}) as Record<string, unknown>;

export default definePlugin({
  schedules: { fetch: (_, f) => fetchAll(f) },

  calls: {
    overview: (_, f) => overview(f),
    count: (_, f) => count(f),
    fetchNow: async (_, f) => {
      personOf(f);
      return f.schedules.start("fetch");
    },
    read: ({ input }, f) => read(f, input),
    reply: ({ input }, f) => reply(f, fields(input) as Partial<Reply>),
    note: ({ input }, f) => note(f, input),
    handled: ({ input }, f) => handled(f, input),
    dontSend: ({ input }, f) => dontSend(f, input),
    savedReplies: async (_, f) => (personOf(f), savedReplies(f)),
    saveReply: ({ input }, f) => saveReply(f, fields(input)),
    dropReply: ({ input }, f) => dropReply(f, fields(input)),
    remove: ({ input }, f) => remove(f, input),
    tryAgain: ({ input }, f) => tryAgain(f, input),
    discard: ({ input }, f) => discard(f, input),

    // The page. It speaks for the company, so only people who manage plugins change it.
    setup: (_, f) => setup(f),
    saveDraft: async ({ input }, f) => {
      needsManager(f);
      await saveDraft(f, input);
      return pageState(f);
    },
    addFile: ({ input }, f) => {
      needsManager(f);
      const { name, data } = fields(input);
      return saveBeside(f, text(name), text(data));
    },
    removeFile: ({ input }, f) => {
      needsManager(f);
      return dropBeside(f, text(fields(input).name));
    },
    readFile: async ({ input }, f) => {
      needsManager(f);
      const file = (await besides(f)).find((x) => x.name === fields(input).name);
      if (!file) throw new Error("That file isn't there any more.");
      return { type: file.type, data: await readBeside(f, file) };
    },
    preview: ({ input }, f) => {
      needsManager(f);
      const { page, language } = fields(input);
      return previewDraft(f, { page: page === "policy" || page === "report" ? page : "front", language: text(language) || "en" });
    },
    publish: async (_, f) => {
      needsManager(f);
      const at = await publishDraft(f);
      await f.schedules.start("fetch");
      return { at };
    },
    readYaml: ({ input }, f) => {
      needsManager(f);
      return readYaml(f, text(fields(input).yaml));
    },
    takePublished: async (_, f) => {
      needsManager(f);
      return { found: await takePublished(f), page: await loadDraft(f) };
    },
  },

  panels: {
    async report({ findingId }, f) {
      const items = [...(await f.inbox.list({ finding: findingId! })).items];
      const finding = await f.findings.get(findingId!);
      const p = await promises(f);
      const blocks = [];
      for (const item of items) {
        const kept = await loadReport(f, item.group);
        if (!kept) continue;
        const x = { kept, item, finding };
        const turn = turnOf(x, p, today());
        const by = nextBy(x, p);
        blocks.push(
          {
            type: "facts" as const,
            items: [
              { label: "Report", value: kept.number, href: pageOf(kept.box) },
              { label: "From", value: kept.who || "Somebody without a name" },
              { label: "Status", value: standing(x).word },
              ...(by ? [{ label: by.why === "first" ? "First response by" : "Next reply by", value: by.day, tone: by.day < today() ? ("danger" as const) : ("neutral" as const) }] : []),
            ],
          },
          ...(turn ? [{ type: "note" as const, tone: "warning" as const, text: turn.text }] : []),
        );
      }
      return blocks.length ? { blocks, actions: ["open"] } : null;
    },
  },
  actions: {
    async open({ findingId }, f) {
      const [item] = (await f.inbox.list({ finding: findingId! })).items;
      return item ? { href: pageOf(item.group) } : { message: "This finding didn't come from the page." };
    },
  },
  widgets: {
    async turn(_, f) {
      const { turns, rows } = await overview(f);
      if (!rows.length) return null;
      if (!turns.length) return { blocks: [{ type: "text", text: "Nobody waits for a reply." }], href: "/plugins/letterbox/reports" };
      return { blocks: [{ type: "list", items: turns.slice(0, 6).map((t) => ({ text: t.title, detail: t.text, href: pageOf(t.box) })) }], href: "/plugins/letterbox/reports" };
    },
  },

  tools: { list_reports: (input, f) => listReports(f, input), read_report: (input, f) => readReport(f, input), reply: (input, f) => sendReply(f, input) },
  reviews: { reply: (input, f) => reviewReply(f, input) },
});
