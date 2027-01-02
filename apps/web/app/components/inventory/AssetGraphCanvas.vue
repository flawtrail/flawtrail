<script setup lang="ts">
import { useElementSize } from "@vueuse/core";
import { Button, Icon } from "@flawtrail/ui";
import type { AssetGraphData, GraphNode } from "../../../server/utils/inventory/graph";
import { arrangeGraph, graphIcons } from "./graph-layout";

const props = defineProps<{ data: AssetGraphData; edit: boolean }>();
const emit = defineEmits<{ explore: [node: GraphNode]; page: [page: number]; connect: [node: GraphNode, target?: GraphNode]; inspect: [id: string, node: GraphNode] }>();
const frame = ref<HTMLDivElement>();
const { width, height } = useElementSize(frame);
const phone = computed(() => width.value < 620);
const dock = computed(() => width.value >= 965 && height.value > 390);
const layout = computed(() => arrangeGraph(props.data, phone.value));
const selected = ref("");
const byId = computed(() => new Map(props.data.nodes.map(n => [n.id, n])));
const node = computed(() => byId.value.get(selected.value));
const links = computed(() => props.data.edges.filter(e => e.from === selected.value || e.to === selected.value));
const legend = computed(() => [...new Set(layout.value.cards.map(n => n.kind))]);
const path = computed(() => {
  const ids = new Set<string>();
  let at: string | undefined = selected.value;
  while (at) {
    ids.add(at);
    at = layout.value.parent.get(at);
  }
  return ids;
});
const offset = ref({ x: 0, y: 0 });
const zoom = ref(1);
const usable = computed(() => width.value - (dock.value && node.value ? 274 : 0));
const clamp = (z: number) => Math.max(0.2, Math.min(2.5, z));
function fit(initial = false) {
  const l = layout.value;
  const across = (usable.value - (phone.value ? 14 : 42)) / l.width;
  const scale = Math.min(1.1, across, (height.value - 94) / l.height);
  zoom.value = clamp(initial ? Math.max(phone.value ? Math.min(0.88, across) : 0.71, scale) : scale);
  offset.value = {
    x: usable.value / 2 - (initial && zoom.value * l.width > usable.value ? 0 : l.cx * zoom.value),
    y: phone.value && initial ? 54 : (height.value - 48) / 2 - l.cy * zoom.value,
  };
}
watch([() => props.data, dock] as const, ([data, wide], [previous, wasWide]) => {
  // A mutation refreshes the same neighbourhood. Keep its zoom and anchor.
  if (previous && wide === wasWide && previous.root === data.root && previous.view === data.view &&
      previous.page === data.page && previous.direction === data.direction && previous.at === data.at) {
    if (!byId.value.has(selected.value)) selected.value = wide ? data.root : "";
    return;
  }
  selected.value = dock.value ? props.data.root : "";
  fit(true);
}, { immediate: true });
watch([width, height], () => fit(true));
function scaleTo(z: number, x = usable.value / 2, y = height.value / 2) {
  const k = clamp(z) / zoom.value;
  offset.value = { x: x - (x - offset.value.x) * k, y: y - (y - offset.value.y) * k };
  zoom.value = clamp(z);
}
function pan(x: number, y: number) {
  offset.value = { x: offset.value.x + x, y: offset.value.y + y };
}
function select(id: string) {
  selected.value = id;
  const card = layout.value.cards.find(n => n.id === id);
  if (!card) return;
  // Keep the tapped node visible above the phone's inspector or beside the dock.
  const x = card.x * zoom.value + offset.value.x, y = card.y * zoom.value + offset.value.y;
  const inset = layout.value.w * zoom.value / 2 + 10;
  const bottom = height.value - (dock.value ? 91 : Math.min(322, height.value * 0.56) + 50);
  pan(Math.max(inset, Math.min(usable.value - inset, x)) - x, Math.max(46, Math.min(bottom, y)) - y);
}
function wheel(e: WheelEvent) {
  const rect = frame.value!.getBoundingClientRect();
  scaleTo(zoom.value * Math.exp(Math.max(-0.24, Math.min(0.24, -e.deltaY * 0.002))), e.clientX - rect.left, e.clientY - rect.top);
}
const pointers = new Map<number, { x: number; y: number }>();
let dragged = false;
const wire = shallowRef<{ node: GraphNode; x: number; y: number; endX: number; endY: number; target?: GraphNode }>();
const wirePath = computed(() => {
  const w = wire.value;
  if (!w) return "";
  const { x, y, endX, endY } = w;
  const lift = Math.min(175, Math.abs(x - endX) * 0.45, Math.max(0, Math.min(y, endY) - 16));
  return `M${x},${y} C${x + 58},${y - lift} ${endX},${endY - lift} ${endX},${endY}`;
});
function startLink(e: PointerEvent, node: GraphNode) {
  if (e.button !== 0 || !props.edit) return;
  (e.currentTarget as Element).setPointerCapture(e.pointerId);
  const box = frame.value!.getBoundingClientRect();
  const x = e.clientX - box.left, y = e.clientY - box.top;
  wire.value = { node, x, y, endX: x, endY: y };
}
function drawLink(e: PointerEvent) {
  const start = wire.value;
  if (!start) return;
  const box = frame.value!.getBoundingClientRect();
  const id = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>("[data-card]")?.dataset.card;
  const target = id && id !== start.node.id ? byId.value.get(id) : undefined;
  const card = target?.assetId ? layout.value.cards.find(c => c.id === target.id) : undefined;
  wire.value = { ...start, target: card,
    endX: card ? offset.value.x + card.x * zoom.value : e.clientX - box.left,
    endY: card ? offset.value.y + (card.y - layout.value.h / 2) * zoom.value : e.clientY - box.top,
  };
}
function finishLink(e: PointerEvent) {
  drawLink(e);
  const w = wire.value;
  wire.value = undefined;
  if (w && (w.target || Math.hypot(w.x - w.endX, w.y - w.endY) < 5)) emit("connect", w.node, w.target);
}
function down(e: PointerEvent) {
  if (e.button !== 0) return;
  if (!pointers.size) dragged = false;
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  (e.target as Element).setPointerCapture(e.pointerId);
}
function move(e: PointerEvent) {
  const prev = pointers.get(e.pointerId);
  if (!prev) return;
  const dx = e.clientX - prev.x, dy = e.clientY - prev.y;
  if (!dragged && Math.hypot(dx, dy) < 5) return;
  dragged = true;
  const other = [...pointers.entries()].find(([id]) => id !== e.pointerId)?.[1];
  if (other) {
    const dist = Math.hypot(prev.x - other.x, prev.y - other.y);
    const r = frame.value!.getBoundingClientRect();
    if (dist > 4) scaleTo(zoom.value * Math.hypot(e.clientX - other.x, e.clientY - other.y) / dist, other.x - r.left, other.y - r.top);
  } else pan(dx, dy);
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
}
function click(e: MouseEvent, id = "") {
  if (!dragged || !e.detail) select(id);
}
const canExplore = computed(() => {
  const n = node.value;
  return n && ((n.assetId && n.id !== props.data.root) || (n.kind === "api" && props.data.view !== "routes") ||
    (n.kind === "certificate" && props.data.view !== "shared"));
});
const target = computed(() => {
  const n = node.value;
  if (!n) return "";
  if (n.assetId) return "/inventory/" + n.assetId;
  if (n.findingId) return "/findings/" + n.findingId;
  const tab = { service: "ports", api: "routes", route: "routes", certificate: "tls" }[n.kind as "service" | "api" | "route" | "certificate"];
  return tab ? "/inventory/" + byId.value.get(props.data.root)!.assetId + "?tab=" + tab : "";
});
</script>

<template>
  <div ref="frame" class="relative min-h-0 flex-1 overflow-hidden" @keydown.esc="selected = ''; wire = undefined">
    <div class="absolute inset-0 touch-none cursor-grab select-none active:cursor-grabbing" @wheel.prevent="wheel"
      @pointerdown="down" @pointermove="move" @pointerup="pointers.delete($event.pointerId)" @pointercancel="pointers.delete($event.pointerId)" @click="click($event)">
      <div class="absolute origin-top-left will-change-transform" :style="{ transform: 'translate(' + offset.x + 'px,' + offset.y + 'px) scale(' + zoom + ')' }">
        <svg width="1" height="1" class="pointer-events-none absolute overflow-visible" aria-hidden="true">
          <g v-for="({ edge, a, b, path: d }, i) in layout.lines" :key="i" :class="['edge', { lit: selected !== data.root && path.has(edge.from) && path.has(edge.to) }]">
            <path :d="d" stroke="currentColor" stroke-width="1.65" fill="none" />
            <circle v-for="(p, j) in [a, b]" :key="j" :cx="p.x" :cy="p.y" r="4" fill="currentColor" />
          </g>
        </svg>
        <template v-for="({ label, edge }, i) in layout.lines" :key="i">
          <button v-if="label && edge.relationshipId && !data.at" type="button" class="absolute -translate-1/2 cursor-pointer max-w-[91px] w-max whitespace-normal rounded-md text-center leading-tight border border-line bg-panel px-1.5 py-1 text-[11px] font-medium text-ink hover:border-accent hover:text-accent-text"
            :style="{ left: label.x + 'px', top: label.y + 'px' }" @click.stop="(!dragged || !$event.detail) && emit('inspect', edge.relationshipId, byId.get(edge.from)!)">{{ $t(`inventory.graph.edge.${edge.kind}`) }}</button>
          <span v-else-if="label" class="absolute -translate-1/2 cursor-pointer max-w-[91px] w-max whitespace-normal rounded-md text-center leading-tight border border-line bg-panel px-1.5 py-0.5 text-[11px] font-medium text-ink-2" :style="{ left: label.x + 'px', top: label.y + 'px' }">{{ $t(`inventory.graph.edge.${edge.kind}`) }}</span>
        </template>
        <div v-for="n in layout.cards" :key="n.id" class="group absolute" :style="{ left: n.x + 'px', top: n.y + 'px' }">
        <button type="button" :data-card="n.id" :title="n.label" :data-kind="n.kind"
          :class="['card', { root: n.id === data.root, active: selected === n.id || wire?.target?.id === n.id, phone }]" :aria-pressed="selected === n.id"
          :style="{ left: 0, top: 0, width: layout.w + 'px', height: layout.h + 'px' }"
          @click.stop="click($event, n.id)" @focus="($event.target as HTMLElement).matches(':focus-visible') && select(n.id)">
          <span class="symbol"><Icon :name="graphIcons[n.kind]" :size="phone ? 17 : 20" /></span>
          <span class="min-w-0 text-left">
            <strong class="block truncate leading-5 tracking-tight" :class="{ long: n.label.length > (phone ? 13 : 15), 'font-mono': n.kind !== 'owner' && n.kind !== 'finding' }">{{ n.label }}</strong>
            <span class="flex items-center gap-1.5 text-xs text-muted">{{ n.count ? $t("inventory.graph.routes", { count: n.count }) : $t(`inventory.graph.kind.${n.kind}`) }}
              <SeverityBadge v-if="n.severity" :severity="n.severity" :short="phone" />
              <Icon v-else-if="n.kind === 'api'" name="plus" :size="13" class="text-accent" />
            </span>
          </span>
        </button>
        <button v-if="edit && n.assetId && !phone" type="button" class="handle group-hover:opacity-100 focus-visible:opacity-100" :style="{ left: layout.w / 2 + 'px' }"
          :aria-label="$t('inventory.dependencies.connect', { name: n.label })" :title="$t('inventory.dependencies.drag')" @pointerdown.stop="startLink($event, n)"
          @pointermove.stop="drawLink" @pointerup.stop="finishLink" @pointercancel.stop="wire = undefined" @click.stop="!$event.detail && emit('connect', n)">
          <Icon name="plus" :size="15" />
        </button>
        </div>
      </div>
      <svg v-if="wire" class="pointer-events-none absolute inset-0 size-full text-accent" aria-hidden="true">
        <path :d="wirePath" stroke="currentColor" fill="none" stroke-width="2.5" stroke-dasharray="6 4" />
        <circle :cx="wire.endX" :cy="wire.endY" r="5" fill="currentColor" />
      </svg>
    </div>

    <aside v-if="node" :class="['inspector sk-scroll', { dock }]" :aria-label="$t('inventory.graph.selected')">
      <div class="mb-3 flex items-center gap-2.5" :data-kind="node.kind">
        <span class="symbol"><Icon :name="graphIcons[node.kind]" :size="20" /></span>
        <div class="min-w-0 flex-1">
          <h2 class="font-mono text-[15px] font-semibold tracking-tight [overflow-wrap:anywhere]">{{ node.label }}</h2>
          <div class="mt-0.5 flex items-center gap-2 text-xs text-muted">{{ $t(`inventory.graph.kind.${node.kind}`) }}
            <span v-if="node.state === 'active'" class="flex items-center gap-1"><span class="size-2 rounded-full bg-success" />{{ $t("inventory.graph.active") }}</span>
            <SeverityBadge v-if="node.severity" :severity="node.severity" variant="square" />
          </div>
        </div>
        <Button square variant="ghost" icon="x" :aria-label="$t('inventory.graph.dismiss')" @click="selected = ''" />
      </div>
      <p v-if="node.detail" class="mb-3 font-mono text-xs text-muted [overflow-wrap:anywhere]">{{ node.detail }}</p>
      <dl v-if="node.exposure || node.seen" class="mb-3 text-[13px]">
        <div v-if="node.exposure" class="pair"><dt>{{ $t("inventory.graph.exposure") }}</dt><dd>{{ $t(`inventory.exposure.${node.exposure}`) }}</dd></div>
        <div v-if="node.seen" class="pair"><dt>{{ $t("inventory.graph.seen") }}</dt><dd>{{ timeAgo(node.seen) }}</dd></div>
      </dl>
      <div v-if="target || canExplore" class="flex flex-wrap gap-2" :class="{ 'flex-col': dock }">
        <Button v-if="canExplore" :class="{ 'flex-1': !dock }" variant="primary" icon="waypoints" @click="emit('explore', node)">{{ $t(node.kind === "api" ? "inventory.graph.showRoutes" : node.kind === "certificate" ? "inventory.graph.shared" : "inventory.graph.center") }}</Button>
        <Button v-if="target" :class="{ 'flex-1': !dock }" :variant="canExplore ? 'secondary' : 'primary'" icon-right="arrow-right" @click="navigateTo(target)">{{ $t(node.findingId ? "inventory.graph.finding" : node.kind === "route" || node.kind === "api" ? "inventory.graph.openRoutes" : "inventory.graph.open") }}</Button>
      </div>
      <Button v-if="edit && node.assetId" class="mt-2 w-full" icon="plus" @click="emit('connect', node)">{{ $t("inventory.dependencies.add") }}</Button>
      <h3 class="mt-4 mb-1.5 text-[13px] font-semibold">{{ $t("inventory.graph.connections") }} · {{ links.length }}</h3>
      <button v-for="(e, i) in links" :key="i" class="pair w-full text-left hover:text-accent-text" type="button" @click="e.relationshipId && !data.at ? emit('inspect', e.relationshipId, node) : select(e.from === node.id ? e.to : e.from)">
        <span class="flex min-w-0 items-center gap-2">
          <Icon :name="graphIcons[byId.get(e.from === node.id ? e.to : e.from)!.kind]" :size="15" class="shrink-0 text-muted" />
          <span class="min-w-0 truncate"><span class="block text-[11px] text-muted">{{ e.to === node.id ? '← ' : '' }}{{ $t(`inventory.graph.edge.${e.kind}`) }}{{ e.from === node.id ? ' →' : '' }}</span>{{ byId.get(e.from === node.id ? e.to : e.from)!.label }}</span>
        </span><Icon name="chevron-right" :size="14" class="shrink-0 text-muted" />
      </button>
    </aside>
    <div v-if="dock || !node" class="pointer-events-none absolute inset-x-2 bottom-2 flex items-center justify-between gap-2 sm:inset-x-4 sm:bottom-4">
      <div class="controls">
        <Button square variant="ghost" icon="plus" :aria-label="$t('inventory.graph.in')" @click="scaleTo(zoom * 1.2)" />
        <Button square variant="ghost" icon="minus" :aria-label="$t('inventory.graph.out')" @click="scaleTo(zoom / 1.2)" />
        <Button variant="ghost" class="tabular-nums" :aria-label="$t('inventory.graph.reset')" @click="scaleTo(1)">{{ Math.round(zoom * 100) }}%</Button>
        <Button square variant="ghost" icon="scan-line" :aria-label="$t('inventory.graph.fit')" @click="fit()" />
      </div>
      <div v-if="data.page > 1 || data.nextPage" class="controls text-xs">
        <Button variant="ghost" square icon="chevron-left" :disabled="data.page <= 1" :aria-label="$t('inventory.graph.prev')" @click="emit('page', data.page - 1)" />
        {{ $t("inventory.graph.page", { page: data.page }) }}
        <Button variant="ghost" square icon="chevron-right" :disabled="!data.nextPage" :aria-label="$t('inventory.graph.next')" @click="emit('page', data.page + 1)" />
      </div>
      <div v-else-if="width > 860" class="flex flex-wrap justify-center gap-x-4 gap-y-1.5 text-xs text-muted">
        <span v-for="kind in legend" :key="kind" :data-kind="kind" class="flex items-center gap-1.5"><span class="symbol mini"><Icon :name="graphIcons[kind]" :size="14" /></span>{{ $t(`inventory.graph.kind.${kind}`) }}</span>
      </div>
    </div>
  </div>
</template>

<style scoped>
.handle { position: absolute; top: 0; translate: -50% -50%; display: grid; place-items: center; width: 24px; height: 24px; opacity: 0; background: var(--sk-accent); color: var(--sk-accent-ink); border-radius: 50%; cursor: crosshair; touch-action: none; }
.handle:active { opacity: 1; }
.edge { color: color-mix(in srgb, var(--sk-muted) 54%, var(--sk-line-strong)); }
.lit { color: var(--sk-accent); }
[data-kind] { --tone: var(--sk-accent); }
[data-kind="network"], [data-kind="service"], [data-kind="route"] { --tone: var(--sk-info); }
[data-kind="domain"], [data-kind="certificate"] { --tone: var(--sk-success); }
[data-kind="owner"] { --tone: var(--sk-muted); }
[data-kind="finding"] { --tone: var(--sk-danger); }
.symbol { display: grid; place-items: center; flex: none; color: var(--tone); background: color-mix(in srgb, currentColor 11%, var(--sk-panel)); width: 36px; height: 36px; border-radius: 9px; }
.symbol.mini { width: 23px; height: 23px; border-radius: 6px; }
.card, .inspector, .controls { border: 1px solid var(--sk-line); background: var(--sk-panel); box-shadow: 0 2px 4px #151a3910, 0 6px 18px #151a3906; border-radius: 12px; }
.card { position: absolute; transform: translate(-50%, -50%); display: flex; align-items: center; gap: 9px; padding: 9px; font-size: 14px; cursor: pointer; border-color: color-mix(in srgb, var(--sk-line-strong) 65%, var(--sk-line)); transition: border-color 140ms, box-shadow 140ms; }
.card.phone { font-size: 13px; gap: 6px; padding: 7px; }
.card .long { font-size: 12.5px; }
.phone .long { font-size: 11.5px; line-height: 14px; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; white-space: normal; overflow-wrap: anywhere; }
.phone .symbol { width: 28px; height: 32px; }
.card.root, .card:hover { border-color: var(--sk-accent); }
.card.active, .card.root { outline: 1px solid var(--sk-accent); box-shadow: 0 0 0 6px color-mix(in srgb, var(--sk-accent) 9%, transparent), 0 7px 18px color-mix(in srgb, var(--sk-accent) 14%, transparent); }
.card.active { border-color: var(--sk-accent); }
.inspector { position: absolute; padding: 15px; inset: auto 8px 8px; max-height: min(322px, 56%); overflow: auto; font-size: 13px; }
.inspector.dock { inset: 4px 16px auto auto; width: 248px; max-height: calc(100% - 86px); }
.pair { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 8px 0; border-top: 1px solid var(--sk-line); }
dt { color: var(--sk-muted); }
.controls { display: flex; align-self: end; align-items: center; pointer-events: auto; border-radius: 9px; padding: 2px; }
</style>
