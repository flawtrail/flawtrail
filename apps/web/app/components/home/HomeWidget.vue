<script setup lang="ts">
import { WIDGETS, isPluginWidget, type WidgetId } from "@flawtrail/core";
import { LoadingText } from "@flawtrail/ui";

// One widget of the home page, by its name. One that was only just added has
// nothing to show yet.
defineProps<{ id: WidgetId; data: HomeData }>();
const emit = defineEmits<{ note: [note: string] }>();
</script>

<template>
  <PluginWidget v-if="isPluginWidget(id)" :id="id" />
  <HomeCard v-else-if="data[id] === undefined" :title="WIDGETS[id].label"><LoadingText class="px-5 pb-5" /></HomeCard>
  <HomeQueue v-else-if="id === 'queue'" v-bind="data.queue!" />
  <HomeAgents v-else-if="id === 'agents'" :data="data.agents!" />
  <HomeInbox v-else-if="id === 'inbox'" :data="data.inbox!" />
  <HomeFindings v-else-if="id === 'retests'" title="Retests waiting" :about="data.retests!.total ? `${plural(data.retests!.total, 'fix', 'fixes')} to try again.` : undefined" to="/retests" :items="data.retests!.items" meta="due" empty="Nobody has asked for a retest." />
  <HomeAsked v-else-if="id === 'asked'" :data="data.asked!" />
  <HomeNumbers v-else-if="id === 'numbers'" :data="data.numbers!" />
  <HomeFindings v-else-if="id === 'deadlines'" title="Open findings by deadline" to="/findings?sort=due" :items="data.deadlines!" meta="due" empty="No open findings on your systems. New findings appear here when a report is delivered." />
  <HomeFindings v-else-if="id === 'released'" title="Released to you in the last 14 days" :items="data.released!" meta="released" />
  <HomeFindings v-else-if="id === 'expiring'" title="Risk acceptances ending soon" about="Renew the acceptance or plan the fix before it ends. The finding reopens when it does." :items="data.expiring!" meta="risk" />
  <HomeSystems v-else-if="id === 'systems'" :data="data.systems!" />
  <HomePosture v-else-if="id === 'posture'" v-bind="data.posture!" />
  <HomeFindings
    v-else-if="id === 'due'"
    title="Overdue and due soon"
    :about="data.due!.items.length ? `${data.due!.overdue} overdue, ${data.due!.soon} due within 14 days.` : undefined"
    to="/findings?status=open&sort=due"
    :items="data.due!.items"
    meta="due"
    empty="Nothing is overdue, and nothing is due in the next 14 days."
  />
  <HomeMonths v-else-if="id === 'months'" :data="data.months!" />
  <HomeFixes v-else-if="id === 'fixes'" :data="data.fixes!" />
  <HomeWorst v-else-if="id === 'worst'" :data="data.worst!" />
  <HomeFindings
    v-else-if="id === 'risks'"
    title="Accepted risks"
    :about="data.risks!.active ? `${plural(data.risks!.active, 'risk')} accepted now.${data.risks!.items.length ? ' These end within 90 days, and the finding reopens then.' : ''}` : undefined"
    to="/findings?scope=accepted"
    :items="data.risks!.items"
    meta="risk"
    empty="No acceptance ends in the next 90 days."
  />
  <HomeEngagements v-else-if="id === 'engagements'" :data="data.engagements!" />
  <HomeWeeks v-else-if="id === 'weeks'" :data="data.weeks!" />
  <HomeWorkload v-else-if="id === 'workload'" :data="data.workload!" />
  <HomeAway v-else-if="id === 'away'" :data="data.away!" />
  <HomeReports v-else-if="id === 'reports'" :data="data.reports!" />
  <HomeActivity v-else-if="id === 'activity'" :items="data.activity!" />
  <HomeNote v-else-if="id === 'note'" :data="data.note!" @write="emit('note', $event)" />
</template>
