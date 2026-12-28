import { DEFAULT_TODO_WORDS, todoWords } from "@flawtrail/core";
import { parseSla, themesAsking } from "@flawtrail/db";

// Shared data every working view needs, loaded once per session on the
// client: components, fields, themes, snippets, the template list, systems,
// people and the SLA. What each part holds depends on the person's role.
export default defineEventHandler(async (event) => {
  const user = await requireUser(event);
  const writer = can(user, "findings.write");
  const team = can(user, "engagements.view_all") || can(user, "engagements.manage");

  const [components, fields, themes, snippets, templates, synonyms, systems, customers, people, agents, org, asking] = await Promise.all([
    // Turned-off components still render where they are used; the picker hides them.
    prisma.componentDefinition.findMany({ orderBy: { label: "asc" }, select: { id: true, name: true, label: true, description: true, icon: true, inline: true, template: true, css: true, args: true, enabled: true } }),
    prisma.fieldDefinition.findMany({ orderBy: [{ entity: "asc" }, { order: "asc" }, { label: "asc" }] }),
    prisma.theme.findMany({ where: { AND: [themeScope(user), { archived: false }] }, orderBy: [{ isDefault: "desc" }, { name: "asc" }], select: { id: true, name: true, description: true, isDefault: true, latestVersionId: true } }),
    writer || can(user, "library.manage") ? prisma.snippet.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true, description: true, content: true, tags: true } }) : [],
    writer
      ? prisma.findingTemplate.findMany({ where: { archived: false }, orderBy: [{ category: "asc" }, { title: "asc" }], select: { id: true, title: true, category: true, severity: true } })
      : [],
    writer || can(user, "library.manage") ? prisma.synonymGroup.findMany({ orderBy: { createdAt: "asc" }, select: { terms: true } }) : [],
    prisma.system.findMany({ where: { AND: [systemScope(user), { archived: false }] }, orderBy: { name: "asc" }, select: { id: true, key: true, name: true, criticality: true, customerId: true } }),
    // Whoever works at one knows which it is.
    user.outside ? [] : prisma.customer.findMany({ where: { AND: [customerScope(user), { archived: false }] }, orderBy: { name: "asc" }, select: { id: true, key: true, name: true, themeId: true } }),
    team
      ? prisma.user.findMany({
          // Colleagues: nobody at a customer is ever on a team.
          where: { isActive: true, kind: "human", customerId: null },
          orderBy: { name: "asc" },
          select: { id: true, name: true, title: true, kind: true, someCustomers: true, worksFor: { select: { customerId: true } }, role: { select: { key: true, name: true } }, vendor: { select: { name: true } } },
        })
      : [],
    team ? prisma.user.findMany({ where: { isActive: true, kind: "agent" }, orderBy: { name: "asc" }, select: { id: true, name: true } }) : [],
    prisma.orgSettings.findUnique({ where: { id: "org" }, select: { slaDays: true, riskAcceptanceMaxDays: true, todoWords: true } }),
    team ? themesAsking(prisma) : [],
  ]);

  return {
    components,
    fields: fields.map((f) => ({ id: f.id, entity: f.entity, key: f.key, label: f.label, type: f.type, options: f.options, required: f.required, help: f.help, order: f.order })),
    /** `asks`: what it wants filled in on every finding. */
    themes: themes.map((t) => ({ ...t, asks: asking.find((a) => a.id === t.id)?.fields.map((f) => f.label) ?? [] })),
    snippets,
    templates,
    synonyms: synonyms.map((s) => s.terms),
    systems,
    customers,
    people: people.map((p) => ({
      id: p.id,
      name: p.name,
      title: p.title,
      kind: p.kind,
      role: p.role,
      vendor: p.vendor?.name ?? null,
      /** The only customers they work for, as far as this person knows of those; null: for everyone. */
      customers: p.someCustomers ? p.worksFor.map((w) => w.customerId).filter((id) => letIn(user, id)) : null,
    })),
    agents,
    sla: parseSla(org?.slaDays),
    riskAcceptanceMaxDays: org?.riskAcceptanceMaxDays ?? 365,
    todoWords: writer || team ? todoWords(org?.todoWords ?? DEFAULT_TODO_WORDS) : [],
  };
});
