<script setup lang="ts">
import { CVSS_METRICS, SEVERITY_META, cweName, cvssVersionOf, missingLinks, newFacts, owaspName, parseCvssVector, scoreCvss, type FindingFacts, type Severity, type SuggestedFacts } from "@flawtrail/core";
import { Button, Checkbox, Dialog, Icon, Spinner } from "@flawtrail/ui";
import type { FindingDetail, FindingPatch } from "~/utils/finding-types";

// What the assistant makes of the facts of a finding, beside what is there
// now. It asks when it opens. The tester ticks what to use, and that is saved
// as one change of the finding like any other.

const props = defineProps<{ finding: FindingDetail; notice: string }>();
const open = defineModel<boolean>("open", { default: false });
const emit = defineEmits<{ changed: [] }>();

const said = shallowRef<SuggestedFacts | null>(null);
const error = ref("");
const saving = ref(false);
/** What was ticked or cleared by hand. The rest follows `on`. */
const picks = ref<Record<string, boolean>>({});
let abort: AbortController | null = null;

async function ask() {
  abort?.abort();
  const run = (abort = new AbortController());
  said.value = null;
  error.value = "";
  picks.value = {};
  try {
    for await (const e of postEvents("/api/ai/facts", { findingId: props.finding.id }, run.signal)) if (e.type === "done") said.value = e.data.facts as SuggestedFacts;
    if (!said.value) throw new Error("The connection was lost before there was an answer. Try again.");
  } catch (e) {
    if (!run.signal.aborted) error.value = errorMessage(e);
  }
}
watch(open, (o) => (o ? void ask() : abort?.abort()), { immediate: true });
onBeforeUnmount(() => abort?.abort());

const now = computed<FindingFacts & { references: string[] }>(() => {
  const { severity, cvss, cwe, owasp, affected, tags, references } = props.finding;
  return { severity, cvssVector: cvss?.vector ?? "", cwe, owasp, affected, tags, references };
});
const fresh = computed(() => said.value && newFacts(said.value, now.value));

// ── What is ticked ──
const SINGLE = ["severity", "cvssVector", "cwe", "owasp"] as const;
const LISTS = ["affected", "references", "tags"] as const;
/** On from the start where nothing is replaced. */
const on = (key: string) => picks.value[key] ?? !now.value[key as (typeof SINGLE)[number]]?.length;
const pick = (key: string, v: boolean) => (picks.value = { ...picks.value, [key]: v });
const after = (key: "cwe" | "owasp") => (fresh.value?.[key] && on(key) ? fresh.value[key] : now.value[key]);
// The links fit the weakness and the category the finding ends up with.
const added = computed(() => ({ affected: fresh.value?.affected ?? [], tags: fresh.value?.tags ?? [], references: fresh.value ? missingLinks(after("cwe"), after("owasp"), now.value.references) : [] }));

const patch = computed<FindingPatch>(() => {
  const p: FindingPatch = {};
  for (const k of SINGLE) if (fresh.value?.[k] && on(k)) p[k] = fresh.value[k];
  for (const k of LISTS) {
    const more = added.value[k].filter((v) => on(`${k} ${v}`));
    if (more.length) p[k] = [...now.value[k], ...more];
  }
  return p;
});

async function save() {
  const { id } = props.finding;
  const change = patch.value;
  const before = Object.fromEntries(Object.keys(change).map((k) => [k, now.value[k as keyof typeof now.value]])) as FindingPatch;
  const put = async (body: FindingPatch) => {
    await api(`/api/findings/${id}`, { method: "PATCH", body });
    emit("changed");
  };
  saving.value = true;
  try {
    await put(change);
    open.value = false;
    toast.success("Facts updated", { id: "facts-updated", duration: Infinity, action: { label: "Undo", onClick: () => void put(before).catch(() => undefined) } });
  } catch {
    // api() has said what went wrong. What was ticked is still here.
  } finally {
    saving.value = false;
  }
}

// ── In words ──
const cvss = computed(() => scoreCvss(fresh.value?.cvssVector));
const metrics = computed(() => {
  if (!cvss.value) return [];
  const { version, vector } = cvss.value;
  const values = parseCvssVector(vector);
  const old = cvssVersionOf(now.value.cvssVector) === version ? parseCvssVector(now.value.cvssVector) : {};
  const all = CVSS_METRICS[version].map((m) => {
    const word = (v?: string) => m.options.find((o) => o.value === v)?.label ?? "";
    return { key: m.key, group: m.group, label: m.label, value: word(values[m.key]), was: old[m.key] === values[m.key] ? "" : word(old[m.key]) };
  });
  return [...new Set(all.map((m) => m.group))].map((name) => ({ name, metrics: all.filter((m) => m.group === name) }));
});
const rows = computed(() => {
  const f = fresh.value;
  if (!f) return [];
  const all = [
    { key: "severity", label: "Severity", has: !!f.severity, why: f.why.severity },
    { key: "cvssVector", label: "CVSS", has: !!cvss.value, why: f.why.cvssVector },
    { key: "cwe", label: "Weakness", has: !!f.cwe, why: f.why.cwe },
    { key: "owasp", label: "OWASP", has: !!f.owasp, why: f.why.owasp },
    { key: "affected", label: "Affected", has: !!added.value.affected.length, why: f.why.affected },
    { key: "references", label: "References", has: !!added.value.references.length, why: "Further reading about the weakness and category." },
    { key: "tags", label: "Tags", has: !!added.value.tags.length, why: f.why.tags },
  ] as const;
  return all.filter((r) => r.has);
});
const isList = (key: string): key is (typeof LISTS)[number] => (LISTS as readonly string[]).includes(key);
const SHOWN = 3;
/** The fact, what it is now, and what is suggested. */
const ROW = "grid gap-x-5 gap-y-1.5 sm:grid-cols-[5rem_minmax(0,0.8fr)_minmax(0,1.2fr)]";
const short = (v: string) => v.replace(/^https?:\/\//, "");
</script>

<template>
  <Dialog v-model:open="open" size="lg" title="Suggested facts" description="Nothing changes until you accept them.">
    <p v-if="error" class="text-sm text-danger" role="alert">{{ error }}</p>
    <div v-else-if="!fresh" class="flex min-h-40 flex-col items-center justify-center gap-3" role="status">
      <Spinner :size="20" />
      <p class="text-sm text-ink-2">Reading the finding</p>
    </div>
    <p v-else-if="!rows.length" class="text-sm text-ink-2">No suggestions. The facts are already correct, or the finding has too little detail.</p>
    <div v-else>
      <div :class="[ROW, 'pb-1.5 text-xs text-muted max-sm:hidden']" aria-hidden="true"><span class="col-start-2">Current</span><span>Suggested</span></div>
      <section v-for="r in rows" :key="r.key" :class="[ROW, 'border-t border-line py-3 max-sm:first-of-type:border-t-0']" :aria-label="r.label">
        <h3 class="text-xs leading-5 text-muted max-sm:font-medium max-sm:text-ink">{{ r.label }}</h3>
        <div class="min-w-0 text-sm text-muted">
          <span class="sm:sr-only">Current: </span>
          <template v-if="r.key === 'severity'">{{ SEVERITY_META[now.severity as Severity].label }}</template>
          <CvssBadge v-else-if="r.key === 'cvssVector' && finding.cvss" :cvss="finding.cvss" />
          <template v-else-if="r.key === 'cwe' && now.cwe"><span class="font-mono text-xs">CWE-{{ now.cwe }}</span> {{ cweName(now.cwe) }}</template>
          <template v-else-if="r.key === 'owasp' && now.owasp">{{ owaspName(now.owasp) || now.owasp }}</template>
          <template v-else-if="r.key === 'tags' && now.tags.length">{{ now.tags.join(", ") }}</template>
          <template v-else-if="isList(r.key) && now[r.key].length">
            <TechText v-for="v in now[r.key].slice(0, SHOWN)" :key="v" :text="short(v)" class="block font-mono text-xs leading-5" />
            <span v-if="now[r.key].length > SHOWN" class="block text-xs leading-5">and {{ now[r.key].length - SHOWN }} more</span>
          </template>
          <template v-else>Not set</template>
        </div>
        <div class="flex min-w-0 flex-col gap-1.5">
          <template v-if="isList(r.key)">
            <Checkbox v-for="v in added[r.key]" :key="v" :model-value="on(`${r.key} ${v}`)" @update:model-value="(x) => pick(`${r.key} ${v}`, x)">
              <TechText :text="short(v)" :class="r.key !== 'tags' && 'block font-mono text-xs leading-5'" />
            </Checkbox>
          </template>
          <Checkbox v-else :model-value="on(r.key)" @update:model-value="(x) => pick(r.key, x)">
            <SeverityBadge v-if="r.key === 'severity'" :severity="fresh.severity" />
            <CvssBadge v-else-if="r.key === 'cvssVector'" :cvss="cvss" />
            <template v-else-if="r.key === 'cwe'"><span class="font-mono text-xs">CWE-{{ fresh.cwe }}</span> {{ cweName(fresh.cwe) }}</template>
            <template v-else>{{ owaspName(fresh.owasp) }} <span class="font-mono text-xs text-muted">{{ fresh.owasp }}</span></template>
          </Checkbox>
          <p v-if="r.why" class="pl-6.5 text-xs text-muted">{{ r.why }}</p>
        </div>
        <div v-if="r.key === 'cvssVector'" class="mt-1 grid grid-cols-[repeat(auto-fit,minmax(9.5rem,1fr))] gap-x-6 gap-y-3 max-sm:pl-6.5 sm:col-span-2 sm:col-start-2">
          <div v-for="g in metrics" :key="g.name" class="text-xs">
            <h4 class="pb-1 text-muted">{{ g.name }}</h4>
            <dl class="flex flex-col gap-0.5">
              <div v-for="m in g.metrics" :key="m.key" class="flex justify-between gap-2">
                <dt class="text-ink-2">{{ m.label }}</dt>
                <dd class="flex flex-wrap items-center justify-end gap-x-1 font-medium text-ink">
                  <template v-if="m.was"><span class="font-normal text-muted"><span class="sr-only">Now </span>{{ m.was }}</span><Icon name="arrow-right" :size="11" class="text-faint" /><span class="sr-only">, suggested </span></template>{{ m.value }}
                </dd>
              </div>
            </dl>
          </div>
        </div>
      </section>
    </div>
    <p v-if="!error" class="mt-3 border-t border-line pt-3 text-xs text-muted">
      The text of the finding and its evidence is sent to your organisation's AI provider. Credentials that are recognised are shortened first. Screenshots and internal evidence aren't sent.
      <template v-if="notice">{{ notice }}</template>
    </p>
    <template #footer>
      <Button variant="ghost" @click="open = false">{{ error || (fresh && !rows.length) ? "Close" : "Cancel" }}</Button>
      <Button v-if="error" variant="primary" icon="refresh-cw" @click="ask">Try again</Button>
      <Button v-else-if="rows.length" variant="primary" :loading="saving" :disabled="!Object.keys(patch).length" @click="save">Accept</Button>
    </template>
  </Dialog>
</template>
