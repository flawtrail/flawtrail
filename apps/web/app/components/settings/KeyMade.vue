<script setup lang="ts">
// The new API key, shown this once, with something to paste so that nobody has
// to go anywhere else to finish.

const props = defineProps<{
  secret: string;
  rights: string[];
  expiresAt: string | null;
  /** Whose key it is. Null: the reader's own, which works only with the REST API. */
  agent: { name: string; owner: string } | null;
  /** It opens all that its owner can write in. Otherwise these. */
  all: boolean;
  codes: string[];
  /** Whose asset inventory it opens, when it has something to do there. */
  inventories: InventoriesOfKey;
  /** The address it is used at. */
  origin: string;
}>();

const worksIn = () => {
  if (props.all) return props.agent ? $t("settings.keys.worksInAll", { name: props.agent.owner }) : $t("settings.keys.ownWorksInAll");
  const { codes } = props;
  return codes.length ? $t("settings.keys.worksIn", { where: formatList(codes.length > 6 ? [...codes.slice(0, 5), $t("app.common.more", { count: codes.length - 5 })] : codes) }) : $t(props.rights.includes("engagements") ? "settings.keys.worksInOwn" : props.rights.includes("themes") ? "settings.keys.worksOnThemes" : "settings.keys.worksInNone");
};
const summary = computed(() => {
  const what = rightsInWords(props.rights);
  return [
    props.agent ? $t("settings.keys.itCan", { agent: props.agent.name, what }) : $t("settings.keys.ownCan", { what }),
    worksIn(),
    ...(usesInventory(props.rights) ? [$t("settings.keys.opensInventory", { whose: inventoriesInWords(props.inventories) })] : []),
    props.expiresAt ? $t("settings.keys.expiresOn", { date: formatDate(props.expiresAt, { day: "numeric", month: "long", year: "numeric" }) }) : $t("settings.keys.expiresNever"),
  ].join(" ");
});

type Way = "claude" | "mcp" | "script";
const way = ref<Way>(props.agent ? "claude" : "script");
const WAYS = computed(() => [
  { label: "Claude Code" /* stays English: a name */, value: "claude" as const },
  { label: $t("settings.keys.otherAgents"), value: "mcp" as const },
  { label: $t("settings.keys.script"), value: "script" as const },
]);
const snippet = computed(() => {
  const { secret, origin } = props;
  // It stays English: a command.
  if (way.value === "claude") return `claude mcp add --transport http flawtrail ${origin}/api/mcp \\\n  --header "Authorization: Bearer ${secret}"`;
  if (way.value === "mcp") return JSON.stringify({ mcpServers: { flawtrail: { type: "http", url: `${origin}/api/mcp`, headers: { Authorization: `Bearer ${secret}` } } } }, null, 2);
  return `export FLAWTRAIL_URL=${origin}\nexport FLAWTRAIL_TOKEN=${secret}\n\ncurl -H "Authorization: Bearer $FLAWTRAIL_TOKEN" $FLAWTRAIL_URL/api/v1/me`;
});
</script>

<template>
  <div class="flex flex-col gap-4">
    <Notice>{{ $t("settings.keys.onlyTime") }}</Notice>
    <Field :label="$t('settings.keys.key')">
      <div class="flex items-center gap-1.5">
        <code tabindex="0" class="sk-input flex min-w-0 flex-1 items-center overflow-x-auto whitespace-nowrap font-mono text-xs select-all">{{ secret }}</code>
        <Button variant="secondary" size="sm" icon="copy" @click="copyText(secret, $t('settings.keys.keyCopied'))">{{ $t("app.common.copy") }}</Button>
      </div>
    </Field>
    <p class="text-sm text-ink-2 [overflow-wrap:anywhere]">{{ summary }}</p>
    <div>
      <div class="mb-2 flex flex-wrap items-center justify-between gap-2">
        <Segmented v-if="agent" v-model="way" size="xs" :aria-label="$t('settings.keys.usedIn')" :options="WAYS" />
        <p v-else class="sk-label">{{ $t("settings.keys.script") }}</p>
        <Button size="xs" variant="ghost" icon="copy" @click="copyText(snippet, $t(way === 'mcp' ? 'settings.keys.settingsCopied' : 'account.apps.commandCopied'))">{{ $t("app.common.copy") }}</Button>
      </div>
      <CodeSample class="max-h-56">{{ snippet }}</CodeSample>
      <p class="mt-1.5 text-xs text-muted">{{ $t(`settings.keys.${way}Help`) }}</p>
      <p v-if="!agent" class="mt-1.5 text-xs text-muted">{{ $t("settings.keys.notForAi") }}</p>
    </div>
  </div>
</template>
