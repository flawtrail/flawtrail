import type { Severity } from "@flawtrail/core";

// What a saved view is called by its filters, for whoever has no name for it: Servers in France and Canada.

/** As long as a name can be. */
const LONGEST = 80;
const EXPOSED = { hosts: "exposedHosts", domains: "exposedDomains", applications: "exposedApplications" } as const;
type Listed = keyof typeof EXPOSED;

/**
 * Empty when nothing is chosen: then there is nothing to call it by. `place` is what the part of the inventory is called
 * that the list is about, and `called` has the names of people, systems and sources.
 */
export function viewNameFor(q: ListQuery, o: { tab: ListTab; place: string; filters: readonly ListFilter[]; called: Record<string, string> }): string {
  const tab = (o.tab in EXPOSED ? o.tab : "hosts") as Listed;
  const small = (s: string) => s.charAt(0).toLocaleLowerCase(appLocale()) + s.slice(1);
  /** The first of them, when there are many. */
  const some = (all: string[]) => formatList(all.length > 3 ? [...all.slice(0, 2), $t("inventory.views.suggest.more", { count: all.length - 2 })] : all);
  /** What is chosen in a filter and what is left out, by what each is called. "None" and "any" aren't values that one can name. */
  const said = (key: FilterKey) => {
    const f = o.filters.find((x) => x.key === key);
    const [yes, no, plain]: [string[], string[], string[]] = [[], [], []];
    for (const v of f ? chosenIn(q, key) : []) {
      const text = valueText(f!, v, o.called);
      if (v.replace(/^!/, "") === "none" || v === "any") plain.push(v.startsWith("!") ? $t("inventory.views.suggest.not", { what: small(text) }) : small(text));
      else (v.startsWith("!") ? no : yes).push(text);
    }
    return { yes, rest: [...plain, ...(no.length ? [$t("inventory.views.suggest.not", { what: some(no) })] : [])] };
  };
  const used = new Set<FilterKey>(["exposure", "software", "service", "port", "os", "finding", "screenshot", "country", "regions", "hosting", "asn", "tag", "owner", "state", "q" as FilterKey]);

  const exposure = said("exposure");
  const exposed = exposure.yes.length === 1 && exposure.yes[0] === exposureLabel("exposed");
  let name = $t(`inventory.views.suggest.${exposed ? EXPOSED[tab] : tab}`);
  const after: string[] = exposed ? exposure.rest : [...(exposure.yes.length ? [small(some(exposure.yes))] : []), ...exposure.rest];
  const take = (key: FilterKey): string[] => {
    const { yes, rest } = said(key);
    after.push(...rest);
    return yes;
  };

  // With what is on them, …
  const ports = take("port");
  const findings = (o.filters.find((f) => f.key === "finding") ? chosenIn(q, "finding") : []).map((v) => (v === "open" || v === "any" || v === "none" || v.startsWith("!") ? small(valueText(o.filters.find((f) => f.key === "finding")!, v, o.called)) : $t("inventory.views.suggest.findings", { severity: small($t(`terms.severity.${v as Severity}`)) })));
  const pictures = chosenIn(q, "screenshot")[0];
  const things = [
    ...take("software"), ...take("service"), ...take("os"),
    ...(ports.length ? [$t("inventory.views.suggest.port", { count: ports.length, ports: some(ports) })] : []),
    ...findings.filter((f) => !f.startsWith(small($t("inventory.filter.findings.none")))),
    ...(pictures === "any" ? [$t("inventory.views.suggest.screenshots")] : []),
  ];
  if (things.length) name = $t("inventory.views.suggest.with", { what: name, things: some(things) });
  // … where they are, …
  const where = take("country");
  const regions = take("regions");
  if (where.length || regions.length) name = $t("inventory.views.suggest.in", { what: name, where: some([...regions, ...where]) });
  if (o.place) name = $t(`inventory.views.suggest.${q.registered && !q.net ? "under" : q.provider && !q.net ? "at" : "in"}`, { what: name, where: o.place });
  const hosts = [...take("hosting"), ...take("asn")];
  if (hosts.length) name = $t("inventory.views.suggest.at", { what: name, where: some(hosts) });

  // … and everything else after it.
  const tags = take("tag");
  if (tags.length) after.unshift($t("inventory.views.suggest.tagged", { tags: some(tags) }));
  const owners = take("owner");
  if (owners.length) after.unshift($t("inventory.views.suggest.owner", { who: some(owners) }));
  if (findings.some((f) => f === small($t("inventory.filter.findings.none")))) after.push(small($t("inventory.filter.findings.none")));
  if (pictures === "none") after.push($t("inventory.views.suggest.noScreenshots"));
  for (const f of o.filters) {
    if (used.has(f.key)) continue;
    const { yes, rest } = said(f.key);
    // "New in the last 7 days" needs its name, and "Production" says itself what it is.
    if (yes.length) after.push(f.from === "days" || f.key.startsWith("field:") || f.key === "source" ? `${small(f.label)} ${some(yes)}` : some(yes));
    after.push(...rest);
  }
  const state = chosenIn(q, "state")[0];
  if (state === "retired" || state === "archived") after.push(small($t(`inventory.filter.states.${state}`)));
  if (q.q) after.push(`“${q.q}”`);

  if (name === $t(`inventory.views.suggest.${tab}`) && !after.length) return "";
  // What doesn't fit is left out from the end, and never half a word.
  let out = name;
  for (const part of after) if (`${out}, ${part}`.length <= LONGEST) out += `, ${part}`;
  return out.length <= LONGEST ? out : `${out.slice(0, LONGEST - 1).replace(/\s+\S*$/, "")}…`;
}
