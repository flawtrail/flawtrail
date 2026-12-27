import { GUIDES, pathOf } from "#guides";

/** The guides as links, in their groups. */
export const guideGroups = GUIDES.map((g) => ({ title: g.title, links: g.guides.map((d) => ({ label: d.label, to: pathOf(d.file)!, says: d.says, icon: d.icon, logo: d.logo, colour: d.colour })) }));

/** Every plugin that comes along, in the order of what people do most. */
const KINDS = { tickets: "Tickets and messages", messages: "Tickets and messages", bounty: "Bug bounty", scanners: "Scanners", intelligence: "Findings", export: "Findings", tools: "Tools", other: "For developers" } as Record<string, string>;
export async function usePlugins() {
  const { data } = await useAsyncData("plugins", () => queryCollection("plugins").select("path", "name", "says", "icon", "category").all());
  const kinds = [...new Set(Object.values(KINDS))];
  const kind = (category: string) => KINDS[category] ?? "For developers";
  return computed(() =>
    kinds
      .map((title) => ({ title, links: (data.value ?? []).filter((p) => kind(p.category) === title).map((p) => ({ id: p.path.slice("/plugins/".length), label: p.name, to: p.path, says: p.says, icon: p.icon })) }))
      .filter((g) => g.links.length),
  );
}
