<script setup lang="ts">
import { OPEN_ENGAGEMENTS, TOKEN_RIGHTS, type TokenRight } from "@flawtrail/core";
import type { InternalApi } from "nitropack/types";

// Makes a token in one go: the agent too when there is none yet, what the token
// may do, where it works and for how long. Then it shows the token with
// something to paste, so nobody has to go anywhere else to finish.

type Agent = InternalApi["/api/agents"]["get"][number];
type Options = InternalApi["/api/agents/options"]["get"];
type Token = InternalApi["/api/agents/:id/tokens"]["post"];

const props = defineProps<{
  /** Null: the agent is made too. */
  agent: Agent | null;
  options: Options | null;
  /** The address it is used at. */
  origin: string;
}>();
const open = defineModel<boolean>("open", { default: false });
const emit = defineEmits<{ made: [agentId: string] }>();

const { user: me } = useMe();
const ENDS = computed(() => [
  { label: $t("settings.tokens.ends30"), value: "30" },
  { label: $t("settings.tokens.ends90"), value: "90" },
  { label: $t("settings.tokens.endsYear"), value: "365" },
  { label: $t("settings.tokens.endsNever"), value: "never" },
]);

const form = reactive({ agentName: "", ownerId: "", name: "", rights: [] as TokenRight[], picked: [] as string[], later: true, ends: "90" });
const find = ref("");
const busy = ref(false);
const made = ref<{ agent: string; token: Token } | null>(null);

const isOpen = (status: string) => (OPEN_ENGAGEMENTS as readonly string[]).includes(status);
/** What the agent is on already comes first. */
const own = computed(() => (props.agent?.engagements ?? []).filter((e) => isOpen(e.status)));
const isOwn = (id: string) => own.value.some((e) => e.id === id);
const engagements = computed(() => {
  const more = props.options?.engagements ?? [];
  return [...own.value.map((e) => ({ customer: null, keptFromAi: false, ...more.find((m) => m.id === e.id), id: e.id, code: e.code, title: e.title })), ...more.filter((e) => !isOwn(e.id))];
});
/** It is on something that this person can't open, so they choose where its token works. */
const mustChoose = computed(() => !!props.agent?.beyond);

watch(open, (now) => {
  // The secret is dropped from memory as soon as the dialog closes.
  made.value = null;
  if (!now) return;
  const n = props.agent?.tokens.length ?? 0;
  Object.assign(form, {
    agentName: "",
    ownerId: me.value?.id ?? "",
    name: props.agent && n ? `${props.agent.name} ${n + 1}` : $t("settings.tokens.first"),
    rights: ["findings", "log", "imports"],
    picked: own.value.map((e) => e.id),
    later: !mustChoose.value,
    ends: "90",
  });
  find.value = "";
});

const leader = computed(() => (props.agent ? props.agent.owner : (props.options?.people.find((p) => p.id === form.ownerId) ?? null)));
/** Why this token can't be one that makes engagements. */
const cantMake = computed(() => {
  if (props.options && !props.options.plans) return $t("settings.tokens.youMayNotPlan");
  if (!leader.value) return $t("settings.tokens.nobodyLeads");
  if (!leader.value.plans) return $t("settings.tokens.leaderMayNotPlan", { name: leader.value.name });
  return leader.value.reachesMore ? $t("settings.tokens.leaderReachesMore", { name: leader.value.name }) : "";
});
const rights = computed(() => TOKEN_RIGHTS.filter((r) => form.rights.includes(r) && (r !== "engagements" || !cantMake.value)));
const allow = (r: TokenRight, on: boolean) => (form.rights = on ? [...form.rights, r] : form.rights.filter((x) => x !== r));
const helpOf = (r: TokenRight) => (r === "engagements" ? cantMake.value || $t("settings.tokens.engagementsHelp", { name: leader.value?.name ?? "" }) : $t(`settings.tokens.${r}Help`));

const always = (id: string) => form.later && isOwn(id);
const isPicked = (id: string) => always(id) || form.picked.includes(id);
const pick = (id: string, on: boolean) => (form.picked = on ? [...form.picked, id] : form.picked.filter((x) => x !== id));
const picked = computed(() => engagements.value.filter((e) => isPicked(e.id)));
const shown = computed(() => {
  const words = find.value.toLowerCase().split(/\s+/).filter(Boolean);
  return engagements.value.filter((e) => words.every((w) => `${e.code} ${e.title} ${e.customer ?? ""}`.toLowerCase().includes(w)));
});
const about = (e: (typeof engagements.value)[number]) => [e.code, e.customer, isOwn(e.id) && $t("settings.tokens.onTeam"), e.keptFromAi && $t("settings.tokens.keptFromAi")].filter(Boolean).join(", ");
/** Those it wouldn't get to without this: a person decides that here. */
const keptFromAi = computed(() => picked.value.filter((e) => e.keptFromAi && !isOwn(e.id)).map((e) => e.code));

const ready = computed(() => (props.agent ? !!form.name.trim() : !!form.agentName.trim() && !!form.ownerId) && (form.later || !!picked.value.length || rights.value.includes("engagements")));
async function make() {
  if (!ready.value || busy.value) return;
  busy.value = true;
  const token = {
    name: form.name.trim(),
    rights: rights.value,
    everywhere: form.later,
    engagementIds: picked.value.map((e) => e.id),
    ...(form.ends !== "never" && { expiresInDays: Number(form.ends) }),
  };
  try {
    if (props.agent) made.value = { agent: props.agent.name, token: await api<Token>(`/api/agents/${props.agent.id}/tokens`, { method: "POST", body: token }) };
    else {
      const a = await api<{ id: string; name: string; token: Token }>("/api/agents", { method: "POST", body: { name: form.agentName.trim(), ownerId: form.ownerId, token } });
      made.value = { agent: a.name, token: a.token };
      emit("made", a.id);
      return;
    }
    emit("made", props.agent.id);
  } finally {
    busy.value = false;
  }
}

// ── The token, and what to do with it ──
const summary = computed(() => {
  if (!made.value) return "";
  const { agent, token } = made.value;
  const codes = picked.value.map((e) => e.code);
  const makes = token.rights.includes("engagements");
  const where = codes.length ? $t("settings.tokens.worksIn", { where: formatList(codes.length > 6 ? [...codes.slice(0, 5), $t("app.common.more", { count: codes.length - 5 })] : codes) }) : makes ? $t("settings.tokens.worksInOwn") : $t("settings.tokens.worksNowhere");
  const ends = token.expiresAt ? $t("settings.tokens.endsOn", { date: formatDate(token.expiresAt, { day: "numeric", month: "long", year: "numeric" }) }) : $t("settings.tokens.endsWhenRevoked");
  return `${$t("settings.tokens.itMay", { agent, what: rightsInWords(token.rights) })} ${where} ${ends}`;
});
type Way = "claude" | "mcp" | "script";
const way = ref<Way>("claude");
const WAYS = computed(() => [
  { label: "Claude Code" /* stays English: a name */, value: "claude" as const },
  { label: $t("settings.tokens.otherAgents"), value: "mcp" as const },
  { label: $t("settings.tokens.script"), value: "script" as const },
]);
const snippet = computed(() => {
  const secret = made.value?.token.secret ?? "";
  // It stays English: a command.
  if (way.value === "claude") return `claude mcp add --transport http flawtrail ${props.origin}/api/mcp \\\n  --header "Authorization: Bearer ${secret}"`;
  if (way.value === "mcp") return JSON.stringify({ mcpServers: { flawtrail: { type: "http", url: `${props.origin}/api/mcp`, headers: { Authorization: `Bearer ${secret}` } } } }, null, 2);
  return `export FLAWTRAIL_URL=${props.origin}\nexport FLAWTRAIL_TOKEN=${secret}\n\ncurl -H "Authorization: Bearer $FLAWTRAIL_TOKEN" $FLAWTRAIL_URL/api/v1/engagements`;
});
async function copy(text: string, said: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast.success(said);
  } catch {
    toast.error($t("app.common.copyFailed"), { description: $t("account.apps.copyByHand") });
  }
}
</script>

<template>
  <Dialog v-model:open="open" :title="made ? $t('settings.tokens.copyNow') : agent ? $t('settings.tokens.newFor', { agent: agent.name }) : $t('settings.tokens.newAgent')" size="lg" :stay="!!made">
    <form v-if="!made" class="flex flex-col gap-5" @submit.prevent="make">
      <div class="grid gap-x-5 gap-y-4 sm:grid-cols-2">
        <template v-if="agent">
          <TextField v-model="form.name" :label="$t('settings.tokens.name')" :help="$t('settings.tokens.nameHelp')" autofocus required :maxlength="80" />
        </template>
        <template v-else>
          <TextField v-model="form.agentName" :label="$t('app.common.name')" :placeholder="$t('settings.tokens.agentExample')" :help="$t('settings.tokens.agentHelp')" autofocus required :maxlength="120" />
          <Select v-model="form.ownerId" :label="$t('settings.tokens.lookedAfterBy')" :options="(options?.people ?? []).map((p) => ({ label: p.name, value: p.id, description: p.title || undefined }))" :help="$t('settings.tokens.lookedAfterHelp')" />
        </template>
        <Select v-if="agent" v-model="form.ends" :label="$t('settings.tokens.ends')" :options="ENDS" :help="$t('settings.tokens.endsHelp')" />
      </div>

      <div class="grid gap-5 sm:grid-cols-2">
        <fieldset class="min-w-0">
          <legend class="sk-label mb-1.5">{{ $t("settings.tokens.mayDo") }}</legend>
          <div class="divide-y divide-line rounded-xl border border-line">
            <Checkbox :model-value="true" disabled :label="$t('settings.tokens.read')" :help="$t('settings.tokens.readHelp')" class="px-3.5 py-2.5" />
            <Checkbox
              v-for="r in TOKEN_RIGHTS"
              :key="r"
              :model-value="rights.includes(r)"
              :disabled="r === 'engagements' && !!cantMake"
              :label="$t(`settings.tokens.${r}`)"
              :help="helpOf(r)"
              class="px-3.5 py-2.5"
              @update:model-value="(on) => allow(r, on)"
            />
          </div>
        </fieldset>

        <fieldset class="flex min-w-0 flex-col">
          <legend class="sk-label mb-1.5">{{ $t("settings.tokens.where") }}</legend>
          <div class="flex min-h-0 flex-1 flex-col rounded-xl border border-line">
            <div v-if="engagements.length > 6" class="border-b border-line p-2">
              <TextField v-model="find" icon="search" :placeholder="$t('settings.tokens.find')" :aria-label="$t('settings.tokens.find')" />
            </div>
            <!-- As tall as what is beside it, and on a phone short enough to get past. -->
            <div class="min-h-24 flex-1 divide-y divide-line overflow-y-auto max-sm:max-h-64 sm:basis-0">
              <Checkbox
                v-for="e in shown"
                :key="e.id"
                :model-value="isPicked(e.id)"
                :disabled="always(e.id)"
                :label="e.title"
                :help="about(e)"
                class="px-3.5 py-2.5"
                @update:model-value="(on) => pick(e.id, on)"
              />
              <LoadingText v-if="!options" class="px-3.5 py-3" />
              <p v-else-if="!shown.length" class="px-3.5 py-3 text-sm text-muted">{{ engagements.length ? $t("settings.tokens.noMatch") : $t("settings.tokens.noneYet") }}</p>
            </div>
            <Switch v-model="form.later" :disabled="mustChoose" :label="$t('settings.tokens.later')" :help="mustChoose ? $t('settings.tokens.beyond') : $t(form.later ? 'settings.tokens.laterHelp' : rights.includes('engagements') ? 'settings.tokens.onlyTheseAndOwn' : 'settings.tokens.onlyThese')" class="border-t border-line px-3.5 py-2.5" />
          </div>
        </fieldset>
      </div>

      <Notice v-if="keptFromAi.length">{{ $t("settings.tokens.keptFromAiAbout", { codes: formatList(keptFromAi) }) }}</Notice>
      <div v-if="!agent" class="grid gap-x-5 sm:grid-cols-2">
        <Select v-model="form.ends" :label="$t('settings.tokens.ends')" :options="ENDS" :help="$t('settings.tokens.endsHelp')" />
      </div>
      <!-- Enter in a field makes it too. -->
      <button type="submit" class="hidden" tabindex="-1" aria-hidden="true" />
    </form>

    <div v-else class="flex flex-col gap-4">
      <Notice>{{ $t("settings.tokens.onlyTime") }}</Notice>
      <Field :label="$t('settings.tokens.token')">
        <div class="flex items-center gap-1.5">
          <code class="sk-input flex min-w-0 flex-1 items-center overflow-x-auto whitespace-nowrap font-mono text-xs select-all">{{ made.token.secret }}</code>
          <Button variant="secondary" size="sm" icon="copy" @click="copy(made.token.secret, $t('settings.tokens.tokenCopied'))">{{ $t("app.common.copy") }}</Button>
        </div>
      </Field>
      <p class="text-sm text-ink-2 [overflow-wrap:anywhere]">{{ summary }}</p>
      <div>
        <div class="mb-2 flex flex-wrap items-center justify-between gap-2">
          <Segmented v-model="way" size="xs" :options="WAYS" />
          <Button size="xs" variant="ghost" icon="copy" @click="copy(snippet, $t(way === 'mcp' ? 'settings.tokens.settingsCopied' : 'account.apps.commandCopied'))">{{ $t("app.common.copy") }}</Button>
        </div>
        <CodeSample class="max-h-56">{{ snippet }}</CodeSample>
        <p class="mt-1.5 text-xs text-muted">{{ $t(`settings.tokens.${way}Help`) }}</p>
      </div>
    </div>

    <template #footer>
      <template v-if="!made">
        <Button variant="ghost" @click="open = false">{{ $t("app.common.cancel") }}</Button>
        <Button variant="primary" :loading="busy" :disabled="!ready" @click="make">{{ agent ? $t("settings.tokens.make") : $t("settings.tokens.makeBoth") }}</Button>
      </template>
      <Button v-else variant="primary" @click="open = false">{{ $t("app.common.done") }}</Button>
    </template>
  </Dialog>
</template>
