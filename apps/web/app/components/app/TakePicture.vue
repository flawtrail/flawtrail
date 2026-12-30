<script setup lang="ts">
import { Button } from "@flawtrail/ui";

// Opens the camera of a phone or a tablet: a door that was open, a label on a switch, a note
// on a screen. Where there is a mouse instead of a finger, it isn't there.

/** `again`: the new picture takes the place of the one that is there. */
defineProps<{ size?: "xs" | "sm"; variant?: "ghost" | "secondary"; again?: boolean; disabled?: boolean }>();
const emit = defineEmits<{ taken: [picture: File] }>();

const input = ref<HTMLInputElement | null>(null);
const asked = ref(false);
async function open() {
  asked.value = true;
  await nextTick();
  input.value?.click();
}
function take() {
  const file = input.value?.files?.[0];
  asked.value = false;
  if (file) emit("taken", named(file));
}
/** A phone calls every picture image.jpg. With the time it was taken, several can be told apart. */
function named(file: File): File {
  const at = new Date();
  const time = [at.getHours(), at.getMinutes(), at.getSeconds()].map((n) => String(n).padStart(2, "0")).join(".");
  return new File([file], `${$t("findings.camera.name", { time })}${/\.\w{3,4}$/.exec(file.name)?.[0].toLowerCase() ?? ".jpg"}`, { type: file.type, lastModified: file.lastModified });
}
</script>

<template>
  <span class="hidden pointer-coarse:contents">
    <Button :size="size ?? 'sm'" :variant="variant ?? 'secondary'" icon="camera" :disabled="disabled" @click="open">{{ $t(again ? "findings.camera.again" : "findings.camera.take") }}</Button>
    <input v-if="asked" ref="input" type="file" accept="image/*" capture="environment" class="hidden" tabindex="-1" aria-hidden="true" @change="take" @cancel="asked = false" />
  </span>
</template>
