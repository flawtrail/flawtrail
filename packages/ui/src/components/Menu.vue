<script setup lang="ts">
import { ref } from "vue";
import { Menu } from "@ark-ui/vue/menu";
import MenuItems from "./MenuItems.vue";
import type { MenuEntry } from "./menu-types";

withDefaults(
  defineProps<{
    items: MenuEntry[];
    placement?: "bottom-start" | "bottom-end" | "top-start" | "top-end" | "right-start" | "left-start" | "bottom";
    width?: string;
  }>(),
  { placement: "bottom-start", width: "min-w-52" },
);
const open = defineModel<boolean>("open", { default: false });
const list = ref<InstanceType<typeof MenuItems> | null>(null);
</script>

<template>
  <Menu.Root v-model:open="open" :positioning="{ placement, gutter: 4 }" lazy-mount unmount-on-exit @select="(d) => list?.onSelect(d)">
    <Menu.Trigger as-child>
      <slot />
    </Menu.Trigger>
    <Teleport to="body">
      <Menu.Positioner>
        <Menu.Content :class="['sk-float sk-pop z-[70] max-h-[70dvh] max-w-[calc(100vw-1rem)] overflow-y-auto p-1 outline-none', width]">
          <MenuItems ref="list" :items="items" />
        </Menu.Content>
      </Menu.Positioner>
    </Teleport>
  </Menu.Root>
</template>
