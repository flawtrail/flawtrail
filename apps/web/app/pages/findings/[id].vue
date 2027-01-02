<script setup lang="ts">
import { NARRATIVE_FIELDS, type ThemeTokens } from "@flawtrail/core";
import { Button, Icon, Menu, Tabs, Tooltip } from "@flawtrail/ui";
import { onKeyStroke } from "@vueuse/core";
import type { ActivityItem, FindingDetail, FindingThread } from "~/utils/finding-types";

// A released finding, as its system owners and fixers see it: what is
// wrong and how to fix it, the deadline, the fix itself (who, ticket,
// status), retests, risk acceptance and the conversation with the testers.
// The testing team works on findings inside the engagement instead.

const route = useRoute();
const id = computed(() => String(route.params.id));
const { load: loadWorkspace } = useWorkspace();

const [finding, comments, reportTheme, assetList] = await Promise.all([
  useFetch<FindingDetail>(() => `/api/findings/${id.value}`, { key: `finding-${id.value}` }),
  useFetch<{ items: FindingThread[]; canComment: boolean }>(() => `/api/findings/${id.value}/threads`, { key: `finding-threads-${id.value}` }),
  useFetch<{ tokens: ThemeTokens | null }>(() => `/api/findings/${id.value}/theme`, { key: `finding-theme-${id.value}` }),
  useFetch<FindingAssetList>(() => `/api/findings/${id.value}/assets`, { key: `finding-assets-${id.value}` }),
  loadWorkspace(),
]);
const { data: theme } = canFail(reportTheme);
const { data: assets, refresh: refreshAssets } = canFail(assetList);
// An old link to something that is locked away leads to what is left of it.
const away = finding.error.value?.statusCode === 423 ? (finding.error.value.data as { data?: { engagement?: { id: string } } } | undefined)?.data?.engagement : undefined;
if (away) await navigateTo(`/engagements/${away.id}`, { replace: true });
const { data, refresh } = (away ? canFail : mustLoad)(finding);
const { data: threadData, refresh: refreshThreads } = (away ? canFail : mustLoad)(comments);
const f = computed(() => data.value!);
if (data.value?.access.view === "full") await navigateTo(`/engagements/${f.value.engagement.id}/findings/${f.value.id}`, { replace: true });
useHead(() => ({ title: `${data.value?.fullRef ?? ""} ${data.value?.title ?? ""}`.trim() }));
useFindingIcon(() => data.value?.status);

const threads = computed(() => threadData.value?.items ?? []);
const { data: activityData, refresh: refreshActivity } = useLazyFetch<{ items: ActivityItem[] }>(() => `/api/findings/${id.value}/activity`, { key: `finding-activity-${id.value}`, server: false });
const tab = ref<"discussion" | "activity">("discussion");

async function reload() {
  await Promise.all([refresh(), refreshThreads(), refreshActivity()]);
}

const { plugins, views: pluginViews } = usePlugins();
const pluginButtons = computed(() => (f.value.plugins ? pluginMenu(plugins.value, "finding", { findingId: f.value.id }, { can: (a) => a.who === "view" || (a.who === "remediate" && f.value.access.canRemediate), done: reload }) : []));

const go = (n: { id: string } | null) => n && navigateTo(`/findings/${n.id}`);
onKeyStroke(true, (e) => {
  if (keyTaken(e)) return;
  if (e.key === "[" && f.value.prev) void go(f.value.prev);
  else if (e.key === "]" && f.value.next) void go(f.value.next);
});
const lang = computed(() => f.value.engagement.language);
</script>

<template>
  <PageBody v-if="data && f.access.view !== 'full'" width="xl">
    <nav class="flex items-center gap-1.5 text-xs text-muted" aria-label="Breadcrumb">
      <NuxtLink to="/findings" class="hover:text-ink">Findings</NuxtLink>
      <Icon name="chevron-right" :size="12" class="text-faint" />
      <RefTag :value="f.fullRef" muted />
      <span class="flex-1" />
      <Tooltip content="Previous finding" shortcut="[">
        <Button variant="ghost" size="xs" square icon="chevron-up" :disabled="!f.prev" aria-label="Previous finding" @click="go(f.prev)" />
      </Tooltip>
      <Tooltip content="Next finding" shortcut="]">
        <Button variant="ghost" size="xs" square icon="chevron-down" :disabled="!f.next" aria-label="Next finding" @click="go(f.next)" />
      </Tooltip>
      <Menu v-if="pluginButtons.length" :items="pluginButtons" placement="bottom-end" width="w-60">
        <Button variant="ghost" size="xs" square icon="ellipsis" aria-label="More actions" />
      </Menu>
    </nav>

    <header class="mt-3 pb-6">
      <div class="flex flex-wrap items-center gap-2">
        <SeverityBadge :severity="f.severity" variant="solid" :score="f.cvss?.score ?? null" />
        <RemediationBadge :status="f.status" />
        <DueDate :due-at="f.dueAt" :status="f.status" />
      </div>
      <h1 class="mt-2 max-w-4xl text-[1.375rem] font-semibold leading-[1.3] tracking-[-0.015em] text-ink [overflow-wrap:anywhere]">{{ f.title }}</h1>
      <p class="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted">
        <span v-if="f.system" class="inline-flex items-center gap-1.5"><Icon name="server" :size="14" />{{ f.system.name }}</span>
        <NuxtLink :to="`/engagements/${f.engagement.id}`" class="inline-flex items-center gap-1.5 hover:text-ink">
          <Icon name="shield" :size="14" />Found in {{ f.engagement.title }}
          <RefTag :value="f.engagement.code" muted />
        </NuxtLink>
        <span v-if="f.releasedAt" class="inline-flex items-center gap-1.5"><Icon name="send-to-back" :size="14" />Released {{ formatDate(f.releasedAt, { day: "numeric", month: "long", year: "numeric" }) }}</span>
      </p>
    </header>

    <!-- On a phone, how it stands and what to do about it come before the whole description. -->
    <div class="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem] lg:grid-rows-[auto_1fr] xl:gap-x-10">
      <aside class="flex min-w-0 flex-col gap-2 max-lg:border-b max-lg:border-line max-lg:pb-6 lg:col-start-2" aria-label="Remediation">
        <h2 class="text-[0.8125rem] font-semibold text-ink">Remediation</h2>
        <FindingRemediationPanel :finding="f" @changed="reload" />
      </aside>

      <div class="flex min-w-0 flex-col gap-7 lg:col-start-1 lg:row-span-2 lg:row-start-1">
        <FindingNarrativeField v-for="nf in NARRATIVE_FIELDS" :key="nf.key" :field="nf" :doc="f[nf.key]" :lang="lang" :theme="theme?.tokens" empty-text="Not filled in." />
        <FindingEvidenceSection :finding-id="f.id" :evidence="f.evidence" :can-edit="false" :can-see-internal="false" />

        <section class="mt-3">
          <Tabs
            v-model="tab"
            list-class="px-0!"
            aria-label="About this finding"
            :tabs="[
              { label: 'Discussion', value: 'discussion', count: inOneLine(threads.filter((t) => !t.resolved)).length },
              { label: 'Activity', value: 'activity' },
            ]"
          />
          <div class="pt-4">
            <FindingDiscussion
              v-if="tab === 'discussion'"
              :finding-id="f.id"
              :threads="threads"
              :can-see-internal="false"
              :can-comment="f.access.canComment"
              :released="true"
              owner-view
              @changed="() => { refreshThreads(); refreshActivity(); }"
            />
            <FindingActivityFeed v-else :items="activityData?.items ?? []" :limit="30" />
          </div>
        </section>
      </div>

      <aside class="min-w-0 border-t border-line lg:col-start-2" aria-label="Details">
        <FindingFacts :finding="f" :editable="false" />
        <FindingAssets :finding-id="f.id" :assets="assets ?? null" @changed="refreshAssets" />
        <template v-if="f.plugins">
          <PluginPanels at="finding" :place="{ findingId: f.id }" :full="false" @changed="reload" />
          <section v-for="v in pluginViews('finding', false)" :key="`${v.plugin.id}/${v.view.id}`" class="border-t border-line py-4">
            <h2 class="mb-2 text-[0.8125rem] font-semibold text-ink">{{ v.view.title }}</h2>
            <PluginView :plugin="v.plugin" :view="v.view" :place="{ findingId: f.id }" fit />
          </section>
        </template>
      </aside>
    </div>
  </PageBody>
</template>
