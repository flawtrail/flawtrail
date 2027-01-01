import { definePlugin, type Flawtrail } from "@flawtrail/plugin-kit";
import { markdown, prepare, sections } from "./deck.ts";
import { change, fresh, refresh, slides, type Action, type Brand, type Deck } from "./editor.ts";

type Notes = Record<string, { text: string; finding: string | null }>;
function speaker(api: Flawtrail, engagement: string | null) {
  if (!engagement || !api.person || api.person.agent) throw new Error("Open Debrief inside an engagement.");
  const key = "speaker:" + api.person.id;
  const scope = { engagement };
  return {
    engagement,
    get: async () => await api.storage.get<Notes>(key, scope) ?? {},
    set: (notes: Notes) => api.storage.set(key, notes, scope),
  };
}

async function customer(api: Flawtrail, id: string) {
  const { item, writable } = await api.documents.read<{ brand: Brand }>("branding", id);
  return { brand: item?.content.brand, revision: item?.revision ?? 0, writable };
}
async function current(api: Flawtrail, id: string) {
  const { item, writable } = await api.documents.read<Deck>("presentations", id);
  const defaults = api.person?.agent ? undefined : await customer(api, id);
  const deck = item?.content ?? fresh(await prepare(api, id), defaults?.brand);
  return { deck, revision: item?.revision ?? 0, writable, defaults };
}
type Update = { revision: number; actions?: Action[]; version?: number };
async function save(api: Flawtrail, id: string, input: Update, operation: "save" | "refresh" | "restore") {
  const state = await current(api, id);
  if (!api.person?.agent && !state.writable) throw new Error("This presentation is read-only.");
  if (state.revision !== input.revision) return { conflict: true } as const;
  let deck = state.deck;
  if (operation === "restore") {
    if (!input.version || !Number.isInteger(input.version) || input.version >= state.revision) throw new Error("Select an earlier version.");
    const { item } = await api.documents.read<Deck>("presentations", id, input.version);
    if (!item) throw new Error("Version unavailable.");
    deck = item.content;
  } else if (operation === "refresh") {
    refresh(deck, await prepare(api, id));
  } else {
    if (!Array.isArray(input.actions) || !input.actions.length || input.actions.length > 100) throw new Error("Save up to 100 edits together.");
    for (const action of input.actions) change(deck, action);
  }
  const meta = await api.documents.save("presentations", id, {
    revision: state.revision, title: deck.brief.title || "Debrief", content: deck,
  });
  if (!meta) return { conflict: true } as const;
  return { deck, revision: meta.revision, conflict: false } as const;
}
const href = (id: string) => "/engagements/" + id + "/plugins/debrief/slides";

export default definePlugin({
  calls: {
    async deck({ engagementId }, api) {
      const person = speaker(api, engagementId);
      const state = await current(api, person.engagement);
      const notes = await person.get();
      const brief = state.deck.brief;
      if (notes["Key finding"]?.finding !== brief.lead?.id) delete notes["Key finding"];
      return { ...state, brief, notes };
    },
    async saveNote({ engagementId, input }, api) {
      const person = speaker(api, engagementId);
      const { section, text, finding } = (input ?? {}) as Partial<{ section: string; text: string; finding: string }>;
      if (!section || !(sections.some(s => s === section) || /^custom-[a-z0-9-]{1,55}$/.test(section)) ||
        typeof text !== "string" || text.length > 1800 || (section === "Key finding" && (typeof finding !== "string" || !finding || finding.length > 64)))
        throw new Error("Invalid speaker note.");
      const notes = await person.get();
      if (text.trim()) notes[section] = { text, finding: section === "Key finding" ? finding! : null };
      else delete notes[section];
      await person.set(notes);
      return { saved: true };
    },
    save: ({ engagementId, input }, api) => save(api, speaker(api, engagementId).engagement, input as Update, "save"),
    refresh: ({ engagementId, input }, api) => save(api, speaker(api, engagementId).engagement, input as Update, "refresh"),
    restore: ({ engagementId, input }, api) => save(api, speaker(api, engagementId).engagement, input as Update, "restore"),
    history: ({ engagementId }, api) => api.documents.history("presentations", speaker(api, engagementId).engagement),
    async preview({ engagementId, input }, api) {
      const id = speaker(api, engagementId).engagement;
      const version = (input as Update).version;
      if (!version || !Number.isInteger(version)) throw new Error("Select a version.");
      return (await api.documents.read<Deck>("presentations", id, version)).item?.content;
    },
    async defaults({ engagementId, input }, api) {
      const id = speaker(api, engagementId).engagement;
      const { version, revision } = input as Update;
      const { item } = await api.documents.read<Deck>("presentations", id);
      if (!item || item.revision !== revision || version === undefined) throw new Error("Refresh the deck before updating the customer default.");
      const saved = await api.documents.save("branding", id, { title: "Customer branding", revision: version, content: { brand: item.content.brand } });
      if (!saved) throw new Error("The customer default changed. Reload first.");
      return customer(api, id);
    },
  },
  tools: {
    async outline({ engagement, audience = "executive" }, api) {
      const { deck, revision } = await current(api, engagement);
      const { brief, pages, brand } = deck;
      return { engagement: brief.code, revision, href: href(engagement), audience, counts: brief.counts, outstanding: brief.outstanding,
        brand: { ...brand, logo: !!brand.logo }, slides: slides(deck, audience).map((s, i) => ({ ...s, id: pages[i]!.id })) };
    },
    async markdown({ engagement, audience = "executive" }, api) {
      const { deck, revision } = await current(api, engagement);
      return { href: href(engagement), revision, filename: "slides.md", markdown: markdown(slides(deck, audience), deck.brand) };
    },
    history: ({ engagement }, api) => api.documents.history("presentations", engagement).then(versions => ({ versions })),
    async edit({ engagement, revision, version, ...fields }, api) {
      const action = fields as Action;
      action.audience ??= "executive";
      if (action.op === "add" || action.op === "duplicate") action.newId = "custom-agent-" + (revision + 1);
      const result = await save(api, engagement, { revision, version, actions: [action] },
        fields.op === "restore" || fields.op === "refresh" ? fields.op : "save");
      if (result.conflict) throw new Error("The deck changed. Read debrief_outline again before editing.");
      return { href: href(engagement), revision: result.revision, slide: action.newId ?? action.slide, count: result.deck.pages.length };
    },
  },
});
