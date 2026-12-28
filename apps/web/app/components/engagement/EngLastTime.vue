<script setup lang="ts">
// The findings of the test before that were still open when this one was
// planned. They stay where they are: here are links, and where they stand.
defineProps<{ last: NonNullable<EngagementDetail["lastTime"]> }>();
</script>

<template>
  <section aria-labelledby="ov-last">
    <h2 id="ov-last" class="text-sm font-semibold text-ink">Previous test</h2>
    <p class="mt-0.5 mb-2 text-xs text-muted">
      {{ last.locked ? "Tested in" : "Findings still open from" }} <NuxtLink v-if="last.id" :to="`/engagements/${last.id}`" class="text-accent hover:underline">{{ last.code }}</NuxtLink><template v-else>{{ last.code }}</template>, delivered {{ formatDate(last.deliveredAt!, { day: "numeric", month: "long", year: "numeric" }) }}.<template v-if="!last.locked"> Check these first.</template>
    </p>
    <p v-if="last.locked" class="text-sm text-muted">{{ last.code }} is locked, so its open findings aren't shown. Somebody with the passphrase can unlock it.</p>
    <ul v-else-if="last.findings.length" class="divide-y divide-line border-y border-line">
      <li v-for="f in last.findings" :key="f.id">
        <NuxtLink :to="`/findings/${f.id}`" class="group flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5 text-sm">
          <span class="w-16 shrink-0"><SeverityBadge :severity="f.severity" /></span>
          <span class="flex min-w-0 flex-1 basis-60 items-baseline gap-2">
            <RefTag :value="f.ref" class="shrink-0" /><span class="text-ink group-hover:underline [overflow-wrap:anywhere]">{{ f.title }}</span>
          </span>
          <RemediationBadge :status="f.status" />
        </NuxtLink>
      </li>
    </ul>
    <p v-else-if="!last.more" class="text-sm text-muted">No findings are still open.</p>
    <p v-if="last.more" class="mt-2 text-xs text-muted">{{ last.more === 1 ? "1 more finding is" : `${last.more} more findings are` }} in {{ last.code }}, which you don't have access to. Ask the engagement lead.</p>
  </section>
</template>
