import { DEFAULT_TODO_WORDS, todoWords } from "@flawtrail/core";
import { parseSla, themesAsking, always, yesFirst } from "@flawtrail/db";

// Shared data every working view needs, loaded once per session on the
// client: components, fields, themes, snippets, the template list, systems,
// people and the SLA. What each part holds depends on the person's role.
export default defineEventHandler(async (event) => {
  const user = await requireUser(event);
  const writer = can(user, "findings.write");
  const team = can(user, "engagements.view_all") || can(user, "engagements.manage");

  const [components, fields, themes, snippets, templates, synonyms, systems, customers, people, agents, org, asking] = await Promise.all([
    // Turned-off components still render where they are used; the picker hides them.
    db.ComponentDefinition.orderBy((c) => c.label.asc()).select("id", "name", "label", "description", "icon", "inline", "template", "css", "args", "enabled").all(),
    db.FieldDefinition.where((f) => f.entity.in([...FIELD_ENTITIES])).orderBy([(f) => f.entity.asc(), (f) => f.order.asc(), (f) => f.label.asc()]).all(),
    db.Theme.where(themesToChoose(user)).orderBy([yesFirst((t) => t.isDefault), (t) => t.name.asc()]).select("id", "name", "description", "isDefault", "latestVersionId").all(),
    writer || can(user, "library.manage") ? db.Snippet.orderBy((s) => s.name.asc()).select("id", "name", "description", "content", "tags").all() : [],
    writer
      ? db.FindingTemplate.where({ archived: false }).orderBy([(f) => f.category.asc(), (f) => f.title.asc()]).select("id", "title", "category", "severity").all()
      : [],
    writer || can(user, "library.manage") ? db.SynonymGroup.orderBy((s) => s.createdAt.asc()).select("terms").all() : [],
    db.System.where(systemScope(user)).where({ archived: false }).orderBy((s) => s.name.asc()).select("id", "key", "name", "criticality", "customerId").all(),
    // Whoever works at one knows which it is.
    user.outside ? [] : db.Customer.where(customerScope(user)).where({ archived: false }).orderBy((c) => c.name.asc()).select("id", "key", "name", "themeId").all(),
    // Colleagues: nobody at a customer is ever on a team.
    team
      ? db.User.where({ isActive: true, kind: "human", customerId: null })
          .orderBy((u) => u.name.asc())
          .select("id", "name", "title", "kind", "someCustomers")
          .include("worksFor", (c) => c.select("customerId"))
          .include("role", (r) => always(r.select("key", "name")))
          .include("vendor", (v) => v.select("name"))
          .all()
      : [],
    team ? db.User.where({ isActive: true, kind: "agent" }).orderBy((u) => u.name.asc()).select("id", "name").all() : [],
    db.OrgSettings.where({ id: "org" }).select("slaDays", "riskAcceptanceMaxDays", "todoWords").first(),
    team ? themesAsking(db) : [],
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
