import { definePlugin, type Flawtrail } from "@flawtrail/plugin-kit";
import { markdown, outline, prepare, sections, type Audience, type Section } from "./deck.ts";

type Notes = Partial<Record<Section, { text: string; finding: string | null }>>;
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

async function presentation(api: Flawtrail, engagement: string, audience: Audience = "executive") {
  const brief = await prepare(api, engagement);
  const slides = outline(brief, audience);
  const href = "/engagements/" + brief.id + "/plugins/debrief/slides";
  return { brief, slides, href, audience };
}

export default definePlugin({
  calls: {
    async deck({ engagementId }, api) {
      const person = speaker(api, engagementId);
      const brief = await prepare(api, person.engagement);
      const notes = await person.get();
      if (notes["Key finding"]?.finding !== brief.lead?.id) delete notes["Key finding"];
      return { brief, notes };
    },
    async saveNote({ engagementId, input }, api) {
      const person = speaker(api, engagementId);
      const { section, text, finding } = (input ?? {}) as Partial<{ section: Section; text: string; finding: string }>;
      if (!section || !sections.includes(section) || typeof text !== "string" || text.length > 1800 ||
        (section === "Key finding" && (typeof finding !== "string" || !finding || finding.length > 64)))
        throw new Error("Invalid speaker note.");
      const notes = await person.get();
      if (text.trim()) notes[section] = { text, finding: section === "Key finding" ? finding! : null };
      else delete notes[section];
      await person.set(notes);
      return { saved: true };
    },
  },
  tools: {
    async outline({ engagement, audience }, api) {
      const { brief, slides, href, audience: mode } = await presentation(api, engagement, audience);
      return { engagement: brief.code, href, audience: mode, counts: brief.counts, outstanding: brief.outstanding, slides };
    },
    async markdown({ engagement, audience }, api) {
      const { slides, href } = await presentation(api, engagement, audience);
      return { href, filename: "slides.md", markdown: markdown(slides) };
    },
  },
});
