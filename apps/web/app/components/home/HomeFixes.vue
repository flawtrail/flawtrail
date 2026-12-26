<script setup lang="ts">
import { Tooltip } from "@flawtrail/ui";

// How long fixes take, as a share of the time there is for them. The deadline
// stands in the same place for every severity, so a bar that crosses the line
// is late, whether that took nine days or ninety.
const props = defineProps<{ data: WidgetOf<"fixes"> }>();
/** The end of a bar that took this much longer than it should. */
const LONGEST = 1.5;
const rows = computed(() => props.data.filter((r) => r.fixed || r.deadline).map((r) => ({ ...r, share: r.days !== null && r.deadline ? r.days / r.deadline : null })));
const days = (n: number) => n.toLocaleString("en-GB", { maximumFractionDigits: n < 10 ? 1 : 0 });
const said = (r: (typeof rows.value)[number]) => (r.days === null ? "None fixed" : r.deadline ? `${days(r.days)} of ${plural(r.deadline, "day")}` : `${days(r.days)} days`);
</script>

<template>
  <HomeCard title="Time to fix" about="The median from release to a fix that held, over the last 12 months." to="/insights#h-sla" link="Insights">
    <ul v-if="rows.length" class="flex flex-col gap-1 px-5 pb-5">
      <li class="grid grid-cols-[5rem_minmax(0,1fr)_6.5rem] gap-3 text-2xs text-muted" aria-hidden="true">
        <span class="relative col-start-2 h-4"><span class="absolute -translate-x-1/2" :style="{ left: `${100 / LONGEST}%` }">Deadline</span></span>
      </li>
      <li v-for="r in rows" :key="r.severity">
        <Tooltip :content="r.fixed ? `${plural(r.fixed, 'finding')} fixed. Half of them took ${days(r.days!)} days or less.` : 'Nothing of this severity was fixed in the last 12 months.'" placement="top">
          <div tabindex="0" class="grid grid-cols-[5rem_minmax(0,1fr)_6.5rem] items-center gap-3 rounded-xs py-1.5 outline-none hover:bg-hover focus-visible:ring-2 focus-visible:ring-accent/40">
            <SeverityBadge :severity="r.severity" variant="dot" />
            <span class="relative h-2.5 rounded-full bg-sunken">
              <span v-if="r.share !== null" :class="['absolute inset-y-0 left-0 min-w-1 rounded-full', r.share > 1 ? 'bg-danger' : 'bg-accent']" :style="{ width: `${(Math.min(r.share, LONGEST) / LONGEST) * 100}%` }" />
              <span v-if="r.deadline" class="absolute -inset-y-1 w-0.5 -translate-x-1/2 bg-ink" :style="{ left: `${100 / LONGEST}%` }" />
            </span>
            <span :class="['text-right text-xs tabular-nums', r.share === null ? 'text-muted' : r.share > 1 ? 'font-semibold text-danger' : 'text-ink-2']">{{ said(r) }}</span>
          </div>
        </Tooltip>
      </li>
    </ul>
    <p v-else class="border-t border-line p-5 text-sm text-muted">Nothing was fixed in the last 12 months.</p>
  </HomeCard>
</template>
