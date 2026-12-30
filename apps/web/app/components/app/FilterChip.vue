<script setup lang="ts">
import { Checkbox, Icon, Popover, Segmented, TextField } from "@flawtrail/ui";

// One filter of a list (severity, state, owner …): a quiet chip that names
// what is chosen and opens a checklist of the values. Long lists can be searched.
type Option = { value: string; label: string; count?: number; icon?: string };
const props = defineProps<{
  label: string;
  options: Option[];
  pending?: boolean;
  /** There are more than these. Whoever has the options looks for others when somebody writes (`search`). */
  more?: boolean;
  /** It can also be said that something is not one of these. Such a value begins with !. */
  negatable?: boolean;
  /** One value at a time. */
  single?: boolean;
  /** Its name and what is chosen are a sentence without "is": Seen in the last 7 days. */
  sentence?: boolean;
  /** What somebody wrote, when that can be a value itself: 8000-8999. */
  free?: (text: string) => Option | null;
  /** An example of what one can write. */
  hint?: string;
  /** What a value is called that isn't among the options. */
  called?: (value: string) => string;
}>();
const model = defineModel<string[]>({ default: () => [] });
const open = defineModel<boolean>("open", { default: false });
const emit = defineEmits<{ search: [text: string] }>();

const bare = (v: string) => (props.negatable ? v.replace(/^!/, "") : v);
const isNot = (v: string) => !!props.negatable && v.startsWith("!");
const nameOf = (v: string) => props.options.find((o) => o.value === bare(v))?.label ?? props.called?.(bare(v)) ?? "";
/** What is chosen next. It follows what is chosen already. */
const not = ref(false);
watch(open, () => (not.value = !!model.value.length && model.value.every(isNot)), { immediate: true });
function turn(to: string) {
  not.value = to === "not";
  if (model.value.length) model.value = model.value.map((v) => (not.value ? `!${bare(v)}` : bare(v)));
}
const says = computed(() => (model.value.length && model.value.every(isNot) ? $t("app.filter.isNot") : $t("app.filter.is")));
const summary = computed(() => {
  if (!model.value.length) return "";
  const chosen = model.value.map(nameOf).filter(Boolean);
  const mixed = model.value.some(isNot) && !model.value.every(isNot);
  return chosen.length === model.value.length && chosen.length <= 2 && !mixed ? chosen.join(", ") : $t("app.filter.chosen", { count: model.value.length });
});
const chosen = (v: string) => model.value.some((x) => bare(x) === v);
function toggle(v: string, on: boolean) {
  const others = props.single ? [] : model.value.filter((x) => bare(x) !== v);
  model.value = on ? [...others, not.value ? `!${v}` : v] : others;
  if (props.single && on) open.value = false;
}

const MANY = 9;
const SHOWN = 60;
const search = ref("");
watch(open, () => (search.value = ""));
watch(search, (s) => (props.more || s === "") && open.value && emit("search", s.trim()));
/** What was chosen before stands first, also when it is none of the options any more. */
const all = computed(() => [...model.value.filter((v) => !props.options.some((o) => o.value === bare(v))).map((v) => ({ value: bare(v), label: nameOf(v) || bare(v) })), ...props.options] as Option[]);
const found = computed(() => {
  const q = search.value.trim().toLocaleLowerCase();
  return q ? all.value.filter((o) => o.label.toLocaleLowerCase().includes(q)) : all.value;
});
const written = computed(() => {
  const own = search.value.trim() ? props.free?.(search.value.trim()) : null;
  return own && !all.value.some((o) => o.value === own.value) ? own : null;
});
const searches = computed(() => !!props.free || props.more || !!search.value || props.options.length > MANY);
/** Straight to writing. On a phone that would lay the keyboard over what there is to choose, so only where there is next to nothing. */
const values = useTemplateRef<HTMLElement>("values");
const writes = () => (searches.value && (props.options.length < 2 || matchMedia("(pointer: fine)").matches) ? (values.value?.parentElement?.querySelector<HTMLElement>("input[type=text]") ?? null) : null);
function enter() {
  const one = written.value ?? (found.value.length === 1 ? found.value[0]! : null);
  if (!one) return;
  if (!chosen(one.value)) toggle(one.value, true);
  search.value = "";
}
</script>

<template>
  <div class="inline-flex max-w-full items-center">
    <Popover v-model:open="open" placement="bottom-start" content-class="w-64 p-1.5" :focus-on="writes">
      <button
        type="button"
        :class="[
          'inline-flex min-h-7 min-w-0 items-center gap-1.5 py-1 max-sm:min-h-9 border px-2.5 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-accent',
          model.length ? 'rounded-l-md border-line-strong bg-panel text-ink' : 'rounded-md border-dashed border-line-strong text-muted hover:bg-hover hover:text-ink',
        ]"
      >
        <Icon v-if="!model.length" name="plus" :size="12" />
        <span class="shrink-0">{{ label }}</span><template v-if="summary"><span v-if="!sentence" class="shrink-0 font-normal text-muted">{{ says }}</span><span class="truncate">{{ summary }}</span></template>
      </button>
      <template #content>
        <Segmented v-if="negatable" :model-value="not ? 'not' : 'is'" size="sm" :aria-label="label" :options="[{ value: 'is', label: $t('app.filter.is') }, { value: 'not', label: $t('app.filter.isNot') }]" class="mb-1.5 w-full" @update:model-value="turn($event as string)" />
        <TextField v-if="searches" v-model="search" icon="search" size="sm" class="mb-1.5" :placeholder="hint || $t('app.filter.search')" :aria-label="$t('app.filter.searchIn', { name: label })" @keydown.enter.prevent="enter" />
        <div ref="values" class="sk-scroll flex max-h-72 flex-col overflow-y-auto">
          <div v-if="written" class="flex items-center gap-2 rounded-md px-2 py-1.5 hover:bg-hover">
            <Checkbox :model-value="false" :label="written.label" class="min-w-0 flex-1 cursor-pointer" @update:model-value="enter" />
          </div>
          <div v-for="o in found.slice(0, SHOWN)" :key="o.value" class="flex items-center gap-2 rounded-md px-2 py-1.5 hover:bg-hover">
            <Checkbox :model-value="chosen(o.value)" :label="o.label" class="min-w-0 flex-1 cursor-pointer" @update:model-value="(v: boolean) => toggle(o.value, v)" />
            <span v-if="o.count !== undefined" class="text-xs tabular-nums text-faint">{{ formatNumber(o.count) }}</span>
          </div>
          <p v-if="pending" class="px-2 py-2 text-sm text-muted" role="status">{{ $t("app.filter.loading") }}</p>
          <p v-else-if="found.length > SHOWN" class="px-2 py-2 text-xs text-muted">{{ $t("app.filter.searchMore", { count: found.length - SHOWN }) }}</p>
          <p v-else-if="more && !search" class="px-2 py-2 text-xs text-muted">{{ $t("app.filter.searchOthers") }}</p>
          <p v-else-if="!found.length && !written" class="px-2 py-3 text-sm text-muted">{{ free && !search ? $t("app.filter.write") : $t("app.filter.none") }}</p>
        </div>
        <slot />
      </template>
    </Popover>
    <button v-if="model.length" type="button" class="grid h-7 w-6 shrink-0 max-sm:size-9 place-items-center rounded-r-md border border-l-0 border-line-strong text-muted hover:bg-hover hover:text-ink" :aria-label="$t('app.filter.clear', { name: label })" @click="model = []">
      <Icon name="x" :size="12" />
    </button>
  </div>
</template>
