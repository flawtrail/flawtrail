<script setup lang="ts">
import { Button, Dialog, Notice, toast } from "@flawtrail/ui";

// The keys behind one setting of a plugin. Flawtrail made them and uses them
// for the plugin, which never sees them. An administrator can save a copy, and
// use one again after something was lost.
const props = defineProps<{ plugin: PluginDetail; field: Pick<PluginSetting, "key" | "label">; /** The version in use has no setting for them, so they can only be saved. */ unused?: boolean }>();
const emit = defineEmits<{ changed: [] }>();

const keys = computed(() => props.plugin.keys[props.field.key]);
const address = computed(() => `/api/plugins/${props.plugin.id}/keys/${props.field.key}`);
const busy = ref(false);
async function during(work: () => Promise<void>) {
  if (busy.value) return;
  busy.value = true;
  try {
    await work();
    emit("changed");
  } catch {
    // Said already.
  } finally {
    busy.value = false;
  }
}

const save = () =>
  during(async () => {
    const { name, file } = await api<{ name: string; file: string }>(`${address.value}/copy`, { method: "POST" });
    saveFile(new Blob([file], { type: "application/json" }), name);
    toast.success($t("plugins.keys.saved"), { description: $t("plugins.keys.savedHelp") });
  });

const replacing = ref(false);
const replace = () =>
  during(async () => {
    await api(address.value, { method: "POST", body: { file: null } });
    replacing.value = false;
    toast.success($t("plugins.keys.replaced"), { description: $t("plugins.keys.replacedHelp") });
  });

const input = useTemplateRef<HTMLInputElement>("input");
const picked = ref<File | null>(null);
function pick(e: Event) {
  const el = e.target as HTMLInputElement;
  picked.value = el.files?.[0] ?? null;
  el.value = "";
}
const use = () =>
  during(async () => {
    await api(address.value, { method: "POST", body: { file: await picked.value!.text() } });
    picked.value = null;
    toast.success($t("plugins.keys.used"));
  });
const day = (d: string) => formatDate(d, { day: "numeric", month: "long", year: "numeric" });
</script>

<template>
  <div v-if="keys" class="flex flex-col gap-4">
    <Notice v-if="keys.broken" tone="danger" icon="circle-alert">{{ $t(unused ? "plugins.keys.brokenUnused" : "plugins.keys.broken") }}</Notice>
    <template v-else>
      <div>
        <p :id="`${field.key}-signing`" class="mb-1.5 text-sm font-medium text-ink">{{ $t("plugins.keys.signing") }}</p>
        <div class="flex items-center gap-1">
          <code class="sk-input flex min-w-0 flex-1 items-center overflow-hidden font-mono text-xs select-all" :aria-labelledby="`${field.key}-signing`"><span class="truncate">{{ keys.signing }}</span></code>
          <Button variant="secondary" size="sm" icon="copy" @click="copyText(keys.signing, $t('plugins.keys.keyCopied'))">{{ $t("plugins.keys.copyKey") }}</Button>
        </div>
        <p class="sk-help mt-1.5">{{ $t("plugins.keys.signingHelp", { name: plugin.name }) }}</p>
      </div>
      <p class="text-sm text-ink-2">{{ $t("plugins.keys.made", { day: day(keys.made) }) }}{{ keys.older ? ` ${$t("plugins.keys.older", { count: keys.older })}` : "" }}</p>
      <Notice v-if="!keys.copied" tone="warning" icon="triangle-alert">{{ $t("plugins.keys.noCopy", { name: plugin.name }) }}</Notice>
      <p v-else class="text-sm text-muted">{{ $t("plugins.keys.copied", { day: day(keys.copied) }) }}</p>
    </template>
    <div class="flex flex-wrap gap-2">
      <Button v-if="!keys.broken" :variant="keys.copied ? 'secondary' : 'primary'" size="sm" icon="download" :loading="busy && !replacing && !picked" @click="save">{{ $t("plugins.keys.save") }}</Button>
      <Button v-if="!unused" variant="secondary" size="sm" icon="upload" @click="input?.click()">{{ $t("plugins.keys.use") }}</Button>
      <Button v-if="!keys.broken && !unused" variant="secondary" size="sm" icon="refresh-cw" @click="replacing = true">{{ $t("plugins.keys.replace") }}</Button>
      <input ref="input" type="file" accept=".json,application/json" class="hidden" :aria-label="$t('plugins.keys.file', { label: field.label })" @change="pick" />
    </div>

    <Dialog v-model:open="replacing" :title="$t('plugins.keys.replaceTitle')" size="sm">
      <p class="text-sm text-ink-2">{{ $t("plugins.keys.replaceText", { name: plugin.name }) }}</p>
      <template #footer>
        <Button variant="ghost" @click="replacing = false">{{ $t("app.common.cancel") }}</Button>
        <Button variant="primary" :loading="busy" @click="replace">{{ $t("plugins.keys.replaceDo") }}</Button>
      </template>
    </Dialog>
    <Dialog :open="!!picked" :title="$t('plugins.keys.useTitle')" size="sm" @update:open="(v) => !v && (picked = null)">
      <p class="text-sm text-ink-2">
        <TextParts text="plugins.keys.useText"><template #file><strong class="font-semibold text-ink [overflow-wrap:anywhere]">{{ picked?.name }}</strong></template></TextParts>
      </p>
      <template #footer>
        <Button variant="ghost" @click="picked = null">{{ $t("app.common.cancel") }}</Button>
        <Button variant="primary" :loading="busy" @click="use">{{ $t("plugins.keys.useDo") }}</Button>
      </template>
    </Dialog>
  </div>
</template>
