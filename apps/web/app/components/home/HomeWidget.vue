<script setup lang="ts">
import { isPluginWidget, type WidgetId } from "@flawtrail/core";
import { LoadingText } from "@flawtrail/ui";

// One widget of the home page, by its name. One that was only just added has
// nothing to show yet.
defineProps<{ id: WidgetId; data: HomeData }>();
const emit = defineEmits<{ note: [note: string] }>();
</script>

<template>
  <PluginWidget v-if="isPluginWidget(id)" :id="id" />
  <HomeCard v-else-if="data[id] === undefined" :title="$t(`home.widgets.${id}.label`)"><LoadingText class="px-5 pb-5" /></HomeCard>
  <HomeQueue v-else-if="id === 'queue'" v-bind="data.queue!" />
  <HomeAgents v-else-if="id === 'agents'" :data="data.agents!" />
  <HomeInbox v-else-if="id === 'inbox'" :data="data.inbox!" />
  <HomeFindings v-else-if="id === 'retests'" :title="$t('home.widgets.retests.label')" :about="data.retests!.total ? $t('home.retests.waiting', { count: data.retests!.total }) : undefined" to="/retests" :items="data.retests!.items" meta="due" :empty="$t('home.retests.empty')" />
  <HomeAsked v-else-if="id === 'asked'" :data="data.asked!" />
  <HomeNumbers v-else-if="id === 'numbers'" :data="data.numbers!" />
  <HomeFindings v-else-if="id === 'deadlines'" :title="$t('home.deadlines.title')" to="/findings?sort=due" :items="data.deadlines!" meta="due" :empty="$t('home.deadlines.empty')" />
  <HomeFindings v-else-if="id === 'released'" :title="$t('home.released.title')" :items="data.released!" meta="released" />
  <HomeFindings v-else-if="id === 'expiring'" :title="$t('home.expiring.title')" :about="$t('home.expiring.about')" :items="data.expiring!" meta="risk" />
  <HomeSystems v-else-if="id === 'systems'" :data="data.systems!" />
  <HomePosture v-else-if="id === 'posture'" v-bind="data.posture!" />
  <HomeFindings
    v-else-if="id === 'due'"
    :title="$t('home.widgets.due.label')"
    :about="data.due!.items.length ? $t('home.due.counts', { overdue: data.due!.overdue, soon: data.due!.soon }) : undefined"
    to="/findings?status=open&sort=due"
    :items="data.due!.items"
    meta="due"
    :empty="$t('home.due.empty')"
  />
  <HomeMonths v-else-if="id === 'months'" :data="data.months!" />
  <HomeFixes v-else-if="id === 'fixes'" :data="data.fixes!" />
  <HomeWorst v-else-if="id === 'worst'" :data="data.worst!" />
  <HomeFindings
    v-else-if="id === 'risks'"
    :title="$t('home.widgets.risks.label')"
    :about="data.risks!.active ? $t(data.risks!.items.length ? 'home.risks.ending' : 'home.risks.active', { count: data.risks!.active }) : undefined"
    to="/findings?scope=accepted"
    :items="data.risks!.items"
    meta="risk"
    :empty="$t('home.risks.empty')"
  />
  <HomeEngagements v-else-if="id === 'engagements'" :data="data.engagements!" />
  <HomeWeeks v-else-if="id === 'weeks'" :data="data.weeks!" />
  <HomeWorkload v-else-if="id === 'workload'" :data="data.workload!" />
  <HomeAway v-else-if="id === 'away'" :data="data.away!" />
  <HomeReports v-else-if="id === 'reports'" :data="data.reports!" />
  <HomeAssetChanges v-else-if="id === 'assetChanges'" :data="data.assetChanges!" />
  <HomeNewAssets v-else-if="id === 'newAssets'" :data="data.newAssets!" />
  <HomeExposed v-else-if="id === 'exposed'" :data="data.exposed!" />
  <HomeCertificates v-else-if="id === 'certificates'" :data="data.certificates!" />
  <HomeAssetReview v-else-if="id === 'assetReview'" :data="data.assetReview!" />
  <HomeActivity v-else-if="id === 'activity'" :items="data.activity!" />
  <HomeNote v-else-if="id === 'note'" :data="data.note!" @write="emit('note', $event)" />
</template>
