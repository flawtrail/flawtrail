<script setup lang="ts">
import { Menu } from "@ark-ui/vue/menu";
import { Check, ChevronRight } from "@lucide/vue";
import Icon from "./Icon.vue";
import Kbd from "./Kbd.vue";
import { isGroup, isSeparator, type MenuEntry } from "./menu-types";

defineOptions({ name: "SkMenuItems" });

const props = defineProps<{ items: MenuEntry[]; prefix?: string }>();

function valueOf(e: MenuEntry, i: number): string {
  if (isSeparator(e) || isGroup(e)) return `${props.prefix ?? "m"}-${i}`;
  return e.value ?? `${props.prefix ?? "m"}-${i}-${e.label}`;
}
function childValue(c: MenuEntry, i: number, j: number): string {
  if (isSeparator(c) || isGroup(c)) return `${props.prefix ?? "m"}-${i}-${j}`;
  return c.value ?? `${props.prefix ?? "m"}-${i}-${j}-${c.label}`;
}
function onChildSelect(e: MenuEntry, i: number, details: { value: string }) {
  if (isSeparator(e) || isGroup(e)) return;
  e.children?.forEach((c, j) => {
    if (!isSeparator(c) && !isGroup(c) && childValue(c, i, j) === details.value) c.onSelect?.();
  });
}
function onSelect(details: { value: string }) {
  props.items.forEach((e, i) => {
    if (!isSeparator(e) && !isGroup(e) && valueOf(e, i) === details.value) e.onSelect?.();
  });
}
defineExpose({ onSelect });
</script>

<template>
  <template v-for="(e, i) in items" :key="i">
    <Menu.Separator v-if="isSeparator(e)" class="my-1 h-px border-0 bg-line" />
    <div v-else-if="isGroup(e)" class="px-2 pt-2 pb-1 text-xs font-medium text-faint">{{ e.group }}</div>
    <Menu.Root v-else-if="e.children?.length" :positioning="{ placement: 'right-start', gutter: 4 }" lazy-mount unmount-on-exit @select="(d) => onChildSelect(e, i, d)">
      <Menu.TriggerItem class="sk-item">
        <Icon v-if="e.icon" :name="e.icon" :size="15" class="text-muted" />
        <span class="flex-1 truncate">{{ e.label }}</span>
        <ChevronRight :size="14" class="text-faint" />
      </Menu.TriggerItem>
      <Teleport to="body">
        <Menu.Positioner>
          <Menu.Content class="sk-float sk-pop z-[70] min-w-48 p-1 outline-none">
            <template v-for="(c, j) in e.children" :key="j">
              <Menu.Separator v-if="isSeparator(c)" class="my-1 h-px border-0 bg-line" />
              <div v-else-if="isGroup(c)" class="px-2 pt-2 pb-1 text-xs font-medium text-faint">{{ c.group }}</div>
              <Menu.Item v-else :value="childValue(c, i, j)" :disabled="c.disabled" class="sk-item" :data-danger="c.danger || undefined">
                <Icon v-if="c.icon" :name="c.icon" :size="15" class="text-muted" />
                <span class="flex-1 truncate">{{ c.label }}</span>
                <Check v-if="c.checked" :size="14" class="text-accent" />
                <Kbd v-if="c.shortcut" :shortcut="c.shortcut" />
              </Menu.Item>
            </template>
          </Menu.Content>
        </Menu.Positioner>
      </Teleport>
    </Menu.Root>
    <Menu.Item v-else :value="valueOf(e, i)" :disabled="e.disabled" class="sk-item" :data-danger="e.danger || undefined">
      <Icon v-if="e.icon" :name="e.icon" :size="15" :class="e.danger ? 'text-danger' : 'text-muted'" />
      <span class="min-w-0 flex-1">
        <span class="block truncate">{{ e.label }}</span>
        <span v-if="e.description" class="block truncate text-xs text-muted">{{ e.description }}</span>
      </span>
      <Check v-if="e.checked" :size="14" class="text-accent" />
      <Kbd v-if="e.shortcut" :shortcut="e.shortcut" />
    </Menu.Item>
  </template>
</template>
