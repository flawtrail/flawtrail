<script setup lang="ts">
import { Button, Dialog, Icon, Menu, toast, type MenuEntry } from "@flawtrail/ui";

// A screenshot in full, with all that is known about it beside it. The arrow keys go to the one before and after.
const props = defineProps<{ images: AssetImage[]; asset: AssetDetail; rules?: AssetImageRules }>();
const open = defineModel<boolean>("open", { default: false });
const shown = defineModel<string | null>("shown", { default: null });
const emit = defineEmits<{ changed: []; compare: [image: AssetImage]; blackOut: [image: AssetImage]; edit: [image: AssetImage]; share: [image: AssetImage, to: "finding" | "outside"] }>();

const at = computed(() => props.images.findIndex((i) => i.id === shown.value));
const image = computed(() => props.images[at.value] ?? null);
const go = (by: -1 | 1) => {
  const next = props.images[at.value + by];
  if (next) shown.value = next.id;
};
/** Only one who may see originals can ask for it, and then it is written down that they did. */
const original = ref("");
const hideOriginal = () => {
  if (original.value) URL.revokeObjectURL(original.value);
  original.value = "";
};
async function showOriginal(i: AssetImage) {
  try {
    const file = await originalImage(i);
    if (open.value && image.value?.id === i.id) original.value = URL.createObjectURL(file);
  } catch (e) {
    toast.error(errorMessage(e));
  }
}
onBeforeUnmount(hideOriginal);
/** Fits in the window, or as large as it is. */
const large = ref(false);
watch([shown, open], () => (hideOriginal(), (large.value = false)));

function onKey(e: KeyboardEvent) {
  if (!open.value || isWriting(e.target) || e.altKey || e.ctrlKey || e.metaKey) return;
  if (e.key === "ArrowLeft") go(-1);
  else if (e.key === "ArrowRight") go(1);
  else return;
  e.preventDefault();
}
onMounted(() => window.addEventListener("keydown", onKey));
onBeforeUnmount(() => window.removeEventListener("keydown", onKey));

const may = computed(() => props.asset.may);
async function patch(body: Record<string, unknown>, said: string) {
  await api(`/api/inventory/images/${image.value!.id}`, { method: "PATCH", body });
  toast.success(said);
  emit("changed");
}
const deleting = ref<"image" | "original" | null>(null);
const busy = ref(false);
async function remove() {
  const i = image.value!;
  busy.value = true;
  try {
    await api(deleting.value === "original" ? `/api/inventory/images/${i.id}/original` : `/api/inventory/images/${i.id}`, { method: "DELETE" });
    toast.success($t(deleting.value === "original" ? "inventory.images.originalDeleted" : "inventory.images.deleted"));
    if (deleting.value === "image") {
      const next = props.images[at.value + 1] ?? props.images[at.value - 1];
      if (next) shown.value = next.id;
      else open.value = false;
    }
    deleting.value = null;
    emit("changed");
  } finally {
    busy.value = false;
  }
}
const menu = computed<MenuEntry[]>(() => {
  const i = image.value;
  if (!i) return [];
  return [
    ...(props.images.length > 1 ? [{ label: $t("inventory.images.compare"), icon: "columns-2", onSelect: () => emit("compare", i) }] : []),
    { label: $t("app.common.download"), icon: "download", onSelect: () => void (location.href = assetImageUrl(i, { download: true })) },
    ...(may.value.originals && i.redacted ? [{ label: $t(original.value ? "inventory.images.showCopy" : "inventory.images.showOriginal"), icon: original.value ? "eye-off" : "eye", onSelect: () => (original.value ? hideOriginal() : void showOriginal(i)) }] : []),
    ...(may.value.edit
      ? [
          { separator: true as const },
          { label: $t("app.common.edit"), icon: "pencil-line", onSelect: () => emit("edit", i) },
          { label: $t(i.primary ? "inventory.images.notMain" : "inventory.images.makeMain"), icon: "star", onSelect: () => void patch({ primary: !i.primary }, $t(i.primary ? "inventory.images.isNotMain" : "inventory.images.isMain")) },
          ...(props.rules?.share || i.shared ? [i.shared ? { label: $t("inventory.images.stopSharing"), icon: "lock", onSelect: () => void patch({ shared: false }, $t("inventory.images.stopped")) } : { label: $t("inventory.images.shareOutside"), icon: "users", onSelect: () => emit("share", i, "outside") }] : []),
          { separator: true as const },
          ...(may.value.originals && i.redacted ? [{ label: $t("inventory.images.deleteOriginal"), icon: "trash-2", danger: true, onSelect: () => void (deleting.value = "original") }] : []),
          { label: $t("inventory.images.delete"), icon: "trash-2", danger: true, onSelect: () => void (deleting.value = "image") },
        ]
      : []),
  ];
});
</script>

<template>
  <Dialog v-model:open="open" size="2xl" :title="image ? imageName(image) : ''" body-class="p-0">
    <div v-if="image" class="grid border-t border-line md:grid-cols-[minmax(0,1fr)_19rem]">
      <div class="relative min-w-0 bg-sunken">
        <div :class="['sk-scroll grid max-h-[48dvh] min-h-44 place-items-center overflow-auto p-3 md:h-[68dvh] md:max-h-none', large && 'block']">
          <button type="button" :class="['block', large ? 'cursor-zoom-out' : 'max-h-full cursor-zoom-in']" :aria-label="$t(large ? 'inventory.images.fit' : 'inventory.images.actual')" @click="large = !large">
            <img :key="image.id + image.copy + original" :src="original || assetImageUrl(image, { light: !large })" :alt="imageName(image)" :width="image.width ?? undefined" :height="image.height ?? undefined" :class="large ? 'h-auto max-w-none' : 'h-auto max-h-[calc(48dvh-1.5rem)] w-auto max-w-full object-contain md:max-h-[calc(68dvh-1.5rem)]'" />
          </button>
        </div>
        <p v-if="original" class="absolute top-3 left-3 inline-flex items-center gap-1.5 rounded bg-raised px-2 py-1 text-xs font-medium text-warning shadow-sm"><Icon name="eye" :size="13" />{{ $t("inventory.images.isOriginal") }}</p>
      </div>
      <div class="min-w-0 p-5 [--fact-label:5.5rem]"><AssetImageFacts :image="image" /></div>
    </div>
    <template #footer>
      <span v-if="images.length > 1" class="mr-auto flex items-center gap-1">
        <Button variant="ghost" square icon="chevron-left" :disabled="at <= 0" :aria-label="$t('inventory.images.previous')" @click="go(-1)" />
        <span class="text-xs text-muted tabular-nums" aria-live="polite">{{ $t("inventory.images.position", { at: at + 1, total: images.length }) }}</span>
        <Button variant="ghost" square icon="chevron-right" :disabled="at >= images.length - 1" :aria-label="$t('inventory.images.next')" @click="go(1)" />
      </span>
      <Menu :items="menu" placement="top-end"><Button icon="ellipsis" variant="ghost" square :aria-label="$t('inventory.asset.more')" /></Menu>
      <Button v-if="may.edit" icon="eye-off" @click="emit('blackOut', image!)">{{ $t("inventory.images.blackOut") }}</Button>
      <Button v-if="may.edit && rules?.share" icon="link" @click="emit('share', image!, 'finding')">{{ $t("inventory.images.toFinding") }}</Button>
    </template>
  </Dialog>
  <Dialog :open="!!deleting" :title="$t(deleting === 'original' ? 'inventory.images.deleteOriginalTitle' : 'inventory.images.deleteTitle')" :description="$t(deleting === 'original' ? 'inventory.images.deleteOriginalHelp' : 'inventory.images.deleteHelp')" size="sm" @update:open="(o) => !o && (deleting = null)">
    <template #footer>
      <Button variant="ghost" @click="deleting = null">{{ $t("app.common.cancel") }}</Button>
      <Button variant="danger" :loading="busy" @click="remove">{{ $t("inventory.form.delete") }}</Button>
    </template>
  </Dialog>
</template>
