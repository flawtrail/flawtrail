<script setup lang="ts">
import type { DocNode } from "@flawtrail/core";

// What was reported, to read before deciding about it: what is affected, the
// write-up, the evidence and the classification. In triage and the inbox.

export interface FindingContentsData {
  severity: string;
  cvss: { score: number; vector: string; version: string } | null;
  cwe: string;
  cweName: string;
  owasp: string;
  owaspName: string;
  affected: string[];
  references: string[];
  description: DocNode | null;
  impact: DocNode | null;
  steps: DocNode | null;
  recommendation: DocNode | null;
  evidence: { id: string; kind: string; caption: string; assetId: string | null; request: string; response: string; body: string; internal: boolean }[];
}

/** `empty`: what to say when there is no write-up. */
const props = defineProps<{ detail: FindingContentsData; empty: string }>();

const sections = computed(() =>
  (
    [
      ["Description", props.detail.description],
      ["Impact", props.detail.impact],
      ["Steps to reproduce", props.detail.steps],
      ["Recommendation", props.detail.recommendation],
    ] as const
  ).filter(([, d]) => !!d?.content?.length),
);
const showAffected = ref(false);
const affected = computed(() => (showAffected.value ? props.detail.affected : props.detail.affected.slice(0, 8)));
</script>

<template>
  <div class="flex flex-col gap-6">
    <section v-if="detail.affected.length">
      <h3 class="mb-1.5 text-xs font-medium text-muted">Affected ({{ detail.affected.length }})</h3>
      <ul class="flex flex-col gap-1">
        <li v-for="a in affected" :key="a" class="font-mono text-[0.75rem] text-ink"><TechText :text="a" /></li>
      </ul>
      <TextButton v-if="detail.affected.length > 8 && !showAffected" class="mt-1" @click="showAffected = true">Show {{ detail.affected.length - 8 }} more</TextButton>
    </section>

    <section v-for="[label, doc] in sections" :key="label">
      <h3 class="mb-1.5 text-xs font-medium text-muted">{{ label }}</h3>
      <EngDocText :doc="doc" />
    </section>
    <p v-if="!sections.length" class="text-sm text-faint">{{ empty }}</p>

    <section v-if="detail.evidence.length">
      <h3 class="mb-2 text-xs font-medium text-muted">Evidence ({{ detail.evidence.length }})</h3>
      <div class="flex flex-col gap-3">
        <EngEvidence v-for="ev in detail.evidence" :key="ev.id" :item="ev" />
      </div>
    </section>

    <section v-if="detail.cwe || detail.owasp || detail.references.length" class="flex flex-col gap-2 text-sm">
      <h3 class="text-xs font-medium text-muted">Classification</h3>
      <p v-if="detail.cwe" class="text-ink-2"><span class="font-mono text-[0.75rem]">CWE-{{ detail.cwe }}</span> {{ detail.cweName }}</p>
      <p v-if="detail.owasp" class="text-ink-2"><span class="font-mono text-[0.75rem]">{{ detail.owasp }}</span> {{ detail.owaspName }}</p>
      <ul v-if="detail.references.length" class="flex flex-col gap-0.5">
        <li v-for="r in detail.references" :key="r" class="truncate">
          <a :href="r" target="_blank" rel="noopener noreferrer" class="text-accent hover:underline">{{ r }}</a>
        </li>
      </ul>
    </section>
  </div>
</template>
