<script setup lang="ts">
import { NARRATIVE_KEYS, diffDocuments, diffStats, diffWords, type DocNode, type FindingField, type NarrativeField } from "@flawtrail/core";
import { Icon } from "@flawtrail/ui";

// Two texts of a finding, or of a report in the inbox, field by field: what went is struck
// out, what came is marked. `all` shows the fields that are the same too.

/** `before` is a version as the server keeps it, `now` what the page shows. */
const props = defineProps<{
  before: Record<string, unknown>;
  now: {
    title: string;
    severity: string;
    cvss: { vector: string } | null;
    cwe: string;
    owasp: string;
    system: { id: string; key: string } | null;
    affected: string[];
    references: string[];
    hint?: string;
    fields?: Record<string, unknown>;
    fieldDefs?: Pick<FindingField, "key" | "label">[];
  } & Record<NarrativeField, DocNode | null>;
  all?: boolean;
}>();

const { data: ws, load } = useWorkspace();
onMounted(() => void load().catch(() => null));
const systemKey = (id: unknown) => (id === props.now.system?.id ? props.now.system!.key : (ws.value?.systems.find((s) => s.id === id)?.key ?? "")) || String(id ?? "");

const text = (v: unknown): string => (Array.isArray(v) ? v.join(", ") : v && typeof v === "object" ? JSON.stringify(v) : String(v ?? ""));
const facts = computed(() => {
  const { before: b, now } = props;
  const rows = [
    { label: $t("findings.field.title"), before: b.title, after: now.title },
    { label: $t("findings.field.severity"), before: sevLabel(text(b.severity)), after: sevLabel(now.severity) },
    { label: $t("findings.field.cvss"), before: b.cvssVector, after: now.cvss?.vector },
    { label: $t("findings.field.cwe"), before: b.cwe && `CWE-${text(b.cwe)}`, after: now.cwe && `CWE-${now.cwe}` },
    { label: $t("findings.field.owasp"), before: b.owasp, after: now.owasp },
    ...("systemId" in b ? [{ label: $t("findings.field.system"), before: b.systemId && systemKey(b.systemId), after: now.system?.key }] : []),
    { label: $t("findings.field.affected"), before: b.affected, after: now.affected },
    { label: $t("findings.field.references"), before: b.references, after: now.references },
    ...("hint" in b ? [{ label: $t("findings.field.hint"), before: b.hint, after: now.hint }] : []),
    ...(b.fields && now.fields ? (now.fieldDefs ?? []).map((d) => ({ label: d.label, before: (b.fields as Record<string, unknown>)[d.key], after: now.fields![d.key] })) : []),
  ];
  return rows.map((r) => ({ label: r.label, before: text(r.before), after: text(r.after) })).filter((r) => r.before !== r.after);
});
const texts = computed(() =>
  NARRATIVE_KEYS.map((key) => {
    const rows = diffDocuments((props.before[key] as DocNode | null) ?? null, props.now[key] ?? null);
    const stats = diffStats(rows);
    return { key, label: $t(`findings.field.${key}`), rows, changed: stats.added + stats.removed + stats.changed > 0 };
  }),
);
const same = computed(() => !facts.value.length && !texts.value.some((t) => t.changed));
</script>

<template>
  <p v-if="same" class="flex items-center justify-center gap-2 py-10 text-sm text-muted"><Icon name="check" :size="15" />{{ $t("findings.changes.same") }}</p>
  <div v-else class="flex flex-col gap-6">
    <section v-if="facts.length" class="flex flex-col gap-1.5">
      <h3 class="text-xs font-medium text-muted">{{ $t("findings.changes.details") }}</h3>
      <div v-for="m in facts" :key="m.label" class="grid grid-cols-[6rem_1fr] gap-3 text-sm">
        <span class="text-muted [overflow-wrap:anywhere]">{{ m.label }}</span>
        <span class="min-w-0 [overflow-wrap:anywhere]">
          <component :is="p.added ? 'ins' : p.removed ? 'del' : 'span'" v-for="(p, i) in diffWords(m.before, m.after)" :key="i" :class="p.added ? 'sk-diff-add' : p.removed ? 'sk-diff-del' : 'text-ink-2'">{{ p.value }}</component>
        </span>
      </div>
    </section>
    <section v-for="t in texts.filter((x) => all || x.changed)" :key="t.key" class="flex flex-col gap-1.5">
      <h3 class="text-xs font-medium text-muted">{{ t.changed ? t.label : $t("findings.changes.unchanged", { field: t.label }) }}</h3>
      <DocCompare :rows="t.rows" :all="all" />
    </section>
  </div>
</template>
