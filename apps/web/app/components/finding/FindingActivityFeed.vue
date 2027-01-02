<script setup lang="ts">
import { NARRATIVE_FIELDS, REMEDIATION_META, SEVERITY_META, type RemediationStatus, type Severity } from "@flawtrail/core";
import { Icon, TextButton } from "@flawtrail/ui";
import type { ActivityItem } from "~/utils/finding-types";

// What happened to this finding, newest first, phrased for the finding
// itself ("approved it", "changed the status from open to in progress").

const props = defineProps<{ items: ActivityItem[]; limit?: number }>();
const all = ref(false);
const shown = computed(() => (all.value || !props.limit ? props.items : props.items.slice(0, props.limit)));

const FIELD: Record<string, string> = Object.fromEntries(NARRATIVE_FIELDS.map((f) => [f.key, f.label.toLowerCase()]));
// The sentences here are English still, so these are too.
const word = (s: unknown) => (typeof s === "string" ? (REMEDIATION_META[s as RemediationStatus]?.label ?? s).toLowerCase() : "");
const rated = (s: unknown) => SEVERITY_META[s as Severity]?.label ?? String(s);

function phrase(a: ActivityItem): string {
  const m = (a.metadata ?? {}) as Record<string, unknown>;
  switch (a.action) {
    case "created_finding":
      return m.import ? "imported the finding from a file" : m.inbox ? "accepted it from the inbox" : "created the finding";
    case "edited_finding": {
      if (Array.isArray(m.evidence)) return "changed evidence";
      const fields = Array.isArray(m.fields) ? (m.fields as string[]).map((k) => FIELD[k] ?? k.replace(/Id$/, "").toLowerCase()) : [];
      return fields.length ? `edited the ${fields.slice(0, 3).join(", ")}` : "edited the finding";
    }
    case "changed_severity":
      return m.from && m.to ? `changed the severity from ${rated(m.from)} to ${rated(m.to)}` : "changed the severity";
    case "submitted_finding":
      return "sent it to QA";
    case "approved_finding":
      return "approved it";
    case "requested_finding_changes":
      return "requested changes";
    case "reopened_finding":
      return "reopened it";
    case "accepted_triage":
      return "accepted it from triage";
    case "dismissed_finding":
      return "dismissed it";
    case "merged_finding":
      return m.inbox ? "added a report from the inbox to it" : "merged a duplicate into it";
    case "added_evidence":
      return m.retest ? "added retest evidence" : "added evidence";
    case "removed_evidence":
      return m.what ? `removed the evidence “${m.what}”` : "removed evidence";
    case "downloaded_evidence":
      return m.what ? `downloaded the evidence “${m.what}”` : "downloaded evidence";
    case "marked_picture":
      return "edited a picture";
    case "restored_finding_version":
      return m.version ? `restored version ${m.version}` : "restored an earlier version";
    case "agent_submitted_finding":
      return "submitted it";
    case "agent_added_evidence":
      return "attached evidence";
    case "imported_scan":
      return "imported it from a scan";
    case "released_finding":
      return "released it to the system owner";
    case "changed_remediation":
      return m.from && m.to && m.from !== m.to ? `changed the status from ${word(m.from)} to ${word(m.to)}` : m.ticket !== undefined ? "updated the ticket" : "updated the remediation status";
    case "assigned_finding":
      return [m.added && `assigned it to ${m.added}`, m.removed && `unassigned ${m.removed}`].filter(Boolean).join(" and ") || (m.to ? `assigned it to ${m.to}` : "changed the assignees");
    case "requested_retest":
      return "requested a retest";
    case "retest_passed":
      return "verified the fix";
    case "retest_failed":
      return "retested it and found it still open";
    case "accepted_risk":
      return m.until ? `accepted the risk until ${formatDate(String(m.until), { day: "numeric", month: "short", year: "numeric" })}` : "accepted the risk";
    case "risk_acceptance_expired":
      return "risk acceptance expired";
    case "marked_false_positive":
      return "marked it as a false positive";
    case "commented":
      return m.wasInternal ? "shared an internal comment with the owners and assignees" : m.visibility === "shared" ? "commented to the owners and assignees" : "commented";
    case "used_plugin":
      return m.used ? `used “${m.used}” from ${m.name}${m.askedBy ? `, requested by ${m.askedBy}` : ""}` : "used a plugin";
    case "changed_plugin_report":
      return `changed “${m.used}” from ${m.name}`;
    case "asked_plugin":
      return `asked for approval to use “${m.used}” from ${m.name}`;
    case "refused_plugin":
      return `declined a request from ${m.askedBy ?? "an agent"} to use “${m.used}” from ${m.name}`;
    case "cancelled_plugin":
      return `withdrew its request to use “${m.used}” from ${m.name}`;
    case "used_ai":
      return m.action === "suggest_facts" ? "used AI to suggest facts" : m.action === "read_advisory" ? "used AI to find affected assets" : "used the AI assistant";
    default:
      return a.label;
  }
}
</script>

<template>
  <div>
    <p v-if="!items.length" class="py-1 text-sm text-faint">No activity yet.</p>
    <ol v-else class="relative flex flex-col">
      <li v-for="a in shown" :key="a.id" class="relative flex gap-3 py-1.5 text-sm">
        <span class="relative z-10 mt-0.5 grid size-5 shrink-0 place-items-center rounded-full bg-bg text-muted">
          <Icon :name="a.actor?.kind === 'agent' ? 'bot' : a.icon" :size="13" />
        </span>
        <p class="min-w-0 flex-1 text-ink-2">
          <template v-if="a.actor"><span class="font-medium text-ink">{{ a.actor.name }}</span>{{ " " }}{{ phrase(a) }}</template>
          <template v-else>{{ phrase(a).charAt(0).toUpperCase() + phrase(a).slice(1) }}</template>
          <span v-if="a.app" class="text-xs text-faint"> with {{ a.app }}</span>
          <span v-else-if="a.viaToken" class="text-xs text-faint"> via the API</span>
        </p>
        <time class="shrink-0 text-xs text-faint" :datetime="a.createdAt" :title="fullDate(a.createdAt)">{{ timeAgo(a.createdAt) }}</time>
      </li>
      <span class="absolute bottom-3 left-[9.5px] top-3 w-px bg-line" aria-hidden="true" />
    </ol>
    <TextButton v-if="limit && items.length > limit" class="mt-1" @click="all = !all">
      {{ all ? "Show less" : `Show all ${items.length}` }}
    </TextButton>
  </div>
</template>
