<script setup lang="ts">
import type { PanelResult } from "@flawtrail/plugin-kit";
import { Button, Icon } from "@flawtrail/ui";

// What a plugin shows in a panel or a widget. The plugin sends words and
// numbers; everything seen here is drawn by Flawtrail.
type Block = NonNullable<PanelResult>["blocks"][number];
const props = defineProps<{ blocks: Block[]; /** Ids of the plugin's buttons under it. */ actions: string[]; plugin: PluginUi; place?: PluginPlace; /** What agents ask for here, with a button to decide. */ asked?: AskedRow[] }>();
const emit = defineEmits<{ changed: [] }>();

const buttons = computed(() => props.actions.flatMap((id) => props.plugin.actions.find((a) => a.id === id) ?? []));
const press = (action: PluginAction) => pressPlugin({ plugin: props.plugin, action, place: props.place ?? {}, done: () => emit("changed") });

const decide = (a: AskedRow) => void readFirst({ request: a.id }).then((decided) => decided && emit("changed"));

const TONE: Record<string, string> = { neutral: "text-ink-2", info: "text-info", success: "text-success", warning: "text-warning", danger: "text-danger" };
const BAR: Record<string, string> = { neutral: "bg-accent", info: "bg-info", success: "bg-success", warning: "bg-warning", danger: "bg-danger" };
const NOTE: Record<string, { box: string; icon: string }> = {
  neutral: { box: "bg-sunken text-ink-2", icon: "info" },
  info: { box: "bg-info-soft text-info", icon: "info" },
  success: { box: "bg-success-soft text-success", icon: "circle-check" },
  warning: { box: "bg-warning-soft text-warning", icon: "triangle-alert" },
  danger: { box: "bg-danger-soft text-danger", icon: "circle-alert" },
};
type Cell = Extract<Block, { type: "table" }>["rows"][number][number];
/** Short ones stay on one line, so a number or a date doesn't break at its dashes. */
const cell = (c: Cell | undefined) => {
  const { text, href, tone = "neutral" } = typeof c === "object" ? c : { text: c ?? "" };
  return { text, href, look: [TONE[tone], text.length <= 16 && "whitespace-nowrap"] };
};
/** What a full bar stands for. */
const full = (b: Extract<Block, { type: "bars" }>) => b.of ?? Math.max(1, ...b.items.map((i) => i.value));
</script>

<template>
  <div class="flex flex-col gap-3 text-sm [overflow-wrap:anywhere]">
    <template v-for="(b, i) in blocks" :key="i">
      <dl v-if="b.type === 'facts'" class="grid grid-cols-[minmax(5.5rem,2fr)_minmax(0,3fr)] gap-x-3 gap-y-1.5">
        <template v-for="(f, k) in b.items" :key="k">
          <dt class="text-muted">{{ f.label }}</dt>
          <dd :class="TONE[f.tone ?? 'neutral']"><PluginLink v-if="f.href" :href="f.href">{{ f.value }}</PluginLink><template v-else>{{ f.value }}</template></dd>
        </template>
      </dl>
      <p v-else-if="b.type === 'text'" class="whitespace-pre-line text-ink-2">{{ b.text }}</p>
      <p v-else-if="b.type === 'note'" :class="['flex gap-2 rounded-md px-3 py-2', NOTE[b.tone]!.box]"><Icon :name="NOTE[b.tone]!.icon" :size="15" class="mt-0.5 shrink-0" />{{ b.text }}</p>
      <div v-else-if="b.type === 'list'">
        <h3 v-if="b.title" class="mb-1 text-xs font-medium text-muted">{{ b.title }}</h3>
        <ul class="flex flex-col gap-1.5">
          <li v-for="(l, k) in b.items" :key="k">
            <PluginLink v-if="l.href" :href="l.href">{{ l.text }}</PluginLink><span v-else :class="TONE[l.tone ?? 'neutral']">{{ l.text }}</span>
            <span v-if="l.detail" class="block text-xs text-muted">{{ l.detail }}</span>
          </li>
        </ul>
      </div>
      <dl v-else-if="b.type === 'numbers'" class="grid grid-cols-[repeat(auto-fit,minmax(4.5rem,1fr))] gap-x-4 gap-y-3">
        <div v-for="(n, k) in b.items" :key="k" class="flex flex-col">
          <dt class="order-2 text-xs text-muted">{{ n.label }}</dt>
          <dd :class="['order-1 font-display text-2xl leading-tight font-bold tabular-nums', n.value && n.tone && n.tone !== 'neutral' ? TONE[n.tone] : 'text-ink']"><PluginLink v-if="n.href" :href="n.href" plain>{{ n.value }}</PluginLink><template v-else>{{ n.value }}</template></dd>
        </div>
      </dl>
      <ul v-else-if="b.type === 'bars'" class="flex flex-col gap-2.5">
        <li v-for="(l, k) in b.items" :key="k">
          <span class="flex items-baseline justify-between gap-3">
            <PluginLink v-if="l.href" :href="l.href" plain>{{ l.label }}</PluginLink><span v-else class="text-ink-2">{{ l.label }}</span>
            <span class="shrink-0 text-xs tabular-nums text-muted">{{ l.text ?? l.value.toLocaleString("en-GB") }}</span>
          </span>
          <span class="mt-1 flex h-2 overflow-hidden rounded-full bg-sunken" aria-hidden="true"><span :class="['rounded-full', BAR[l.tone ?? 'neutral']]" :style="{ width: `${Math.min(1, l.value / full(b)) * 100}%` }" /></span>
        </li>
      </ul>
      <div v-else-if="b.type === 'table'" class="sk-scroll overflow-x-auto">
        <table class="w-full text-left text-xs" :aria-label="plugin.name">
          <thead><tr><th v-for="(c, k) in b.columns" :key="k" scope="col" class="border-b border-line py-1 pr-3 font-medium text-muted">{{ c }}</th></tr></thead>
          <tbody>
            <tr v-for="(r, k) in b.rows" :key="k">
              <td v-for="(c, n) in b.columns.map((_, n) => cell(r[n]))" :key="n" :class="['border-b border-line py-1 pr-3 align-top', c.look]"><PluginLink v-if="c.href" :href="c.href">{{ c.text }}</PluginLink><template v-else>{{ c.text }}</template></td>
            </tr>
          </tbody>
        </table>
      </div>
    </template>
    <PluginAsked v-for="a in asked" :key="a.id" :asked="a" :button="asked!.length > 1" @decided="emit('changed')" />
    <div v-if="buttons.length || asked?.length === 1" class="flex flex-wrap gap-2">
      <Button v-if="asked?.length === 1" size="sm" variant="primary" @click="decide(asked[0]!)">{{ askedButton(asked[0]!) }}</Button>
      <Button v-for="a in buttons" :key="a.id" size="sm" variant="secondary" :icon="a.icon" @click="press(a)">{{ a.label }}</Button>
    </div>
  </div>
</template>
