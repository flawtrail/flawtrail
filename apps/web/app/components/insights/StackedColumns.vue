<script setup lang="ts">
import { onKeyStroke, useResizeObserver } from "@vueuse/core";

// Stacked columns over time on one axis. The first series sits on the
// baseline. Each period is one hover and focus target whose tooltip lists
// every series; a table view shows the same numbers without a pointer.
// Series marked tableOnly are counted in the table but not drawn.

const props = withDefaults(
  defineProps<{
    title: string;
    data: { label: string; full: string; values: number[] }[];
    series: { name: string; color: string; tableOnly?: boolean }[];
    height?: number;
    unit?: [string, string];
  }>(),
  { height: 220, unit: () => ["finding", "findings"] },
);

const root = ref<HTMLElement | null>(null);
const width = ref(640);
useResizeObserver(root, (e) => (width.value = Math.max(260, e[0]!.contentRect.width)));

const drawn = computed(() => props.series.map((s, i) => ({ ...s, i })).filter((s) => !s.tableOnly));
const totals = computed(() => props.data.map((d) => drawn.value.reduce((n, s) => n + (d.values[s.i] ?? 0), 0)));

// Whole-number ticks: these are counts.
const scale = computed(() => {
  const max = Math.max(1, ...totals.value);
  const raw = max / 4;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const norm = raw / mag;
  const step = Math.max(1, (norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 5 ? 5 : 10) * mag);
  const top = Math.ceil(max / step) * step;
  const ticks: number[] = [];
  for (let v = 0; v <= top; v += step) ticks.push(v);
  return { max: top, ticks };
});

const M = { top: 10, right: 4, bottom: 26, left: 30 };
const plotW = computed(() => width.value - M.left - M.right);
const plotH = computed(() => props.height - M.top - M.bottom);
const y = (v: number) => M.top + plotH.value - (v / scale.value.max) * plotH.value;
const band = computed(() => plotW.value / Math.max(1, props.data.length));
const barW = computed(() => Math.max(4, Math.min(24, band.value * 0.6)));
const barX = (i: number) => M.left + i * band.value + (band.value - barW.value) / 2;
const labelEvery = computed(() => Math.max(1, Math.ceil((props.data.length * 44) / plotW.value)));

const GAP = 2;
/** The drawn pieces of one column: square segments with a 2px surface gap, the top one rounded. */
function segments(d: { values: number[] }) {
  const out: { d: string; color: string; key: string }[] = [];
  const parts = drawn.value.map((s) => ({ v: d.values[s.i] ?? 0, color: s.color, key: s.name })).filter((p) => p.v > 0);
  let cum = 0;
  parts.forEach((p, n) => {
    const base = y(cum) - (n > 0 ? GAP : 0);
    cum += p.v;
    const top = y(cum);
    if (base - top < 0.5) return;
    out.push({ d: n === parts.length - 1 ? rounded(top, base) : `M0,${base}V${top}H${barW.value}V${base}Z`, color: p.color, key: p.key });
  });
  return out;
}
function rounded(top: number, base: number) {
  const w = barW.value;
  const r = Math.min(4, base - top, w / 2);
  return `M0,${base}V${top + r}Q0,${top} ${r},${top}H${w - r}Q${w},${top} ${w},${top + r}V${base}Z`;
}

const active = ref<number | null>(null);
onKeyStroke("Escape", () => (active.value = null));
const tip = computed(() => {
  if (active.value === null) return null;
  const d = props.data[active.value];
  if (!d) return null;
  const right = M.left + (active.value + 1) * band.value + 6;
  const left = right + 180 > width.value ? M.left + active.value * band.value - 186 : right;
  return { d, total: totals.value[active.value] ?? 0, left: Math.max(0, left) };
});
const showTable = ref(false);
const describe = (d: { full: string; values: number[] }) => `${d.full}: ${props.series.map((s, i) => `${d.values[i] ?? 0} ${s.name.toLowerCase()}`).join(", ")}`;
const summary = computed(() => `${props.title}. ${props.data.map(describe).join("; ")}`);
</script>

<template>
  <figure class="m-0">
    <figcaption class="mb-3 flex flex-wrap items-center gap-x-4 gap-y-1.5">
      <h2 class="sk-card-title w-full sm:mr-auto sm:w-auto">{{ title }}</h2>
      <span v-for="s in drawn" :key="s.name" class="flex items-center gap-1.5 text-xs text-ink-2">
        <span class="size-2.5 rounded-[2px]" :style="{ background: s.color }" aria-hidden="true" />{{ s.name }}
      </span>
      <Button size="xs" variant="ghost" :icon="showTable ? 'chart-column' : 'table'" :aria-pressed="showTable" @click="showTable = !showTable">{{ showTable ? "Chart" : "Table" }}</Button>
    </figcaption>

    <div v-show="!showTable" ref="root" class="relative" @pointerleave="active = null">
      <svg :width="width" :height="height" role="group" :aria-label="summary" class="block overflow-visible">
        <g aria-hidden="true">
          <line v-for="t in scale.ticks" :key="`g${t}`" :x1="M.left" :x2="width - M.right" :y1="y(t)" :y2="y(t)" :stroke="t === 0 ? 'var(--sk-line-strong)' : 'var(--sk-line)'" stroke-width="1" shape-rendering="crispEdges" />
          <text v-for="t in scale.ticks" :key="`t${t}`" :x="M.left - 8" :y="y(t)" dy="0.32em" text-anchor="end" class="fill-[var(--sk-muted)] text-[0.6875rem] tabular-nums">{{ t.toLocaleString("en-GB") }}</text>
        </g>
        <g v-for="(d, i) in data" :key="d.full">
          <rect
            :x="M.left + i * band"
            :y="M.top"
            :width="band"
            :height="plotH"
            :fill="active === i ? 'var(--sk-hover)' : 'transparent'"
            tabindex="0"
            role="img"
            class="outline-none focus-visible:stroke-[var(--sk-accent)] focus-visible:stroke-2"
            :aria-label="`${describe(d)}; ${totals[i]} in all`"
            @pointerenter="active = i"
            @focus="active = i"
            @blur="active = null"
          />
          <g :transform="`translate(${barX(i)},0)`" class="pointer-events-none">
            <path v-for="s in segments(d)" :key="s.key" :d="s.d" :fill="s.color" />
          </g>
          <text v-if="i % labelEvery === 0" :x="M.left + (i + 0.5) * band" :y="height - 8" text-anchor="middle" class="pointer-events-none fill-[var(--sk-muted)] text-[0.6875rem]" aria-hidden="true">{{ d.label }}</text>
        </g>
      </svg>
      <!-- It can be pointed at, for those who enlarge the screen to read it. -->
      <div v-if="tip" class="absolute top-2 z-10 w-[11.25rem] rounded-sm border border-line bg-panel px-2.5 py-2 shadow-[0_8px_24px_-12px_rgb(0_0_0/0.35)]" :style="{ left: `${tip.left}px` }">
        <p class="mb-1 flex items-baseline justify-between gap-2 text-xs whitespace-nowrap text-muted">
          {{ tip.d.full }}<strong class="font-semibold tabular-nums text-ink">{{ tip.total }}</strong>
        </p>
        <p v-for="s in [...drawn].reverse()" :key="s.name" class="flex items-center gap-2 text-xs whitespace-nowrap">
          <span class="h-0.5 w-3 rounded-full" :style="{ background: s.color }" />
          <strong class="w-5 font-semibold tabular-nums text-ink">{{ tip.d.values[s.i] ?? 0 }}</strong>
          <span class="text-muted">{{ s.name.toLowerCase() }}</span>
        </p>
      </div>
    </div>

    <div v-if="showTable" class="@container overflow-x-auto">
      <table :aria-label="title" class="sk-table @max-xl:[&_:is(th,td)]:px-1 @max-xl:[&_td]:text-xs">
        <thead>
          <tr>
            <th>Period</th>
            <th v-for="s in series" :key="s.name" class="text-right">
              <span class="@max-xl:sr-only">{{ s.name }}</span>
              <span class="inline-block border-b-2 text-center @xl:hidden" :style="{ borderColor: s.color }" :title="s.name" aria-hidden="true">{{ s.name[0] }}</span>
            </th>
            <th class="text-right">All</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="d in data" :key="d.full">
            <td class="text-ink-2">{{ d.full }}</td>
            <td v-for="(s, j) in series" :key="s.name" :class="['text-right tabular-nums', d.values[j] ? 'text-ink' : 'text-faint']">{{ d.values[j] ?? 0 }}</td>
            <td class="text-right font-medium tabular-nums text-ink">{{ d.values.reduce((a, b) => a + b, 0) }}</td>
          </tr>
        </tbody>
      </table>
      <p class="mt-2 text-xs text-muted @xl:hidden">{{ series.map((s) => s.name[0] + " = " + s.name).join(" · ") }}</p>
      <p class="mt-2 text-xs text-muted">{{ plural(data.reduce((n, d) => n + d.values.reduce((a, b) => a + b, 0), 0), unit[0], unit[1]) }} in total.</p>
    </div>
  </figure>
</template>
