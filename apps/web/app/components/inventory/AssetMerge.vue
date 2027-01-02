<script setup lang="ts">
import { Button, Dialog, ErrorText, Icon, LoadingText, Tag, TextButton, toast } from "@flawtrail/ui";
import type { AssetType } from "@flawtrail/core/inventory";
import type { InternalApi } from "nitropack/types";

// Two that turn out to be the same one: choose the other, see what comes together and which values count, and merge.
const props = defineProps<{ asset: AssetDetail; customer: string }>();
const open = defineModel<boolean>("open", { default: false });
const emit = defineEmits<{ merged: [kept: string] }>();
type Preview = InternalApi["/api/inventory/assets/:id/merge"]["get"];
const MACHINES: readonly AssetType[] = ["ip", "host", "device"];
const types = computed(() => (MACHINES.includes(props.asset.type) ? MACHINES : [props.asset.type]));
const other = ref<{ id: string; type: AssetType; key: string; name: string; hostname: string } | null>(null);
const keep = ref<"this" | "other">("this");
const preview = ref<Preview | null>(null);
const error = ref("");
const busy = ref(false);
const every = ref(false);
watch(open, (on) => on && ([other.value, keep.value, preview.value, error.value, every.value] = [null, "this", null, "", false]));
let asked = 0;
watch([other, keep], async () => {
  error.value = "";
  const mine = ++asked;
  if (!other.value) return void (preview.value = null);
  try {
    const found = await api<Preview>(`/api/inventory/assets/${props.asset.id}/merge`, { query: { with: other.value.id, keep: keep.value }, quiet: true });
    if (mine === asked) preview.value = found;
  } catch (e) {
    if (mine === asked) [preview.value, error.value] = [null, errorMessage(e)];
  }
});
/** What is on the page is of the choice before, until the server has answered. */
const waits = computed(() => !!other.value && !error.value && preview.value?.kept.id !== (keep.value === "this" ? props.asset.id : other.value.id));
const COMES = ["services", "findings", "images", "notes", "dns", "relations", "certificates", "snapshots", "proposals"] as const;
const comes = computed(() => COMES.filter((k) => preview.value?.comes[k]).map((k) => $t(`inventory.merge.parts.${k}`, { count: preview.value!.comes[k] })));
const differ = computed(() => (preview.value?.fields ?? []).filter((f) => f.differ));
const rest = computed(() => (preview.value?.fields ?? []).filter((f) => !f.differ));
const text = (key: string, v: unknown) => (key === "system" && v === "" ? $t("inventory.review.hiddenValue") : key === "asn" && v ? `AS${String(v)}` : fieldText(v) || $t("inventory.review.empty"));
const choices = computed(() => (other.value ? [{ value: "this" as const, asset: props.asset }, { value: "other" as const, asset: other.value }] : []));
async function merge() {
  busy.value = true;
  error.value = "";
  try {
    const { id } = await api<{ id: string }>(`/api/inventory/assets/${props.asset.id}/merge`, { method: "POST", body: { with: other.value!.id, keep: keep.value }, quiet: true });
    toast.success($t("inventory.merge.done"), { description: $t("inventory.merge.doneHelp") });
    open.value = false;
    emit("merged", id);
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <Dialog v-model:open="open" size="lg" :title="$t('inventory.merge.title')" :description="$t('inventory.merge.help')">
    <div class="flex flex-col gap-5 text-sm">
      <template v-if="!other">
        <p><AssetName :asset="asset" /></p>
        <div>
          <p class="mb-1.5 font-medium text-ink">{{ $t("inventory.merge.choose") }}</p>
          <AssetPicker :customer="customer" :types="types" :except="[asset.id]" @pick="(a) => (other = a)" />
        </div>
      </template>
      <template v-else>
        <fieldset class="min-w-0">
          <legend class="mb-1.5 font-medium text-ink">{{ $t("inventory.merge.which") }}</legend>
          <div class="grid gap-2 sm:grid-cols-2">
            <label v-for="c in choices" :key="c.value" :class="['relative flex min-w-0 cursor-pointer items-start gap-2.5 rounded-md border px-3 py-2.5 has-focus-visible:outline-2 has-focus-visible:outline-offset-1 has-focus-visible:outline-(--sk-focus)', keep === c.value ? 'border-accent bg-accent-soft' : 'border-line hover:bg-hover']">
              <input v-model="keep" type="radio" name="keep" :value="c.value" class="mt-1 size-3.5 shrink-0 accent-(--sk-accent)" />
              <span class="min-w-0"><AssetName :asset="c.asset" /><span class="mt-0.5 block text-xs text-muted">{{ $t(keep === c.value ? "inventory.merge.remains" : "inventory.merge.goes") }}</span></span>
            </label>
          </div>
          <Button size="xs" variant="ghost" class="mt-1.5 -ml-2" @click="other = null">{{ $t("inventory.merge.another") }}</Button>
        </fieldset>
        <LoadingText v-if="!preview && !error">{{ $t("app.filter.loading") }}</LoadingText>
        <div v-else-if="preview" :class="['flex flex-col gap-5 transition-opacity', waits && 'opacity-50']">
          <section>
            <h3 class="font-medium text-ink">{{ $t("inventory.merge.comes") }}</h3>
            <p class="mt-1 text-ink-2">{{ comes.length ? comes.join(", ") : $t("inventory.merge.comesNothing") }}</p>
            <p v-if="preview.same.services" class="mt-0.5 text-muted">{{ $t("inventory.merge.same", { count: preview.same.services }) }}</p>
            <p v-if="preview.news.tags.length" class="mt-1.5 flex flex-wrap items-center gap-1.5 text-ink-2">{{ $t("inventory.merge.newTags") }}<Tag v-for="t in preview.news.tags" :key="t">{{ t }}</Tag></p>
            <p v-if="preview.exposure.kept !== preview.exposure.after" class="mt-1.5 flex flex-wrap items-center gap-x-3 text-ink-2">{{ $t("inventory.merge.newReach") }}<ExposureLabel :exposure="preview.exposure.after as 'unknown'" /></p>
          </section>
          <section v-if="differ.length || rest.length">
            <h3 class="font-medium text-ink">{{ differ.length ? $t("inventory.merge.differ", { count: differ.length }) : $t("inventory.merge.agree") }}</h3>
            <div v-if="differ.length || every" class="mt-2 rounded-md border border-line">
              <!-- In four columns the names are on top, and beside each value on a phone. -->
              <div class="hidden border-b border-line px-3 py-2 text-xs text-muted sm:grid sm:grid-cols-[8.5rem_1fr_1fr_1fr] sm:gap-x-4" aria-hidden="true"><span>{{ $t("inventory.merge.field") }}</span><span class="[overflow-wrap:anywhere]">{{ preview.kept.key }}</span><span class="[overflow-wrap:anywhere]">{{ preview.gone.key }}</span><span>{{ $t("inventory.merge.after") }}</span></div>
              <ul class="divide-y divide-line">
                <li v-for="f in every ? [...differ, ...rest] : differ" :key="f.key" class="gap-x-4 px-3 py-2 sm:grid sm:grid-cols-[8.5rem_1fr]">
                  <h4 class="text-ink-2 max-sm:font-medium max-sm:text-ink">{{ factName(f.key, f.label) }}</h4>
                  <dl class="grid gap-x-4 gap-y-1 max-sm:mt-1 sm:grid-cols-3">
                    <div v-for="(v, i) in [f.kept, f.gone, f.after]" :key="i" class="flex min-w-0 gap-x-3">
                      <dt class="shrink-0 text-muted max-sm:w-28 max-sm:[overflow-wrap:anywhere] sm:sr-only">{{ [preview.kept.key, preview.gone.key, $t("inventory.merge.after")][i] }}</dt>
                      <dd :class="['min-w-0 [overflow-wrap:anywhere]', i === 2 ? 'font-medium text-ink' : 'text-ink-2']">{{ text(f.key, v) }}</dd>
                    </div>
                  </dl>
                </li>
              </ul>
            </div>
            <TextButton v-if="rest.length && !every" class="mt-2" @click="every = true">{{ $t("inventory.merge.showAll", { count: rest.length }) }}</TextButton>
          </section>
          <p class="flex items-start gap-2 text-muted"><Icon name="undo-2" :size="15" class="mt-0.5 shrink-0" />{{ $t("inventory.merge.canUndo") }}</p>
        </div>
      </template>
      <ErrorText v-if="error">{{ error }}</ErrorText>
    </div>
    <template #footer>
      <Button variant="ghost" @click="open = false">{{ $t("app.common.cancel") }}</Button>
      <Button variant="primary" icon="git-merge" :loading="busy" :disabled="!preview || waits" @click="merge">{{ $t("inventory.merge.do") }}</Button>
    </template>
  </Dialog>
</template>
