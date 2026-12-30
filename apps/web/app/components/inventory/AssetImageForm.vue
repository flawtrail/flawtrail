<script setup lang="ts">
import { Button, DatePicker, Dialog, Icon, Select, TextField, toast } from "@flawtrail/ui";

// Adds a screenshot to an asset, or changes what is said about one. The picture stays here until it is saved, so something
// in it can be blacked out before anybody else has it.
const props = defineProps<{ asset: AssetDetail; rules: AssetImageRules; /** Already chosen, by pasting or dropping it. */ picked?: File | null; image?: AssetImage; service?: string }>();
const emit = defineEmits<{ done: [id: string]; closed: [] }>();

const open = ref(true);
watch(open, (o) => !o && emit("closed"));
const local = (at: Date) => ({ day: `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, "0")}-${String(at.getDate()).padStart(2, "0")}`, time: `${String(at.getHours()).padStart(2, "0")}:${String(at.getMinutes()).padStart(2, "0")}` });
const captured = props.image?.capturedAt ? local(new Date(props.image.capturedAt)) : { day: "", time: "" };
const draft = reactive({ caption: props.image?.caption ?? "", url: props.image?.url ?? "", service: props.image?.service?.id ?? props.service ?? "", ...captured });
const services = computed(() => [{ value: "", label: $t("inventory.notes.whole") }, ...props.asset.services.map((s) => ({ value: s.id, label: [`${s.port}/${s.transport}`, serviceName(s.name)].filter(Boolean).join(" ") }))]);

const file = shallowRef<File | null>(null);
const picker = ref<HTMLInputElement | null>(null);
const dragging = ref(false);
const preview = computed(() => (file.value ? URL.createObjectURL(file.value) : null));
watch(preview, (_n, old) => old && URL.revokeObjectURL(old));
onBeforeUnmount(() => preview.value && URL.revokeObjectURL(preview.value));

function choose(f: File | null | undefined) {
  if (!f) return;
  if (!isImageFile(f, props.rules)) return void toast.error($t("inventory.images.notOne", { name: f.name }), { description: $t("inventory.images.formats", { formats: imageFormats(props.rules), max: props.rules.maxMb }) });
  file.value = f;
  draft.caption ||= captionFrom(f.name);
  if (!draft.day) Object.assign(draft, local(new Date(f.lastModified)));
}
choose(props.picked);
async function markUp() {
  const f = await markUpFile(file.value!, { action: $t("inventory.images.useThis"), maxBytes: props.rules.maxMb * 1024 * 1024 });
  if (f) file.value = f;
}
function onPaste(e: ClipboardEvent) {
  const f = [...(e.clipboardData?.files ?? [])][0];
  if (!f || props.image) return;
  e.preventDefault();
  choose(f);
}
onMounted(() => window.addEventListener("paste", onPaste));
onBeforeUnmount(() => window.removeEventListener("paste", onPaste));

const busy = ref(false);
const ready = computed(() => !!props.image || !!file.value);
/** Down to the second, as it came, unless somebody wrote another time. */
function capturedAt(): string | null {
  if (props.image?.capturedAt && draft.day === captured.day && draft.time === captured.time) return props.image.capturedAt;
  return draft.day ? new Date(`${draft.day}T${draft.time || "12:00"}`).toISOString() : null;
}
async function save() {
  if (!ready.value || busy.value) return;
  busy.value = true;
  const about = { caption: draft.caption.trim(), url: draft.url.trim(), serviceId: draft.service || null, capturedAt: capturedAt() };
  try {
    if (props.image) {
      await $fetch(`/api/inventory/images/${props.image.id}`, { method: "PATCH", body: about });
      toast.success($t("inventory.form.saved"));
      emit("done", props.image.id);
    } else {
      const { id, already } = await sendImage(props.asset.id, file.value!, about);
      // A new one shows by itself in the gallery.
      if (already) toast.info($t("inventory.images.already"));
      emit("done", id);
    }
    open.value = false;
  } catch (e) {
    toast.error($t("inventory.images.notSaved"), { description: errorMessage(e) });
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <Dialog v-model:open="open" stay size="lg" :title="$t(image ? 'inventory.images.edit' : 'inventory.images.add')">
    <form id="asset-image" class="flex flex-col gap-4" @submit.prevent="save">
      <div
        v-if="!image"
        :class="['grid min-h-36 place-items-center rounded-md border border-dashed px-4 py-5 text-center transition-colors', dragging ? 'border-accent bg-accent-soft' : 'border-line-strong']"
        @dragover.prevent="dragging = true"
        @dragleave="dragging = false"
        @drop.prevent="(e) => ((dragging = false), choose(e.dataTransfer?.files?.[0]))"
      >
        <div v-if="preview" class="flex flex-col items-center gap-3">
          <img :src="preview" alt="" class="max-h-56 max-w-full rounded border border-line" />
          <div class="flex flex-wrap justify-center gap-2">
            <Button size="xs" icon="eye-off" @click="markUp">{{ $t("inventory.images.blackOut") }}</Button>
            <TakePicture size="xs" variant="ghost" again @taken="choose" />
            <Button size="xs" variant="ghost" @click="picker?.click()">{{ $t("inventory.images.another") }}</Button>
          </div>
        </div>
        <div v-else class="flex flex-col items-center gap-2 text-sm text-muted">
          <Icon name="image-plus" :size="22" class="text-faint" />
          <p class="pointer-coarse:hidden">{{ $t("inventory.images.drop") }}</p>
          <div class="flex flex-wrap justify-center gap-2"><TakePicture @taken="choose" /><Button size="sm" @click="picker?.click()">{{ $t("inventory.images.choose") }}</Button></div>
          <p class="text-xs">{{ $t("inventory.images.formats", { formats: imageFormats(rules), max: rules.maxMb }) }}</p>
        </div>
        <input ref="picker" type="file" :accept="imageAccept(rules)" class="hidden" tabindex="-1" @change="choose(($event.target as HTMLInputElement).files?.[0])" />
      </div>
      <TextField v-model="draft.caption" :label="$t('inventory.images.caption')" :maxlength="300" :placeholder="$t('inventory.images.captionPlaceholder')" />
      <div class="grid gap-4 sm:grid-cols-2">
        <Select v-if="services.length > 1" v-model="draft.service" :label="$t('inventory.notes.about')" :options="services" />
        <TextField v-model="draft.url" :label="$t('inventory.images.url')" :maxlength="2000" placeholder="https://portal.example.com/login" input-class="font-mono" />
        <DatePicker v-model="draft.day" :label="$t('inventory.images.captured')" />
        <TextField v-model="draft.time" type="time" :label="$t('inventory.images.time')" :disabled="!draft.day" />
      </div>
    </form>
    <template #footer>
      <Button variant="ghost" @click="open = false">{{ $t("app.common.cancel") }}</Button>
      <Button variant="primary" type="submit" form="asset-image" :loading="busy" :disabled="!ready">{{ $t(image ? "inventory.form.save" : "inventory.images.add") }}</Button>
    </template>
  </Dialog>
</template>
