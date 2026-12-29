<script setup lang="ts">
import { computed } from "vue";

// Two letters of a name that stands beside it. Alone it says nothing to a screen reader:
// whatever holds it says the name then (see AvatarStack).

const props = withDefaults(defineProps<{ name: string; color?: string; size?: number; ring?: boolean }>(), { size: 22 });
const PALETTE = ["#4270b6", "#30806e", "#a55438", "#7351bd", "#b04266", "#346199", "#86672c", "#575ab9", "#924e90", "#367268"];
const initials = computed(() => {
  const words = props.name.trim().split(/\s+/).filter(Boolean);
  // A user name is one word, often with its parts joined: mira-triage, mira.berg.
  const parts = words.length > 1 ? words : props.name.split(/[\s._-]+/).filter(Boolean);
  if (!parts.length) return "?";
  return ((parts[0]![0] ?? "") + (parts.length > 1 ? (parts[parts.length - 1]![0] ?? "") : "")).toUpperCase();
});
const bg = computed(() => {
  if (props.color) return props.color;
  let h = 0;
  for (const ch of props.name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return PALETTE[h % PALETTE.length];
});
</script>

<template>
  <span
    aria-hidden="true"
    :title="name"
    :class="['inline-grid shrink-0 place-items-center rounded-full leading-none font-semibold text-white select-none', ring ? 'ring-2 ring-panel' : '']"
    :style="{ width: `${size}px`, height: `${size}px`, background: bg, fontSize: `${Math.round(size * 0.4)}px`, letterSpacing: '0.01em' }"
  >
    {{ initials }}
  </span>
</template>
