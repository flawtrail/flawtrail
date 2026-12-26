<script setup lang="ts">
import { toast } from "@flawtrail/ui";
import type { AssetRef } from "@flawtrail/core";

// A logo or image slot: preview on a checkerboard (so white logos show),
// upload, replace or remove. Dropping a file onto it works too.
const props = defineProps<{ label: string; help?: string; kind: "logo" | "image"; dark?: boolean }>();
const model = defineModel<AssetRef>({ default: null });
const input = ref<HTMLInputElement>();
const busy = ref(false);
const over = ref(false);

async function take(file: File | undefined) {
  if (!file) return;
  busy.value = true;
  try {
    const a = await uploadAsset(file, props.kind);
    model.value = { assetId: a.id };
  } catch (e) {
    toast.error((e as Error).message);
  } finally {
    busy.value = false;
  }
}
function onPick(e: Event) {
  const f = (e.target as HTMLInputElement).files?.[0];
  (e.target as HTMLInputElement).value = "";
  void take(f);
}
function onDrop(e: DragEvent) {
  over.value = false;
  void take(e.dataTransfer?.files?.[0]);
}
</script>

<template>
  <Field :label="label" :help="help">
    <div
      :class="['flex items-center gap-3 rounded-sm border p-2 transition-colors', over ? 'border-accent bg-accent/5' : 'border-line']"
      @dragover.prevent="over = true"
      @dragleave="over = false"
      @drop.prevent="onDrop"
    >
      <div :class="['sk-checker grid h-12 w-20 shrink-0 place-items-center overflow-hidden rounded-xs', dark ? 'bg-[#1d2529]' : '']">
        <Spinner v-if="busy" :size="14" />
        <img v-else-if="model" :src="`/api/assets/${model.assetId}`" alt="" class="max-h-10 max-w-[72px] object-contain" />
        <Icon v-else name="image" :size="16" class="text-faint" />
      </div>
      <div class="flex min-w-0 flex-1 flex-wrap items-center gap-1">
        <Button size="xs" variant="secondary" :icon="model ? 'replace' : 'upload'" :loading="busy" @click="input?.click()">{{ model ? "Replace" : "Upload" }}</Button>
        <Button v-if="model" size="xs" variant="ghost" @click="model = null">Remove</Button>
      </div>
      <input ref="input" type="file" accept="image/png,image/jpeg,image/svg+xml,image/webp,image/gif" class="hidden" @change="onPick" />
    </div>
  </Field>
</template>
