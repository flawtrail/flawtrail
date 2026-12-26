<script setup lang="ts">
import { computed, type Component } from "vue";
import Icon from "./Icon.vue";
import Spinner from "./Spinner.vue";
import Kbd from "./Kbd.vue";
import { buttonClass } from "../button";
import type { ButtonSize, ButtonVariant } from "../types";

const props = withDefaults(
  defineProps<{
    variant?: ButtonVariant;
    size?: ButtonSize;
    icon?: string | Component;
    iconRight?: string | Component;
    square?: boolean;
    loading?: boolean;
    disabled?: boolean;
    shortcut?: string;
    as?: string | Component;
    type?: "button" | "submit" | "reset";
    pressed?: boolean;
  }>(),
  // `pressed` left out is not the same as false: only a button that stays down says whether it is.
  { variant: "secondary", size: "sm", as: "button", type: "button", pressed: undefined },
);

const iconSize = computed(() => (props.size === "xs" ? 13 : props.size === "md" ? 16 : 15));
</script>

<template>
  <component
    :is="as"
    :type="as === 'button' ? type : undefined"
    :disabled="as === 'button' ? disabled || loading : undefined"
    :aria-disabled="disabled || loading || undefined"
    :aria-pressed="pressed"
    :data-pressed="pressed || undefined"
    :class="buttonClass({ variant, size, square })"
  >
    <Spinner v-if="loading" :size="iconSize - 2" />
    <Icon v-else-if="icon" :name="icon" :size="iconSize" />
    <span v-if="!square && $slots.default" class="truncate"><slot /></span>
    <Icon v-if="iconRight && !square" :name="iconRight" :size="iconSize - 1" class="opacity-70" />
    <Kbd v-if="shortcut && !square" :shortcut="shortcut" class="ml-1 -mr-0.5 max-sm:hidden pointer-coarse:hidden" />
  </component>
</template>
