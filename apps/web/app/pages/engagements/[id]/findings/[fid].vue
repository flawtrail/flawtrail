<script setup lang="ts">
import { DEFAULT_THEME_TOKENS, NARRATIVE_FIELDS, SEVERITIES, SEVERITY_META, emptyFields, emptySections, findingTodos, type DocNode, type NarrativeField, type ThemeTokens } from "@flawtrail/core";
import { provideEditorEnv } from "@flawtrail/editor";
import { createRenderContext } from "@flawtrail/renderer";
import { AvatarStack, Button, Dialog, Icon, Menu, Spinner, Tabs, TextArea, Tooltip, type MenuEntry } from "@flawtrail/ui";
import { onKeyStroke, useElementSize } from "@vueuse/core";
import type { ActivityItem, FindingDetail, FindingPatch, FindingThread, ThreadDraft } from "~/utils/finding-types";

// A finding, inside its engagement: the write-up on the left (four live
// fields, evidence, discussion), the facts and the workflow on the right.
// Everyone on the team edits at once; QA moves it from draft to ready;
// after release the remediation panel tracks the fix.

const route = useRoute();
const fid = computed(() => String(route.params.fid));
const { engagement, refresh: refreshEngagement } = useEngagement();
const { load: loadWaiting } = useWaiting();
const base = computed(() => `/engagements/${engagement.value.id}`);
const { me } = useMe();
const { data: ws, load: loadWorkspace } = useWorkspace();

const [finding, comments, reportTheme, assetList] = await Promise.all([
  useFetch<FindingDetail>(() => `/api/findings/${fid.value}`, { key: `finding-${fid.value}` }),
  useFetch<{ items: FindingThread[]; canComment: boolean; canSeeInternal: boolean }>(() => `/api/findings/${fid.value}/threads`, { key: `finding-threads-${fid.value}` }),
  useFetch<{ name: string; tokens: ThemeTokens | null }>(() => `/api/findings/${fid.value}/theme`, { key: `finding-theme-${fid.value}` }),
  // Fetched here, and not where they are shown: what opens from there would come out in another order on the server.
  useFetch<FindingAssetList>(() => `/api/findings/${fid.value}/assets`, { key: `finding-assets-${fid.value}` }),
  loadWorkspace(),
]);
const { data: theme } = canFail(reportTheme);
const { data: assets, refresh: refreshAssets } = canFail(assetList);
const registry = useComponentRegistry(() => theme.value?.tokens);
const { data, refresh } = mustLoad(finding);
const { data: threadData, refresh: refreshThreads } = mustLoad(comments);
const f = computed(() => data.value!);
if (f.value.access.view !== "full") await navigateTo(`/findings/${f.value.id}`, { replace: true });
else if (f.value.engagement.id !== engagement.value.id) await navigateTo(`/engagements/${f.value.engagement.id}/findings/${f.value.id}`, { replace: true });
useHead(() => ({ title: `${f.value.ref ?? "Triage"} ${f.value.title}` }));
useFindingIcon(() => f.value.status);

const access = computed(() => f.value.access);
const released = computed(() => !!f.value.releasedAt);
const lang = computed(() => f.value.engagement.language);

// ── Live room ───────────────────────────────────────────────────────
const room = computed(() => (access.value.canEdit ? `finding:${fid.value}` : null));
const provider = useRoom(room, () => void showOthersChanges());
const peers = computed(() => {
  const live = provider.value?.peers.value;
  if (live) return live;
  return f.value.presence.filter((p) => p.id !== me.value?.user?.id).map((p) => ({ id: p.id, name: p.name, color: colorFor(p.id) }));
});
const sync = computed(() => (provider.value ? saveState(provider.value) : null));

// ── Editor environment ──────────────────────────────────────────────
const spelling = useSpelling(() => engagementNames(engagement.value));
const activeField = ref<NarrativeField>("description");
const fieldRefs: Partial<Record<NarrativeField, { openAi: () => void; goToTodo: (n: number) => Promise<void> } | null>> = {};
const discussion = ref<{ start: (d: ThreadDraft) => void } | null>(null);
const tab = ref<"discussion" | "activity">("discussion");

const aiStatus = ref<{ enabled: boolean; blockedLabels: string[]; sendsContext: boolean; notice: string } | null>(null);
onMounted(async () => {
  if (me.value?.ai?.enabled) aiStatus.value = await $fetch<typeof aiStatus.value>("/api/ai/status").catch(() => null);
});
const aiEnabled = computed(() => {
  const s = aiStatus.value;
  const e = engagement.value;
  return !!s?.enabled && access.value.canEdit && !e.aiExcluded && !(e.label && s.blockedLabels.includes(e.label));
});
const ai = computed(() => (aiEnabled.value ? { findingId: f.value.id, sendsContext: !!aiStatus.value?.sendsContext, notice: aiStatus.value?.notice ?? "" } : null));

const renderCtx = computed(() => createRenderContext({ tokens: theme.value?.tokens ?? DEFAULT_THEME_TOKENS, components: registry.value, fieldDefs: (ws.value?.fields ?? []) as never, mode: "editor", meta: { language: lang.value }, assetUrl: lightAssetUrl, missing: missingComponentText }));
provideEditorEnv({
  components: registry,
  themeName: computed(() => theme.value?.name ?? ""),
  renderCtx,
  snippets: computed(() => ws.value?.snippets ?? []),
  assetUrl: lightAssetUrl,
  upload: (file: File) => pictureForText(file, f.value.engagement.id),
  comment: async (quote: string) => {
    tab.value = "discussion";
    await nextTick();
    discussion.value?.start({ field: activeField.value, quote });
    return null;
  },
  ai: () => fieldRefs[activeField.value]?.openAi(),
  aiEnabled,
  spelling: spelling.env,
  todoWords: computed(() => ws.value?.todoWords ?? []),
});

// ── What is unfinished ──────────────────────────────────────────────
/** The write-up as it is on the screen: it reaches the database a moment later. */
const typed = shallowRef<Partial<Record<NarrativeField, DocNode>>>({});
const texts = computed(() => ({ ...f.value, ...typed.value }));
const labelOf = Object.fromEntries(NARRATIVE_FIELDS.map((n) => [n.key, n.label])) as Record<NarrativeField, string>;
const unfinished = computed(() => {
  const todos = findingTodos(texts.value, ws.value?.todoWords ?? []);
  return [
    ...todos.map((t, i) => ({ section: t.section, n: i - todos.findIndex((x) => x.section === t.section), where: labelOf[t.section], text: t.text })),
    ...emptySections(texts.value).map((section) => ({ section, n: 0, where: labelOf[section], text: "" })),
  ];
});
function goToUnfinished(i: number) {
  const at = unfinished.value[i];
  if (at) void fieldRefs[at.section]?.goToTodo(at.n);
}
function leaveAdvice(i: number) {
  advice.value = null;
  // After this turn, because a dialog that closes keeps the focus to itself until then.
  setTimeout(() => goToUnfinished(i));
}
// ?todo=2 goes to the second one, as soon as there is something to go to.
const { soon, retry } = useSoon();
onMounted(() => {
  const i = Number(route.query.todo) - 1;
  soon(() => {
    const at = unfinished.value[i];
    if (!at?.text || (access.value.canEdit && !typed.value[at.section])) return false;
    goToUnfinished(i);
    return true;
  });
});
function onTyped(field: NarrativeField, doc: DocNode) {
  typed.value = { ...typed.value, [field]: doc };
  retry();
}

// ── Threads and activity ────────────────────────────────────────────
const threads = computed(() => threadData.value?.items ?? []);
const openComments = computed(() => inOneLine(threads.value.filter((t) => !t.resolved)).length);
const threadsOn = (field: string) => threads.value.filter((t) => !t.resolved && t.field === field).length;
function showThreads(field: string) {
  tab.value = "discussion";
  void nextTick(() => document.getElementById("finding-discussion")?.scrollIntoView({ behavior: "smooth", block: "start" }));
  void field;
}
const { data: activityData, refresh: refreshActivity } = useLazyFetch<{ items: ActivityItem[] }>(() => `/api/findings/${fid.value}/activity`, { key: `finding-activity-${fid.value}`, server: false });

async function reload(all = false) {
  await Promise.all([refresh(), refreshActivity(), all ? refreshThreads() : null, all ? refreshEngagement() : null]);
}

/** Someone changed the facts, evidence, comments or state; the write-up itself is live already. */
async function showOthersChanges() {
  const id = fid.value;
  try {
    const now = await $fetch<FindingDetail>(`/api/findings/${id}`);
    if (id !== fid.value) return;
    data.value = now;
    await Promise.all([refreshThreads(), refreshActivity()]);
  } catch (e) {
    const status = (e as { statusCode?: number }).statusCode;
    if (id !== fid.value || (status !== 404 && status !== 403) || deleting.value) return;
    toast.info("This finding was deleted, or you no longer have access to it.");
    await navigateTo(`${base.value}/findings`);
  }
}

// ── What an agent changed ───────────────────────────────────────────
// Whoever sends it on, approves or dismisses it has read what agents changed: the server
// compares with this. A change that comes in while the page is open counts as read when
// they looked at it.
const seen = ref(f.value.changedByAgent?.version ?? 0);
const since = ref<number | null>(null);
const versionsOpen = ref(false);
watch(fid, () => (seen.value = -1));
watch(data, (d) => {
  if (seen.value < 0 && d?.id === fid.value) seen.value = d.changedByAgent?.version ?? 0;
});
function showChanges(from = f.value.changedByAgent?.since) {
  since.value = from ?? null;
  seen.value = f.value.changedByAgent?.version ?? 0;
  versionsOpen.value = true;
}
function showVersions() {
  since.value = null;
  versionsOpen.value = true;
}

// ── Title ───────────────────────────────────────────────────────────
const title = ref(f.value.title);
const titleEl = ref<HTMLTextAreaElement | null>(null);
const titleFocused = ref(false);
watch(
  () => f.value.title,
  (t) => {
    if (!titleFocused.value) title.value = t;
  },
);
function fitTitle() {
  const el = titleEl.value;
  if (!el) return;
  el.style.height = "auto";
  el.style.height = `${el.scrollHeight}px`;
}
watch(title, () => nextTick(fitTitle));
onMounted(fitTitle);
const { width: titleWidth } = useElementSize(titleEl);
watch(titleWidth, fitTitle, { flush: "post" });
async function saveTitle() {
  titleFocused.value = false;
  const t = title.value.replace(/\s+/g, " ").trim();
  if (!t) {
    title.value = f.value.title;
    return;
  }
  if (t !== f.value.title) await patch({ title: t });
}

// ── Facts ───────────────────────────────────────────────────────────
let saving: Promise<void> = Promise.resolve();
const patch = (p: FindingPatch) => (saving = save(p));
const facts = ref<HTMLElement | null>(null);
const severities = computed(() => SEVERITIES.map((s) => ({ label: SEVERITY_META[s].label, checked: s === f.value.severity, onSelect: () => void (s !== f.value.severity && patch({ severity: s })) })));
async function save(p: FindingPatch) {
  try {
    await api(`/api/findings/${f.value.id}`, { method: "PATCH", body: p });
  } finally {
    await reload();
  }
  if ("severity" in p || "systemId" in p) await refreshEngagement();
}

// ── QA ──────────────────────────────────────────────────────────────
const TRANSITION_ICON: Record<string, string> = { in_review: "send", ready: "circle-check", changes_requested: "circle-alert", dismissed: "circle-slash", draft: "rotate-ccw" };
// To accept a new finding is not to take one back, though both end as a draft.
const transitionIcon = (to: string) => (f.value.state === "triage" && to === "draft" ? "check" : TRANSITION_ICON[to]);
const transitions = computed(() => (released.value ? [] : access.value.transitions));
const isPrimary = (to: string) => to === "in_review" || to === "ready" || (f.value.state === "triage" && to === "draft");
const isVisible = (to: string) => isPrimary(to) || to === "changes_requested" || (to === "draft" && (f.value.state === "ready" || f.value.state === "dismissed")) || (to === "dismissed" && f.value.state === "triage");
const shownTransitions = computed(() => {
  const list = transitions.value.filter((t) => isVisible(t.to));
  // The primary move goes last, next to the menu.
  return [...list.filter((t) => !isPrimary(t.to)), ...list.filter((t) => isPrimary(t.to)).slice(0, 1), ...list.filter((t) => isPrimary(t.to)).slice(1)];
});
const primaryTo = computed(() => transitions.value.find((t) => isPrimary(t.to))?.to ?? null);
const needsNote = (to: string) => (to === "changes_requested" || to === "dismissed") && f.value.state !== "triage";
const noteFor = ref<{ to: string; label: string } | null>(null);
const note = ref("");
const moving = ref<string | null>(null);

function transition(t: { to: string; label: string }) {
  if (needsNote(t.to)) {
    note.value = "";
    noteFor.value = t;
    return;
  }
  void move(t.to);
}
const DONE: Record<string, string> = { in_review: "Sent to QA.", ready: "Approved. It goes into the report.", changes_requested: "Changes requested. The tester sees your note.", dismissed: "Dismissed.", draft: "Moved back to draft." };
// What is unfinished shows before QA, and what plugins have to say. It's advice: the person decides.
const { checks, run: runChecks } = usePluginChecks("qa", () => engagement.value.id);
const advice = ref<{ to: string; note?: string } | null>(null);
/** Takes whoever wants to send it on to the first thing that is still empty. */
function askForFields(): boolean {
  const empty = emptyFields(f.value.fieldDefs, f.value.fields);
  if (!empty.length) return false;
  toast.error(`Fill in ${new Intl.ListFormat("en-GB").format(empty.map((d) => d.label))} first.`);
  const field = document.querySelector<HTMLElement>(`[data-field="${empty[0]!.key}"]`);
  field?.scrollIntoView({ block: "center" });
  field?.querySelector<HTMLElement>("input, button")?.focus({ preventScroll: true });
  return true;
}
async function move(to: string, withNote?: string, checked = false) {
  moving.value = to;
  if (to === "in_review" || to === "ready") {
    // What was typed last is on its way.
    await saving.catch(() => {});
    if (askForFields()) {
      moving.value = null;
      return;
    }
  }
  if (!checked && (to === "in_review" || to === "ready")) {
    const said = !engagement.value.pluginsExcluded && (await runChecks(f.value.id)).some((c) => c.messages.length);
    // Whoever approves it has the empty sections in front of them, and the writer was asked. Only a TODO is asked about again.
    const asks = f.value.state === "in_review" ? unfinished.value.some((x) => x.text) : unfinished.value.length > 0;
    if (said || asks) {
      moving.value = null;
      advice.value = { to, note: withNote };
      return;
    }
  }
  advice.value = null;
  try {
    const r = await api<{ state: string; number: number | null }>(`/api/findings/${f.value.id}/transition`, { method: "POST", quiet: true, body: { to, note: withNote || undefined, seen: Math.max(0, seen.value) } });
    toast.success(f.value.state === "triage" && to === "draft" && r.number ? `Accepted as F-${String(r.number).padStart(2, "0")}.` : (DONE[to] ?? "Done."));
    noteFor.value = null;
    void loadWaiting();
    await reload(true);
  } catch (e) {
    const from = unreadSince(e);
    if (from === null) return void toast.error("That didn't work", { description: errorMessage(e) });
    noteFor.value = null;
    await reload();
    toast.warning($t("findings.changes.unread"), { description: $t("findings.changes.readFirst") });
    showChanges(from);
  } finally {
    moving.value = null;
  }
}

// ── Plugins ─────────────────────────────────────────────────────────
const { plugins, views: pluginViews } = usePlugins();
const pluginPlace = computed(() => ({ findingId: f.value.id }));
const pluginButtons = computed(() =>
  f.value.plugins ? pluginMenu(plugins.value, "finding", pluginPlace.value, { can: (a) => a.who === "view" || (a.who === "edit" ? access.value.canEdit : access.value.canRemediate), released: released.value, done: () => reload(true) }) : [],
);
const pluginScreens = computed(() => (f.value.plugins ? pluginViews("finding").filter((v) => released.value || v.plugin.drafts) : []));
useCommandSource(() => pluginButtons.value.flatMap((b, i) => ("label" in b ? { id: `finding-plugin:${i}`, label: b.label, icon: b.icon, group: "This finding", run: () => b.onSelect?.() } : [])));

// ── Menu ────────────────────────────────────────────────────────────
const deleteOpen = ref(false);
const menu = computed<MenuEntry[]>(() => {
  const m: MenuEntry[] = [];
  const hidden = transitions.value.filter((t) => !isVisible(t.to));
  for (const t of hidden) m.push({ label: t.label, icon: TRANSITION_ICON[t.to] ?? "arrow-right", onSelect: () => transition(t) });
  if (hidden.length) m.push({ separator: true });
  m.push({ label: "Version history", icon: "history", onSelect: showVersions });
  m.push({ label: "Activity", icon: "activity", onSelect: () => showActivity() });
  m.push({ label: "Copy link", icon: "link", onSelect: () => void copyText(location.href, "Link copied.") });
  if (f.value.fullRef) m.push({ label: `Copy ${f.value.fullRef}`, icon: "copy", onSelect: () => void copyText(f.value.fullRef!, "Reference copied.") });
  if (access.value.canEdit) m.push(...spelling.menuEntries(lang.value));
  if (pluginButtons.value.length) m.push({ separator: true }, ...pluginButtons.value);
  if (access.value.canEdit && !released.value) {
    m.push({ separator: true });
    m.push({ label: "Delete finding", icon: "trash-2", danger: true, onSelect: () => (deleteOpen.value = true) });
  }
  return m;
});
function showActivity() {
  tab.value = "activity";
  void nextTick(() => document.getElementById("finding-discussion")?.scrollIntoView({ behavior: "smooth", block: "start" }));
}
const deleting = ref(false);
async function remove() {
  deleting.value = true;
  try {
    await api(`/api/findings/${f.value.id}`, { method: "DELETE" });
    toast.success("Finding deleted.");
    deleteOpen.value = false;
    await refreshEngagement();
    await navigateTo(`${base.value}/findings`);
  } finally {
    deleting.value = false;
  }
}

// ── Keyboard ────────────────────────────────────────────────────────
const go = (n: { id: string } | null) => n && navigateTo(`${base.value}/findings/${n.id}`);
onKeyStroke(true, (e) => {
  if (keyTaken(e)) return;
  if (e.key === "[" && f.value.prev) void go(f.value.prev);
  else if (e.key === "]" && f.value.next) void go(f.value.next);
  else if (e.key === "e" && access.value.canEdit) {
    e.preventDefault();
    titleEl.value?.focus();
  }
});
// Mod+Enter sends the finding to QA (in a finding there are no page breaks to insert).
function onModEnter(e: KeyboardEvent) {
  if (e.key !== "Enter" || !(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey) return;
  const t = e.target as HTMLElement | null;
  if (t?.closest("textarea, input, [role=dialog]")) return;
  const inField = !!t?.closest(".sk-fnarr");
  const send = transitions.value.find((x) => x.to === "in_review");
  if (inField || send) {
    e.preventDefault();
    e.stopPropagation();
  }
  if (send && !moving.value) void move("in_review");
}
onMounted(() => window.addEventListener("keydown", onModEnter, true));
onBeforeUnmount(() => window.removeEventListener("keydown", onModEnter, true));

const banner = computed(() => {
  const x = f.value;
  if (x.state === "triage") return { icon: x.source === "agent" ? "bot" : "inbox", text: `${x.source === "agent" ? `Submitted by ${x.createdBy?.name ?? "an agent"}` : x.source === "import" ? `Imported from ${x.sourceDetail || "a scan"}` : "Waiting in triage"}. Accept it to give it a number and start writing, or dismiss it.` };
  if (x.state === "dismissed") return { icon: "circle-slash", text: x.duplicateOf ? "Dismissed as a duplicate." : "Dismissed. It isn't in the report, and imports won't add it again." };
  if (released.value) return { icon: "send-to-back", text: `Released to the system owner ${formatDate(x.releasedAt!, { day: "numeric", month: "long", year: "numeric" })}. The owner sees any changes right away.` };
  return null;
});
const team = computed(() => engagement.value.team);
</script>

<template>
  <div v-if="data" class="flex h-full min-h-0 flex-col">
    <!-- Bar: where you are, who else is here, what happens next. -->
    <div class="flex min-h-11 shrink-0 flex-wrap items-center gap-1.5 border-b border-line bg-panel px-2 py-1 sm:px-3 lg:px-5">
      <Tooltip content="Previous finding" shortcut="[">
        <Button variant="ghost" size="sm" square icon="chevron-up" :disabled="!f.prev" aria-label="Previous finding" @click="go(f.prev)" />
      </Tooltip>
      <Tooltip content="Next finding" shortcut="]">
        <Button variant="ghost" size="sm" square icon="chevron-down" :disabled="!f.next" aria-label="Next finding" @click="go(f.next)" />
      </Tooltip>
      <NuxtLink :to="`${base}/findings`" class="ml-1 hidden text-sm text-muted hover:text-ink sm:inline">Findings</NuxtLink>
      <Icon name="chevron-right" :size="12" class="hidden text-faint sm:inline" />
      <RefTag :value="f.ref" />
      <span class="flex-1" />
      <Tooltip v-if="peers.length" :content="`Also here: ${peers.map((p) => p.name).join(', ')}`">
        <AvatarStack :people="peers" :size="22" :max="4" />
      </Tooltip>
      <Tooltip v-if="sync" :content="sync.hint">
        <!-- On phones only the icon shows; the word stays for screen readers. -->
        <span class="inline-flex items-center gap-1 px-1.5 text-xs" :class="sync.bad ? 'text-danger' : 'text-faint'" aria-live="polite">
          <Spinner v-if="sync.icon === 'loader'" :size="12" />
          <Icon v-else :name="sync.icon" :size="13" />
          <span class="sr-only md:not-sr-only">{{ sync.text }}</span>
        </span>
      </Tooltip>
      <div v-if="shownTransitions.length" class="flex flex-wrap items-center justify-end gap-1.5" :class="shownTransitions.length > 1 && 'max-sm:order-last max-sm:w-full max-sm:pb-1'">
        <Button
          v-for="t in shownTransitions"
          :key="t.to"
          :variant="isPrimary(t.to) && t.to === primaryTo ? 'primary' : 'secondary'"
          size="sm"
          class="max-sm:h-9 max-sm:flex-1 max-sm:px-2 max-sm:text-xs"
          :icon="transitionIcon(t.to)"
          :loading="moving === t.to"
          :shortcut="t.to === 'in_review' ? 'Mod+Enter' : undefined"
          @click="transition(t)"
        >
          {{ t.label }}
        </Button>
      </div>
      <Menu :items="menu" placement="bottom-end" width="w-60">
        <Button variant="ghost" size="sm" square icon="ellipsis" aria-label="More actions" />
      </Menu>
    </div>

    <div class="min-h-0 flex-1 overflow-y-auto lg:grid lg:grid-cols-[minmax(0,1fr)_21.25rem] min-[110rem]:grid-cols-[minmax(0,1fr)_26rem] lg:overflow-hidden">
      <div class="sk-scroll min-w-0 lg:overflow-y-auto">
        <div class="mx-auto max-w-[50rem] min-[110rem]:max-w-[60rem] px-5 pb-24 pt-6 sm:px-8 lg:px-6 xl:px-10">
          <div class="flex flex-wrap items-center gap-2">
            <Menu v-if="access.canEdit" :items="severities" width="min-w-44">
              <button type="button" class="-my-1.5 -ml-1.5 inline-flex items-center gap-0.5 rounded-lg py-1.5 pr-1 pl-1.5 text-muted hover:bg-hover hover:text-ink">
                <SeverityBadge :severity="f.severity" variant="solid" :score="f.cvss?.score ?? null" />
                <Icon name="chevron-down" :size="14" />
                <span class="sr-only">{{ $t("findings.top.severity") }}</span>
              </button>
            </Menu>
            <SeverityBadge v-else :severity="f.severity" variant="solid" :score="f.cvss?.score ?? null" />
            <FindingStateBadge :state="f.state" />
            <span v-if="f.system" class="inline-flex items-center gap-1 text-xs text-muted"><Icon name="server" :size="12" />{{ f.system.name }}</span>
            <!-- Beside the text there is only room for them on a large screen. -->
            <Button size="xs" variant="ghost" icon="list" class="ml-auto lg:hidden" @click="facts?.scrollIntoView({ block: 'start', behavior: 'smooth' })">{{ $t("findings.top.details") }}</Button>
          </div>
          <textarea
            v-if="access.canEdit"
            ref="titleEl"
            v-model="title"
            rows="1"
            aria-label="Title"
            class="mt-2 block w-full resize-none overflow-hidden rounded-md bg-transparent text-[1.375rem] font-semibold leading-[1.3] tracking-[-0.015em] text-ink outline-none -mx-1 px-1 hover:bg-hover/60 focus:bg-transparent focus:ring-0"
            @focus="titleFocused = true"
            @blur="saveTitle"
            @keydown.enter.prevent="($event.target as HTMLTextAreaElement).blur()"
            @keydown.esc="(title = f.title), ($event.target as HTMLTextAreaElement).blur()"
          />
          <h1 v-else class="mt-2 text-[1.375rem] font-semibold leading-[1.3] tracking-[-0.015em] text-ink [overflow-wrap:anywhere]">{{ f.title }}</h1>

          <p v-if="banner" class="mt-3 flex items-start gap-2 rounded-md bg-sunken px-3 py-2 text-sm text-ink-2">
            <Icon :name="banner.icon" :size="15" class="mt-0.5 shrink-0 text-muted" />
            <span>
              {{ banner.text }}
              <NuxtLink v-if="f.duplicateOf" :to="`${base}/findings/${f.duplicateOf.id}`" class="sk-link">Open {{ f.duplicateOf.ref ?? "the original" }}</NuxtLink>
            </span>
          </p>

          <ChangedNote v-if="f.changedByAgent" :change="f.changedByAgent" class="mt-3" @view="showChanges()" />

          <div class="mt-6 flex flex-col gap-7">
            <FindingNarrativeField
              v-for="nf in NARRATIVE_FIELDS"
              :key="nf.key"
              :ref="(el) => (fieldRefs[nf.key] = el as never)"
              :field="nf"
              :doc="f[nf.key]"
              :provider="provider"
              :editable="access.canEdit"
              :lang="lang"
              :theme="theme?.tokens"
              :ai="ai"
              :threads="threadsOn(nf.key)"
              @focus="(k) => (activeField = k as NarrativeField)"
              @show-threads="showThreads"
              @update="onTyped(nf.key, $event)"
            />
            <FindingEvidenceSection :finding-id="f.id" :evidence="f.evidence" :can-edit="access.canEdit" :can-see-internal="access.canSeeInternal" @changed="reload()" />
          </div>

          <section id="finding-discussion" class="mt-10 scroll-mt-4">
            <Tabs
              v-model="tab"
              list-class="px-0!"
              aria-label="About this finding"
              :tabs="[
                { label: 'Discussion', value: 'discussion', count: openComments },
                { label: 'Activity', value: 'activity' },
              ]"
            />
            <div class="pt-4">
              <FindingDiscussion
                v-if="tab === 'discussion'"
                ref="discussion"
                :finding-id="f.id"
                :threads="threads"
                :can-see-internal="access.canSeeInternal"
                :can-comment="access.canComment"
                :released="released"
                @changed="() => { refreshThreads(); refreshActivity(); }"
              />
              <FindingActivityFeed v-else :items="activityData?.items ?? []" :limit="30" />
            </div>
          </section>
        </div>
      </div>

      <aside ref="facts" class="sk-scroll min-w-0 border-t border-line bg-panel px-5 lg:overflow-y-auto lg:border-l lg:border-t-0" aria-label="Details">
        <div v-if="released" class="border-b border-line py-4">
          <h2 class="mb-3 text-[0.8125rem] font-semibold text-ink">Remediation</h2>
          <FindingRemediationPanel :finding="f" @changed="reload(true)" />
        </div>
        <FindingFacts :finding="f" :editable="access.canEdit" :team="team" :ai="ai" @patch="patch" @changed="reload(true)" />
        <FindingAssets :finding-id="f.id" :assets="assets ?? null" :ai="aiEnabled" @changed="() => { refreshAssets(); refreshActivity(); }" />
        <section v-if="access.canEdit && unfinished.length" class="border-t border-line py-4" aria-labelledby="finding-unfinished">
          <h2 id="finding-unfinished" class="mb-1.5 text-[0.8125rem] font-semibold text-ink">{{ $t("findings.unfinished.title") }}</h2>
          <UnfinishedList :items="unfinished" @go="goToUnfinished" />
        </section>
        <section v-if="f.attackPaths.length" class="border-t border-line py-4">
          <h2 class="mb-1.5 text-[0.8125rem] font-semibold text-ink">Attack paths</h2>
          <ul class="-mx-2">
            <li v-for="p in f.attackPaths" :key="p.id">
              <NuxtLink :to="`/engagements/${f.engagement.id}/paths#path-${p.id}`" class="flex items-start gap-2 rounded-md px-2 py-1.5 text-sm text-ink-2 hover:bg-hover hover:text-ink">
                <SeverityBadge :severity="p.severity" variant="square" />
                <span class="min-w-0 flex-1 [overflow-wrap:anywhere]">{{ p.title }}<span class="block text-xs text-muted">Step {{ p.step }} of {{ p.of }}</span></span>
              </NuxtLink>
            </li>
          </ul>
        </section>
        <FindingEarlierPanel :key="f.id" :finding="f" @changed="reload(true)" />
        <PluginPanels v-if="f.plugins" at="finding" :place="pluginPlace" :released="released" @changed="reload(true)" />
        <section v-for="v in pluginScreens" :key="`${v.plugin.id}/${v.view.id}`" class="border-t border-line py-4">
          <h2 class="mb-2 text-[0.8125rem] font-semibold text-ink">{{ v.view.title }}</h2>
          <PluginView :plugin="v.plugin" :view="v.view" :place="pluginPlace" fit />
        </section>
        <p class="border-t border-line py-3 text-xs text-faint">
          <template v-if="f.lastEditedAt">Edited {{ timeAgo(f.lastEditedAt) }}. </template>
          <template v-if="f.createdAt">Created {{ formatDate(f.createdAt, { day: "numeric", month: "short", year: "numeric" }) }}.</template>
          <button type="button" class="ml-1 font-medium text-muted hover:text-ink" @click="versionsOpen = true">Version history</button>
        </p>
      </aside>
    </div>

    <FindingVersionSheet v-model:open="versionsOpen" :finding="f" :since="since" @restored="reload(true)" />

    <Dialog :open="!!noteFor" size="md" :title="noteFor?.to === 'dismissed' ? 'Dismiss this finding' : 'Request changes'" :description="noteFor?.to === 'dismissed' ? 'Explain why this isn\'t a finding. Your reason is saved as an internal comment.' : 'Describe what needs to change. Your note is saved as an internal comment.'" @update:open="(v) => !v && (noteFor = null)">
      <form id="sk-transition-note" @submit.prevent="note.trim() && noteFor && move(noteFor.to, note.trim())">
        <TextArea v-model="note" :rows="4" autofocus :aria-label="noteFor?.to === 'dismissed' ? 'Reason' : 'What needs to change'" :placeholder="noteFor?.to === 'dismissed' ? 'For example: out of scope, the host belongs to the CDN provider.' : 'For example: add the exact request that returns the other customer’s invoice.'" @keydown.meta.enter.prevent="note.trim() && noteFor && move(noteFor.to, note.trim())" @keydown.ctrl.enter.prevent="note.trim() && noteFor && move(noteFor.to, note.trim())" />
      </form>
      <template #footer>
        <Button variant="ghost" @click="noteFor = null">Cancel</Button>
        <Button :variant="noteFor?.to === 'dismissed' ? 'danger' : 'primary'" type="submit" form="sk-transition-note" :disabled="!note.trim()" :loading="!!moving">{{ noteFor?.label }}</Button>
      </template>
    </Dialog>

    <Dialog :open="!!advice" size="md" :title="advice?.to === 'ready' ? 'Check before you approve' : 'Check before you send to QA'" @update:open="(v) => !v && (advice = null)">
      <div class="flex flex-col gap-3">
        <UnfinishedWarning :items="unfinished" @go="leaveAdvice" />
        <PluginChecks :checks="checks" />
      </div>
      <template #footer>
        <Button variant="ghost" @click="advice = null">Go back</Button>
        <Button variant="primary" :loading="!!moving" @click="advice && move(advice.to, advice.note, true)">{{ advice?.to === "ready" ? "Approve anyway" : "Send anyway" }}</Button>
      </template>
    </Dialog>

    <Dialog v-model:open="deleteOpen" size="sm" :title="`Delete ${f.ref ?? 'this finding'}?`" description="The finding, its evidence and its discussion are deleted for everyone. Its number isn't reused. This can't be undone.">
      <template #footer>
        <Button variant="ghost" @click="deleteOpen = false">Cancel</Button>
        <Button variant="danger" icon="trash-2" :loading="deleting" @click="remove">Delete finding</Button>
      </template>
    </Dialog>
  </div>
</template>
