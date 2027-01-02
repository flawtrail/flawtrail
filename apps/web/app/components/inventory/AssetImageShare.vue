<script setup lang="ts">
import { Button, Checkbox, Dialog, Icon, TextField, toast } from "@flawtrail/ui";
import type { PickerItem } from "~/utils/finding-types";

// Before a screenshot leaves the inventory somebody looks at exactly what goes: the copy with parts blacked out, or the
// picture as it is once they have said that nothing in it has to be hidden.
const props = defineProps<{ asset: AssetDetail; image: AssetImage; to: "finding" | "outside"; /** A picture without anything blacked out needs somebody's word. */ check: boolean }>();
const emit = defineEmits<{ done: []; closed: []; blackOut: [image: AssetImage] }>();
const open = ref(true);
watch(open, (o) => !o && emit("closed"));

const finding = ref<PickerItem | null>(null);
const found = ref<PickerItem[]>([]);
async function search(q: string): Promise<PickerItem[]> {
  const { items } = await $fetch(`/api/inventory/assets/${props.asset.id}/findings`, { query: { q } });
  found.value = items.map((f) => ({ value: f.id, label: [f.ref, f.title].filter(Boolean).join(" "), hint: f.engagement }));
  return found.value;
}
const caption = ref(props.image.caption);
const internal = ref(true);
const checked = ref(false);
const needsCheck = computed(() => props.check && !props.image.redacted);
const ready = computed(() => (!needsCheck.value || checked.value) && (props.to === "outside" || !!finding.value));
const busy = ref(false);
async function share() {
  if (!ready.value) return;
  busy.value = true;
  try {
    if (props.to === "outside") await api(`/api/inventory/images/${props.image.id}`, { method: "PATCH", body: { shared: true, checked: checked.value } });
    else await api(`/api/inventory/images/${props.image.id}/share`, { method: "POST", body: { findingId: finding.value!.value, caption: caption.value.trim(), internal: internal.value, checked: checked.value, copy: props.image.copy } });
    toast.success($t(props.to === "outside" ? "inventory.images.nowOutside" : "inventory.images.nowOnFinding"));
    emit("done");
    open.value = false;
  } catch {
    // Said already.
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <Dialog v-model:open="open" size="lg" :title="$t(to === 'outside' ? 'inventory.images.shareOutside' : 'inventory.images.toFinding')" :description="$t(to === 'outside' ? 'inventory.images.shareOutsideHelp' : 'inventory.images.toFindingHelp')">
    <div class="flex flex-col gap-4">
      <figure>
        <img :src="assetImageUrl(image, { light: true })" :alt="imageName(image)" class="mx-auto max-h-[38dvh] max-w-full rounded border border-line" />
        <figcaption class="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
          <span class="inline-flex items-center gap-1.5"><Icon :name="image.redacted ? 'eye-off' : 'triangle-alert'" :size="13" :class="!image.redacted && 'text-warning'" />{{ $t(image.redacted ? "inventory.images.thisCopy" : "inventory.images.asItIs") }}</span>
          <Button size="xs" icon="eye-off" @click="emit('blackOut', image)">{{ $t("inventory.images.blackOut") }}</Button>
        </figcaption>
      </figure>
      <template v-if="to === 'finding'">
        <div>
          <p class="mb-1.5 sk-label">{{ $t("inventory.images.finding") }}</p>
          <FindingSearchPicker :search="search" :value="finding?.value" :placeholder="$t('inventory.images.findFinding')" :empty="$t('inventory.images.noFindings')" width="w-[min(92vw,30rem)]" @select="(id) => (finding = found.find((f) => f.value === id) ?? null)">
            <Button class="w-full !justify-start" :icon="finding ? undefined : 'search'"><span class="truncate">{{ finding?.label ?? $t("inventory.images.findFinding") }}</span></Button>
          </FindingSearchPicker>
        </div>
        <TextField v-model="caption" :label="$t('inventory.images.caption')" :maxlength="500" />
        <Checkbox v-model="internal" :label="$t('inventory.images.internal')" />
      </template>
      <Checkbox v-if="needsCheck" v-model="checked" :label="$t('inventory.images.iChecked')" />
    </div>
    <template #footer>
      <Button variant="ghost" @click="open = false">{{ $t("app.common.cancel") }}</Button>
      <Button variant="primary" :loading="busy" :disabled="!ready" @click="share">{{ $t(to === "outside" ? "inventory.images.shareNow" : "inventory.images.addNow") }}</Button>
    </template>
  </Dialog>
</template>
