<script setup lang="ts">
import { Icon, TextButton } from "@flawtrail/ui";
import type { FindingEvidence, FindingRetest } from "~/utils/finding-types";

// Retests of a released finding, newest first: who asked, who tested, what
// they found, and the evidence of the retest itself.

const props = defineProps<{ findingId: string; retests: FindingRetest[]; evidence: FindingEvidence[]; canRetest: boolean }>();
const emit = defineEmits<{ changed: [] }>();

const RESULT = {
  pending: { label: "Waiting for a tester", icon: "hourglass", cls: "text-info" },
  passed: { label: "Fixed", icon: "shield-check", cls: "text-success" },
  failed: { label: "Still open", icon: "shield-x", cls: "text-danger" },
  cancelled: { label: "Cancelled", icon: "circle-slash", cls: "text-muted" },
} as const;
const adding = ref<string | null>(null);
const evidenceOf = (id: string) => props.evidence.filter((e) => e.retestId === id);
const day = (d: string | null) => (d ? formatDate(d, { day: "numeric", month: "short", year: "numeric" }) : "");
</script>

<template>
  <ol class="flex flex-col gap-4">
    <li v-for="r in retests" :key="r.id" class="flex flex-col gap-1.5">
      <p :class="['flex items-center gap-1.5 text-sm font-medium', RESULT[r.result]?.cls ?? 'text-muted']">
        <Icon :name="RESULT[r.result]?.icon ?? 'repeat'" :size="14" />
        {{ RESULT[r.result]?.label ?? r.result }}
        <span v-if="r.performedAt" class="font-normal text-faint">{{ day(r.performedAt) }}</span>
      </p>
      <p v-if="r.tester" class="text-xs text-muted">Retested by {{ r.tester.name }}</p>
      <p v-if="r.resultNote" class="whitespace-pre-wrap text-sm text-ink-2">{{ r.resultNote }}</p>
      <p class="text-xs text-muted">
        {{ r.requestedBy ? `Requested by ${r.requestedBy.name}` : "Requested" }}<template v-if="r.requestedAt"> on {{ day(r.requestedAt) }}</template>
      </p>
      <p v-if="r.requestNote" class="border-l-2 border-line pl-2.5 text-sm text-ink-2">{{ r.requestNote }}</p>

      <div v-if="evidenceOf(r.id).length" class="mt-1 flex flex-col gap-3">
        <FindingEvidenceItem
          v-for="(e, i) in evidenceOf(r.id)"
          :key="e.id"
          :item="e"
          :can-edit="canRetest"
          :first="i === 0"
          :last="i === evidenceOf(r.id).length - 1"
          @changed="emit('changed')"
        />
      </div>
      <template v-if="canRetest && r.result !== 'cancelled'">
        <FindingEvidenceAdd v-if="adding === r.id" class="mt-1" :finding-id="findingId" :retest-id="r.id" kind="file" :allow-internal="true" @added="(adding = null), emit('changed')" @cancel="adding = null" />
        <TextButton v-else class="inline-flex items-center gap-1 self-start" @click="adding = r.id">
          <Icon name="paperclip" :size="12" />Add retest evidence
        </TextButton>
      </template>
    </li>
  </ol>
</template>
