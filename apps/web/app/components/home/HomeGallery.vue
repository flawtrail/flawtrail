<script setup lang="ts">
import { WIDGET_GROUPS, type WidgetId } from "@flawtrail/core";
import { Icon, Sheet } from "@flawtrail/ui";

// Every widget this person can have, in groups, with what it shows.
const props = defineProps<{ offered: WidgetId[]; used: WidgetId[] }>();
const emit = defineEmits<{ add: [id: WidgetId] }>();
const open = defineModel<boolean>("open", { default: false });
const { about } = useWidgets();
const all = computed(() => props.offered.map((id) => ({ id, used: props.used.includes(id), ...about(id) })));
const groups = computed(() => WIDGET_GROUPS.map((key) => ({ key, label: $t(`home.groups.${key}`), widgets: all.value.filter((w) => w.group === key) })).filter((g) => g.widgets.length));
</script>

<template>
  <Sheet v-model:open="open" :title="$t('home.edit.add')" width-class="w-[min(94vw,420px)]">
    <div class="flex flex-col gap-6 px-4 py-5">
      <section v-for="g in groups" :key="g.key" :aria-labelledby="`widgets-${g.key}`">
        <h3 :id="`widgets-${g.key}`" class="mb-2 px-2 text-sm font-semibold text-ink">{{ g.label }}</h3>
        <ul class="flex flex-col gap-1">
          <li v-for="w in g.widgets" :key="w.id">
            <button type="button" class="flex w-full items-center gap-3 rounded-xl p-2 text-left hover:bg-hover disabled:hover:bg-transparent" :disabled="w.used" @click="emit('add', w.id)">
              <PluginIcon v-if="w.plugin?.iconImage" :plugin="w.plugin" :class="w.used && 'opacity-50'" />
              <span v-else :class="['grid size-10 shrink-0 place-items-center rounded-xl', w.used ? 'bg-sunken text-faint' : 'bg-accent-soft text-accent']"><Icon :name="w.icon" :size="19" /></span>
              <span class="min-w-0 flex-1">
                <span :class="['block text-sm font-medium', w.used ? 'text-muted' : 'text-ink']">{{ w.label }}</span>
                <span class="block text-xs leading-relaxed text-muted">{{ w.about }}</span>
                <span v-if="w.plugin" class="mt-1 flex items-center gap-2 text-xs text-faint">{{ w.plugin.name }}<PluginTrust v-if="w.plugin.repository" trust="untrusted" /></span>
              </span>
              <span v-if="w.used" class="flex shrink-0 items-center gap-1 text-xs font-medium text-success"><Icon name="check" :size="14" />{{ $t("home.edit.inUse") }}</span>
              <Icon v-else name="plus" :size="18" class="shrink-0 text-accent" />
            </button>
          </li>
        </ul>
      </section>
    </div>
  </Sheet>
</template>
