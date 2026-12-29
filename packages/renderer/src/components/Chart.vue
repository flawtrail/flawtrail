<script setup lang="ts">
import { computed } from "vue";
import type { RenderContext } from "../context";
import { fmtCompact, fmtNumber, niceTicks, paletteColor } from "./util";
import { arcPath } from "../custom/draw";
import { chartView, gaugeView } from "./views";

// SVG charts that print crisply: column, bar, line, donut and gauge. One coordinate
// unit ≈ one CSS px at full content width, so type sizes stay consistent.

const props = defineProps<{ values: Record<string, unknown>; ctx: RenderContext; inline?: boolean }>();

const W = 640;
const view = computed(() => chartView(props.values));
const type = computed(() => view.value.type);
const data = computed(() => view.value.data);
const hasB = computed(() => view.value.hasB);
const seriesNames = computed(() => view.value.seriesNames);
const showValues = computed(() => view.value.showValues);
const unit = computed(() => view.value.unit);
const H = computed(() => Math.round(view.value.height * 3.86));
const lang = computed(() => props.ctx.lang);
const f = (n: number | null) => (n === null ? "" : fmtNumber(n, lang.value) + (unit.value && unit.value.length <= 2 ? unit.value : ""));

// --- axes for column / line ---
const scale = computed(() => {
  const vals = data.value.flatMap((d) => [d.a, hasB.value ? d.b : null]).filter((v): v is number => v !== null);
  const min = Math.min(0, ...vals);
  const max = Math.max(0, ...vals);
  return niceTicks(min, max, 4);
});
const pad = computed(() => {
  const longest = Math.max(...scale.value.ticks.map((t) => fmtCompact(t, lang.value).length), 1);
  return { l: 10 + longest * 6.2, r: 6, t: showValues.value ? 16 : 8, b: 22 };
});
const plot = computed(() => ({ x: pad.value.l, y: pad.value.t, w: W - pad.value.l - pad.value.r, h: H.value - pad.value.t - pad.value.b }));
const y = (v: number) => plot.value.y + plot.value.h - ((v - scale.value.min) / (scale.value.max - scale.value.min || 1)) * plot.value.h;

const columns = computed(() => {
  const n = Math.max(data.value.length, 1);
  const sc = hasB.value ? 2 : 1;
  const gw = plot.value.w / n;
  const gap = sc > 1 ? 3 : 0;
  const bw = Math.min((gw * 0.62 - gap * (sc - 1)) / sc, 46);
  return data.value.map((d, i) => {
    const gx = plot.value.x + i * gw;
    const start = gx + (gw - (bw * sc + gap * (sc - 1))) / 2;
    const bars = [d.a, hasB.value ? d.b : null]
      .slice(0, sc)
      .map((v, s) => {
        if (v === null) return null;
        const y0 = y(0);
        const yv = y(v);
        return { x: start + s * (bw + gap), y: Math.min(y0, yv), h: Math.max(Math.abs(y0 - yv), 0.5), v, s, top: v >= 0 ? yv : yv + 0 };
      })
      .filter(Boolean) as { x: number; y: number; h: number; v: number; s: number; top: number }[];
    return { label: d.label, cx: gx + gw / 2, bars, bw };
  });
});

const lines = computed(() => {
  const n = data.value.length;
  const xs = (i: number) => (n <= 1 ? plot.value.x + plot.value.w / 2 : plot.value.x + 8 + (i * (plot.value.w - 16)) / (n - 1));
  const series = [0, 1].slice(0, hasB.value ? 2 : 1).map((s) => {
    const pts = data.value.map((d, i) => ({ x: xs(i), v: s === 0 ? d.a : d.b })).filter((p) => p.v !== null) as { x: number; v: number }[];
    return { s, pts: pts.map((p) => ({ ...p, y: y(p.v) })), d: pts.map((p, i) => `${i ? "L" : "M"}${p.x.toFixed(1)},${y(p.v).toFixed(1)}`).join(" ") };
  });
  return { series, labels: data.value.map((d, i) => ({ x: xs(i), label: d.label })) };
});

// --- horizontal bars ---
const barRows = computed(() => {
  const vals = data.value.map((d) => d.a ?? 0);
  const max = Math.max(...vals, 0) || 1;
  const labelW = Math.min(Math.max(...data.value.map((d) => d.label.length), 4) * 6.4 + 10, W * 0.38);
  const valueW = 52;
  const rowH = 22;
  return {
    labelW,
    rowH,
    height: data.value.length * rowH + 4,
    items: data.value.map((d, i) => ({ label: d.label, v: d.a ?? 0, y: i * rowH + 2, w: Math.max(((d.a ?? 0) / max) * (W - labelW - valueW - 8), 1) })),
  };
});

// --- donut ---
const donut = computed(() => {
  const items = data.value.filter((d) => (d.a ?? 0) > 0);
  const total = items.reduce((a, d) => a + (d.a ?? 0), 0) || 1;
  const size = Math.min(H.value, 220);
  const r = size / 2 - 4;
  const inner = r * 0.62;
  const cx = size / 2 + 2;
  const cy = size / 2;
  let angle = -Math.PI / 2;
  const segs = items.map((d, i) => {
    const frac = (d.a ?? 0) / total;
    const a0 = angle;
    const a1 = angle + frac * Math.PI * 2;
    angle = a1;
    const large = a1 - a0 > Math.PI ? 1 : 0;
    const p = (a: number, rad: number) => `${(cx + Math.cos(a) * rad).toFixed(2)},${(cy + Math.sin(a) * rad).toFixed(2)}`;
    const full = frac >= 0.9999;
    const path = full
      ? `M${cx - r},${cy} a${r},${r} 0 1,0 ${r * 2},0 a${r},${r} 0 1,0 ${-r * 2},0 M${cx - inner},${cy} a${inner},${inner} 0 1,1 ${inner * 2},0 a${inner},${inner} 0 1,1 ${-inner * 2},0`
      : `M${p(a0, r)} A${r},${r} 0 ${large} 1 ${p(a1, r)} L${p(a1, inner)} A${inner},${inner} 0 ${large} 0 ${p(a0, inner)} Z`;
    return { path, color: paletteColor(i), label: d.label, v: d.a ?? 0, pct: frac * 100 };
  });
  return { segs, size, cx, cy, total };
});

// --- gauge: the first row, on half a ring ---
const gauge = computed(() => {
  const { value, share, max, label } = gaugeView(view.value);
  const r = Math.min(H.value - 24, 200);
  const ring = (to: number) => arcPath(r + 2, r + 2, r, -0.25, to / 2 - 0.25, r * 0.7);
  return { r, label, value, max, track: ring(1), filled: ring(share) };
});
</script>

<template>
  <figure class="sk-c-chart" :data-type="type">
    <figcaption v-if="view.title" class="sk-c-chart-title">{{ view.title }}<span v-if="unit && unit.length > 2" class="sk-c-chart-unit">{{ unit }}</span></figcaption>
    <div v-if="hasB && type !== 'donut' && type !== 'bar' && type !== 'gauge'" class="sk-c-legend">
      <span v-for="(name, s) in seriesNames" :key="s"><i :style="{ background: paletteColor(s) }" />{{ name || `Series ${s + 1}` }}</span>
    </div>
    <p v-if="!data.length" class="sk-c-empty">{{ ctx.t("noData") }}</p>

    <svg v-else-if="type === 'column' || type === 'line'" :viewBox="`0 0 ${W} ${H}`" class="sk-c-svg" role="img" :aria-label="view.title || 'Chart'">
      <g class="sk-c-grid">
        <g v-for="t in scale.ticks" :key="t">
          <line :x1="plot.x" :x2="plot.x + plot.w" :y1="y(t)" :y2="y(t)" :class="t === 0 ? 'sk-c-zero' : ''" />
          <text :x="plot.x - 8" :y="y(t) + 3.5" text-anchor="end" class="sk-c-axis">{{ fmtCompact(t, lang) }}</text>
        </g>
      </g>
      <template v-if="type === 'column'">
        <g v-for="(c, i) in columns" :key="i">
          <rect v-for="b in c.bars" :key="b.s" :x="b.x" :y="b.y" :width="c.bw" :height="b.h" :fill="paletteColor(b.s)" />
          <template v-if="showValues">
            <text v-for="b in c.bars" :key="`v${b.s}`" :x="b.x + c.bw / 2" :y="b.v >= 0 ? b.y - 4 : b.y + b.h + 11" text-anchor="middle" class="sk-c-val">{{ f(b.v) }}</text>
          </template>
          <text :x="c.cx" :y="H - 6" text-anchor="middle" class="sk-c-axis sk-c-cat">{{ c.label }}</text>
        </g>
      </template>
      <template v-else>
        <g v-for="s in lines.series" :key="s.s">
          <path :d="s.d" fill="none" :stroke="paletteColor(s.s)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" />
          <circle v-for="(p, i) in s.pts" :key="i" :cx="p.x" :cy="p.y" r="3" :fill="paletteColor(s.s)" stroke="var(--d-bg)" stroke-width="1.5" />
          <template v-if="showValues">
            <text v-for="(p, i) in s.pts" :key="`v${i}`" :x="p.x" :y="p.y - 8" text-anchor="middle" class="sk-c-val">{{ f(p.v) }}</text>
          </template>
        </g>
        <text v-for="(l, i) in lines.labels" :key="i" :x="l.x" :y="H - 6" text-anchor="middle" class="sk-c-axis sk-c-cat">{{ l.label }}</text>
      </template>
    </svg>

    <svg v-else-if="type === 'bar'" :viewBox="`0 0 ${W} ${barRows.height}`" class="sk-c-svg" role="img" :aria-label="view.title || 'Chart'">
      <g v-for="(r, i) in barRows.items" :key="i">
        <text :x="barRows.labelW - 10" :y="r.y + barRows.rowH / 2 + 3.5" text-anchor="end" class="sk-c-label">{{ r.label }}</text>
        <rect :x="barRows.labelW" :y="r.y + 4" :width="r.w" :height="barRows.rowH - 9" :fill="paletteColor(0)" />
        <text v-if="showValues" :x="barRows.labelW + r.w + 6" :y="r.y + barRows.rowH / 2 + 3.5" class="sk-c-val">{{ f(r.v) }}</text>
      </g>
    </svg>

    <svg v-else-if="type === 'gauge'" :viewBox="`0 0 ${gauge.r * 2 + 4} ${gauge.r + 22}`" class="sk-c-svg sk-c-gauge" :style="{ width: `${(gauge.r * 2 + 4) / 3.86}mm` }" role="img" :aria-label="[view.title, gauge.label, `${f(gauge.value)} / ${f(gauge.max)}`].filter(Boolean).join(', ')">
      <path :d="gauge.track" class="sk-c-gauge-track" />
      <path v-if="gauge.filled" :d="gauge.filled" :fill="paletteColor(0)" />
      <text :x="gauge.r + 2" :y="gauge.r - 4" text-anchor="middle" class="sk-c-donut-total">{{ f(gauge.value) }}</text>
      <text :x="gauge.r + 2" :y="gauge.r + 18" text-anchor="middle" class="sk-c-label">{{ gauge.label }}</text>
      <template v-if="showValues">
        <text :x="gauge.r * 0.15 + 2" :y="gauge.r + 16" text-anchor="middle" class="sk-c-axis">0</text>
        <text :x="gauge.r * 1.85 + 2" :y="gauge.r + 16" text-anchor="middle" class="sk-c-axis">{{ f(gauge.max) }}</text>
      </template>
    </svg>

    <div v-else class="sk-c-donut">
      <svg :viewBox="`0 0 ${donut.size + 4} ${donut.size}`" :style="{ width: `${(donut.size + 4) / 3.86}mm` }" role="img" :aria-label="view.title || 'Chart'">
        <path v-for="(s, i) in donut.segs" :key="i" :d="s.path" :fill="s.color" fill-rule="evenodd" stroke="var(--d-bg)" stroke-width="1.5" />
        <text :x="donut.cx" :y="donut.cy + 2" text-anchor="middle" class="sk-c-donut-total">{{ fmtNumber(donut.total, lang) }}</text>
        <text v-if="unit" :x="donut.cx" :y="donut.cy + 17" text-anchor="middle" class="sk-c-axis">{{ unit }}</text>
      </svg>
      <table class="sk-c-table sk-c-donut-legend">
        <tr v-for="(s, i) in donut.segs" :key="i">
          <td><i :style="{ background: s.color }" /></td>
          <td class="sk-c-donut-name">{{ s.label }}</td>
          <td class="sk-c-num">{{ fmtNumber(s.v, lang) }}</td>
          <td class="sk-c-num sk-c-pct">{{ fmtNumber(s.pct, lang, 0) }} %</td>
        </tr>
      </table>
    </div>
    <p v-if="view.caption" class="sk-c-chart-caption">{{ view.caption }}</p>
  </figure>
</template>
