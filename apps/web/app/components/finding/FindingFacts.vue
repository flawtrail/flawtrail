<script setup lang="ts">
import { CWE_COMMON, OWASP_CATEGORIES, SEVERITIES, SEVERITY_META, cvssShift } from "@flawtrail/core";
import { Button, Icon, Select } from "@flawtrail/ui";
import type { FindingDetail, FindingPatch, PickerItem } from "~/utils/finding-types";

// The facts of a finding, in the right-hand rail: rating, classification,
// where it is, who has it. Each value edits in place and saves at once.

const props = defineProps<{
  finding: FindingDetail;
  editable: boolean;
  /** People the finding can be assigned to (the engagement's testers). */
  team?: { id: string; name: string; kind?: string; role?: string }[];
  /** Where the assistant may suggest them. */
  ai?: { notice: string } | null;
}>();
const emit = defineEmits<{ patch: [patch: FindingPatch]; changed: [] }>();

const { data: ws } = useWorkspace();
const f = computed(() => props.finding);
const cvssOpen = ref(false);
const suggestOpen = ref(false);
const loaded = useAfterLoad();

const severityOptions = SEVERITIES.map((s) => ({ value: s, label: SEVERITY_META[s].label, swatch: `var(--sk-sev-${s})` }));
const shift = computed(() => cvssShift(f.value.severity, f.value.cvss?.score));

const cweItems: PickerItem[] = CWE_COMMON.map((c) => ({ value: c.id, label: `CWE-${c.id}`, hint: c.name, mono: true }));
function cweCustom(q: string): PickerItem | null {
  const n = q.replace(/^cwe-?/i, "").trim();
  return /^\d{1,6}$/.test(n) ? { value: n, label: `CWE-${n}`, hint: "Use this CWE", mono: true } : null;
}
const owaspItems: PickerItem[] = OWASP_CATEGORIES.map((o) => ({ value: o.id, label: o.name, hint: o.id }));
const systemItems = computed<PickerItem[]>(() => (ws.value?.systems ?? []).filter((s) => s.customerId === f.value.engagement.customerId).map((s) => ({ value: s.id, label: s.name, hint: s.key })));
const teamItems = computed<PickerItem[]>(() => (props.team ?? []).filter((m) => m.role !== "observer").map((m) => ({ value: m.id, label: m.name, icon: m.kind === "agent" ? "bot" : "user-round", hint: m.role === "lead" ? "Lead" : undefined })));
const ownFields = computed(() => f.value.fieldDefs.filter((d) => !d.asked));
const askedFields = computed(() => f.value.fieldDefs.filter((d) => d.asked));

const source = computed(() => {
  const x = f.value;
  if (x.source === "agent") return { icon: "bot", text: x.createdBy?.name ? `Submitted by ${x.createdBy.name}` : "Submitted by an agent" };
  if (x.source === "import") return { icon: "file-input", text: x.sourceDetail ? `Imported from ${x.sourceDetail}` : "Imported" };
  if (x.source === "ai") return { icon: "sparkles", text: x.createdBy?.name ? `Drafted with AI by ${x.createdBy.name}` : "Drafted with AI" };
  if (x.source === "template") return { icon: "library", text: x.createdBy?.name ? `From a template, by ${x.createdBy.name}` : "From a template" };
  return x.createdBy ? { icon: "user-round", text: `Written by ${x.createdBy.name}` } : null;
});

function urlError(v: string) {
  return /^https?:\/\/\S+\.\S+/i.test(v) ? null : "Use a full link that starts with https://";
}
const setField = (key: string, value: unknown) => emit("patch", { fields: { [key]: value } });
</script>

<template>
  <div class="flex flex-col">
    <Button v-if="ai && editable" variant="ghost" icon="sparkles" class="-mx-3 -mb-2 mt-2 self-start" title="Severity, CVSS, weakness, OWASP category, targets and tags, from what the finding says" @click="suggestOpen = true">Suggest facts with AI</Button>
    <dl class="flex flex-col gap-0.5 py-3">
      <div class="sk-fact">
        <dt>Severity</dt>
        <dd>
          <Select
            v-if="editable"
            :model-value="f.severity"
            aria-label="Severity"
            :options="severityOptions"
            variant="quiet"
            class="-mx-2 [&_[data-part=trigger]]:h-(--fact-row)"
            content-class="min-w-44"
            @update:model-value="(v) => v && v !== f.severity && emit('patch', { severity: v })"
          />
          <SeverityBadge v-else :severity="f.severity" />
        </dd>
      </div>
      <div class="sk-fact">
        <dt>CVSS</dt>
        <dd>
          <button v-if="editable" type="button" class="sk-fact-btn" @click="cvssOpen = true">
            <template v-if="f.cvss"><span class="sr-only">CVSS: </span><CvssBadge :cvss="f.cvss" :rated="f.severity" /></template>
            <span v-else class="text-sm text-muted">Calculate a score</span>
          </button>
          <CvssBadge v-else :cvss="f.cvss" :rated="f.severity" />
          <p v-if="shift" class="mt-0.5 text-xs text-muted">
            Rated {{ shift.raised ? "higher" : "lower" }} by the testers.
            <button v-if="editable" type="button" class="font-medium sk-link" @click="emit('patch', { severity: shift.from })">Use {{ SEVERITY_META[shift.from].label }}</button>
          </p>
        </dd>
      </div>
      <div class="sk-fact">
        <dt>Weakness</dt>
        <dd>
          <FindingSearchPicker v-if="editable" :items="cweItems" :custom="cweCustom" :value="f.cwe" placeholder="Search CWE by number or name" clear-label="No CWE" width="w-96" @select="(v) => emit('patch', { cwe: v ?? '' })">
            <button type="button" class="sk-fact-btn" :title="f.cweName || undefined">
              <template v-if="f.cwe"><span class="sr-only">Weakness: </span><span class="shrink-0 whitespace-nowrap font-mono text-xs text-ink-2">CWE-{{ f.cwe }}</span><span class="max-lg:[overflow-wrap:anywhere] lg:truncate text-sm text-muted">{{ f.cweName }}</span></template>
              <span v-else class="text-sm text-muted">Add a CWE</span>
            </button>
          </FindingSearchPicker>
          <p v-else-if="f.cwe" class="sk-fact-text flex min-w-0 items-center gap-1.5" :title="f.cweName || undefined">
            <span class="shrink-0 whitespace-nowrap font-mono text-xs text-ink-2">CWE-{{ f.cwe }}</span><span class="max-lg:[overflow-wrap:anywhere] lg:truncate text-sm text-muted">{{ f.cweName }}</span>
          </p>
          <p v-else class="sk-fact-text text-sm text-faint">None</p>
        </dd>
      </div>
      <div class="sk-fact">
        <dt>OWASP</dt>
        <dd>
          <FindingSearchPicker v-if="editable" :items="owaspItems" :value="f.owasp" placeholder="Search the OWASP Top 10" clear-label="No category" width="w-96" @select="(v) => emit('patch', { owasp: v ?? '' })">
            <button type="button" class="sk-fact-btn" :title="f.owasp || undefined">
              <span v-if="f.owasp" class="max-lg:[overflow-wrap:anywhere] lg:truncate text-sm text-ink-2"><span class="sr-only">OWASP: </span>{{ f.owaspName || f.owasp }}</span>
              <span v-else class="text-sm text-muted">Add a category</span>
            </button>
          </FindingSearchPicker>
          <p v-else class="sk-fact-text max-lg:[overflow-wrap:anywhere] lg:truncate text-sm" :class="f.owasp ? 'text-ink-2' : 'text-faint'" :title="f.owasp || undefined">{{ f.owaspName || f.owasp || "None" }}</p>
        </dd>
      </div>
    </dl>

    <dl class="flex flex-col gap-0.5 border-t border-line py-3">
      <div class="sk-fact">
        <dt>System</dt>
        <dd>
          <FindingSearchPicker v-if="editable" :items="systemItems" :value="f.system?.id" placeholder="Search systems" clear-label="No system" @select="(v) => emit('patch', { systemId: v })">
            <button type="button" class="sk-fact-btn">
              <template v-if="f.system"><span class="sr-only">System: </span><span class="shrink-0 font-mono text-xs text-muted">{{ f.system.key }}</span><span class="max-lg:[overflow-wrap:anywhere] lg:truncate text-sm text-ink-2">{{ f.system.name }}</span></template>
              <span v-else class="text-sm text-muted">Choose a system</span>
            </button>
          </FindingSearchPicker>
          <p v-else-if="f.system" class="sk-fact-text flex min-w-0 items-center gap-1.5"><span class="shrink-0 font-mono text-xs text-muted">{{ f.system.key }}</span><span class="max-lg:[overflow-wrap:anywhere] lg:truncate text-sm text-ink-2">{{ f.system.name }}</span></p>
          <p v-else class="sk-fact-text text-sm text-faint">None</p>
        </dd>
      </div>
      <div v-if="f.system?.owners.length" class="sk-fact">
        <dt>{{ f.system.owners.length > 1 ? "Owners" : "Owner" }}</dt>
        <dd class="sk-fact-list">
          <span v-for="o in f.system.owners" :key="partyKey(o)" class="sk-fact-line text-sm"><PersonCard :person="o" :size="18" /></span>
        </dd>
      </div>
      <div class="sk-fact">
        <dt>Affected</dt>
        <dd class="sk-fact-list">
          <FindingListField :values="f.affected" :editable="editable" variant="lines" placeholder="Host, URL or endpoint" add-label="Add target" empty="Not listed" @change="(v) => emit('patch', { affected: v })" />
        </dd>
      </div>
    </dl>

    <div v-if="askedFields.length" class="border-t border-line py-3">
      <p v-if="f.theme" class="pb-1 text-xs text-muted">Required by the report theme {{ f.theme }}</p>
      <FindingFields :defs="askedFields" :values="f.fields" :editable="editable" @change="setField" />
    </div>

    <dl class="flex flex-col gap-0.5 border-t border-line py-3">
      <div v-if="f.access.view === 'full'" class="sk-fact">
        <dt>Tester</dt>
        <dd class="flex items-center">
          <FindingSearchPicker v-if="editable" :items="teamItems" :value="f.assignee?.id" placeholder="Search the team" clear-label="No tester" @select="(v) => emit('patch', { assigneeId: v })">
            <button type="button" class="sk-fact-btn">
              <template v-if="f.assignee"><span class="sr-only">Tester: </span><PersonName :person="f.assignee" :size="18" /></template>
              <span v-else class="text-sm text-muted">Choose a tester</span>
            </button>
          </FindingSearchPicker>
          <PersonCard v-if="editable && f.assignee" :person="f.assignee" icon class="ml-auto" />
          <p v-if="!editable" class="sk-fact-text text-sm"><PersonCard v-if="f.assignee" :person="f.assignee" :size="18" /><span v-else class="text-faint">None</span></p>
        </dd>
      </div>
      <div v-if="source" class="sk-fact">
        <dt>Source</dt>
        <dd>
          <p class="sk-fact-text flex min-w-0 items-center gap-1.5 text-sm text-ink-2">
            <Icon :name="source.icon" :size="14" class="shrink-0 text-muted" />
            <span class="max-lg:[overflow-wrap:anywhere] lg:truncate">{{ source.text }}</span>
          </p>
          <p v-if="f.duplicateOf" class="text-xs text-muted">
            Duplicate of
            <NuxtLink :to="`/engagements/${f.engagement.id}/findings/${f.duplicateOf.id}`" class="sk-link">{{ f.duplicateOf.ref ?? f.duplicateOf.title }}</NuxtLink>
          </p>
        </dd>
      </div>
      <div class="sk-fact">
        <dt>References</dt>
        <dd class="sk-fact-list">
          <FindingListField :values="f.references" :editable="editable" variant="links" placeholder="https://…" add-label="Add link" :validate="urlError" :max="50" @change="(v) => emit('patch', { references: v })" />
        </dd>
      </div>
      <div v-if="editable || f.tags.length" class="sk-fact">
        <dt>Tags</dt>
        <dd class="sk-fact-list">
          <FindingListField :values="f.tags" :editable="editable" variant="chips" placeholder="Tag" add-label="Add tag" :max="30" @change="(v) => emit('patch', { tags: v })" />
        </dd>
      </div>
    </dl>

    <FindingFields v-if="ownFields.length" class="border-t border-line py-3" :defs="ownFields" :values="f.fields" :editable="editable" @change="setField" />

    <LazyFindingCvssCalculator v-if="editable && (loaded || cvssOpen)" v-model:open="cvssOpen" :vector="f.cvss?.vector ?? ''" @save="(v) => emit('patch', { cvssVector: v })" />
    <LazyFindingFactsDialog v-if="ai && editable && (loaded || suggestOpen)" v-model:open="suggestOpen" :finding="f" :notice="ai.notice" @changed="emit('changed')" />
  </div>
</template>
