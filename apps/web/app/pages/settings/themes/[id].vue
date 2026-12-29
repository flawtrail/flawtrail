<script setup lang="ts">
import { toast } from "@flawtrail/ui";
import { SAMPLE_DOCUMENT, SAMPLE_META, STANDARD_THEME_CODE, parseThemeTokens, sampleReport, type DocNode, type DocumentMeta, type ReportData, type ThemeCode, type ThemeSection, type ThemeTokens } from "@flawtrail/core";
import { PagedDocument, checkThemeCode, createRenderContext, reportComponents, type PaginateResult, type ThemeIssue } from "@flawtrail/renderer";
import { useEventListener, useResizeObserver, watchDebounced, onKeyStroke } from "@vueuse/core";

// The theme designer: sections on the left, their controls beside them and
// a report on real pages filling the rest (a sample pentest report, or a real
// engagement's). Edits save to the draft as you go; publishing makes them the
// version reports use until they are delivered.
//
// Components has what the theme brings along and what it draws another way than
// Flawtrail does. A theme can also be written as code: then its settings.json
// decides which sections and fields show under Settings, and Code edits its files.

definePageMeta({ fullBleed: true });

interface ThemeDetail {
  id: string;
  name: string;
  description: string;
  isDefault: boolean;
  archived: boolean;
  version: { number: number; date: string } | null;
  unpublished: boolean;
  /** Which draft this is. Saving and publishing are refused when there is another by now. */
  revision: string;
  engagements: number;
  draft: ThemeTokens;
  published: ThemeTokens | null;
  versions: { number: number; note: string; date: string; author: string; current: boolean; pinnedBy: number; keptBy: number }[];
  /** For a theme that wasn't made here: by whom, what is new, and what is left to fill in. */
  origin: { name: string; publisher: string; version: string } | null;
  update: { version: string } | null;
  later: { version: string; needs: string } | null;
  withdrawn: string;
  todo: string[];
  undoable: boolean;
  kept: string[];
  change: ThemeAgentChange | null;
}

const route = useRoute();
const appName = useRuntimeConfig().public.appName;
const id = String(route.params.id);
const { data, refresh, error } = await useFetch<ThemeDetail>(`/api/themes/${id}`);
if (error.value) throw createError({ statusCode: error.value.statusCode ?? 404, statusMessage: error.value.statusMessage ?? "That theme doesn't exist.", fatal: true });
useHead({ title: () => `${data.value?.name ?? "Theme"} · Report themes` });

const { data: ws, load } = useWorkspace();
const library = useComponentRegistry();
await load();
// Engagement fields are the ones a report cover, header or footer can show.
const fields = computed(() => (ws.value?.fields ?? []).filter((f) => f.entity === "engagement").map((f) => ({ key: f.key, label: f.label })));

// ── Draft and autosave ──────────────────────────────────────────────
const tokens = ref<ThemeTokens>(structuredClone(toRaw(data.value!.draft)));
const name = ref(data.value!.name);
const description = ref(data.value!.description);
let savedJson = JSON.stringify(tokens.value);
let revision = data.value!.revision;
const save = ref<"saved" | "saving" | "error">("saved");
const unpublished = ref(data.value!.unpublished);
/** Somebody saved another draft: in another tab, or an agent did. Nothing is saved until they choose. */
const conflict = ref(false);

async function saveDraft(): Promise<boolean> {
  const json = JSON.stringify(tokens.value);
  if (json === savedJson) return !conflict.value;
  if (conflict.value) return false;
  save.value = "saving";
  try {
    const r = await $fetch<Pick<ThemeDetail, "unpublished" | "todo" | "revision" | "change">>(`/api/themes/${id}`, { method: "PATCH", body: { draft: tokens.value, revision } });
    savedJson = json;
    revision = r.revision;
    unpublished.value = r.unpublished;
    data.value = { ...data.value!, todo: r.todo, change: r.change };
    save.value = "saved";
    return true;
  } catch (e) {
    save.value = "error";
    if (isChangedError(e)) conflict.value = true;
    else toast.error(errorMessage(e, "The theme couldn't be saved."));
    return false;
  }
}
let lastSave = Promise.resolve(true);
/** Saves the draft, after the save before it. False when that failed: what comes next would then use an older one. */
const persist = (): Promise<boolean> => (lastSave = lastSave.then(saveDraft));
watchDebounced(tokens, persist, { deep: true, debounce: 500, maxWait: 3000 });

/** What is saved now goes in here, and what was here is a step back. */
async function takeTheirs() {
  await reload();
  conflict.value = false;
  save.value = "saved";
}
async function keepMine() {
  revision = (await api<ThemeDetail>(`/api/themes/${id}`)).revision;
  conflict.value = false;
  savedJson = "";
  await persist();
}

// ── Leaving ─────────────────────────────────────────────────────────
// A JSON file with mistakes is only in the editor.
const files = useThemeFiles(tokens);
const confirmLeave = ref(false);
let leaveTo = "";
let leaving = false;
onBeforeRouteLeave(async (to) => {
  if (leaving) return true;
  if ((await persist()) && !files.unsaved.value.length) return true;
  leaveTo = to.fullPath;
  confirmLeave.value = !conflict.value;
  return false;
});
function leave() {
  leaving = true;
  confirmLeave.value = false;
  void navigateTo(leaveTo);
}
useEventListener("beforeunload", (e: BeforeUnloadEvent) => {
  if (files.unsaved.value.length || save.value === "error") e.preventDefault();
});

async function saveName() {
  const n = name.value.trim();
  if (!n) {
    name.value = data.value!.name;
    return;
  }
  if (n === data.value!.name && description.value === data.value!.description) return;
  await api(`/api/themes/${id}`, { method: "PATCH", body: { name: n, description: description.value } });
  void load(true);
  data.value!.name = n;
  data.value!.description = description.value;
}

// ── Sections ────────────────────────────────────────────────────────
const SECTIONS: { key: ThemeSection; label: string; icon: string; focus: string }[] = [
  { key: "brand", label: "Brand", icon: "stamp", focus: "cover" },
  { key: "colors", label: "Colours", icon: "droplet", focus: "body" },
  { key: "type", label: "Typography", icon: "type", focus: "body" },
  { key: "page", label: "Page", icon: "panel-top", focus: "body" },
  { key: "cover", label: "Cover", icon: "book-open", focus: "cover" },
  { key: "toc", label: "Contents", icon: "list-ordered", focus: "toc" },
  { key: "chrome", label: "Header and footer", icon: "panel-bottom", focus: "body" },
  { key: "tables", label: "Tables", icon: "table", focus: "table" },
  { key: "severity", label: "Severity", icon: "shield-alert", focus: "severity" },
  { key: "components", label: "Callouts and figures", icon: "shapes", focus: "callout" },
  { key: "watermark", label: "Watermark", icon: "droplets", focus: "body" },
  { key: "labels", label: "Classification", icon: "tag", focus: "cover" },
  { key: "findings", label: "Fields on findings", icon: "list-plus", focus: "finding" },
];
const cookieOpts = { maxAge: 60 * 60 * 24 * 365, sameSite: "lax" as const };
const section = useCookie<string>("sk-theme-section", { default: () => "brand", ...cookieOpts });
const nav = computed(() => themeNav(tokens.value.code, SECTIONS));
const current = computed(() => nav.value.find((s) => s.key === section.value) ?? nav.value[0]!);
const focus = computed(() => SECTIONS.find((s) => s.key === current.value.key)?.focus);

// ── Components and code ─────────────────────────────────────────────
// What the assistant suggests. It is there to look at before somebody keeps it, which makes it the draft.
const proposal = shallowRef<ThemeTokens | null>(null);
/** What Components and Code show. */
const edited = computed({ get: () => proposal.value ?? tokens.value, set: (v) => (tokens.value = v) });
type Mode = "settings" | "components" | "code";
const asked = String(route.query.component ?? "");
const mode = ref<Mode>(asked ? "components" : "settings");
const modes = computed(() => [
  { label: $t("themes.modes.settings"), value: "settings" as const },
  { label: $t("library.components.title"), value: "components" as const },
  ...(edited.value.code ? [{ label: $t("themes.modes.code"), value: "code" as const }] : []),
]);
const coding = computed(() => mode.value === "code");
// Its last component can take the code with it, and so does a suggestion that isn't kept.
watchEffect(() => {
  if (coding.value && !edited.value.code) mode.value = "components";
});
const file = ref("document");
const pane = ref<"preview" | "reference">("preview");
const component = ref(asked);
const componentTab = ref<ComponentTab>("template");
type Editor = { goTo: (line: number, column?: number) => void } | null;
const fileEditor = ref<Editor>(null);
const componentEditor = ref<Editor>(null);
/** The components a template can use besides the theme's own. */
const componentNames = computed(() => library.value.map((c) => c.name));
const codeIssues = shallowRef<ThemeIssue[]>([]);
const issues = computed(() => [...files.errors.value, ...codeIssues.value]);
// The preview keeps showing the last code that worked.
const workingCode = shallowRef<ThemeCode | null>(null);
function check() {
  const now = parseThemeTokens(tokens.value);
  codeIssues.value = checkThemeCode(now, componentNames.value);
  if (!codeIssues.value.length) workingCode.value = now.code;
}
check();
watchDebounced(() => [JSON.stringify(tokens.value.code), componentNames.value], check, { debounce: 200, maxWait: 1000 });

/** A whole other draft: a version, a proposal, with or without code. */
function replaceDraft(next: ThemeTokens) {
  tokens.value = parseThemeTokens(next);
  files.forget();
  check();
}
function writeAsCode() {
  const { components, settings } = tokens.value.code ?? {};
  replaceDraft({ ...toRaw(tokens.value), code: { ...STANDARD_THEME_CODE, ...(components && { components, settings: settings! }) } });
  openFile("document");
}
const removingCode = ref(false);
function removeCode() {
  replaceDraft(withoutLayout(toRaw(tokens.value)));
  removingCode.value = false;
  if (!tokens.value.code) mode.value = "settings";
}
function openFile(name: string) {
  mode.value = "code";
  file.value = name;
}
function openComponent(file: string) {
  const at = componentOf(file)!;
  mode.value = "components";
  component.value = at.name;
  componentTab.value = at.part === "docx.vue" ? "word" : at.part === "json" ? "about" : "template";
}
/** Between Components and Code, the component that is open stays open. */
const chosenMode = computed({
  get: () => mode.value,
  set: (to) => {
    const open = componentOf(file.value)?.name;
    if (to === "code" && mode.value === "components" && component.value && open !== component.value) file.value = componentFile(component.value);
    if (to === "components" && coding.value && open) component.value = open;
    mode.value = to;
  },
});
/** To a mistake, and to its line. */
async function openIssue(i: ThemeIssue) {
  const inComponents = !coding.value && !!componentOf(i.file);
  if (inComponents) openComponent(i.file);
  else openFile(i.file);
  await nextTick();
  (inComponents ? componentEditor : fileEditor).value?.goTo(i.line, i.column);
}

// ── Assistant ───────────────────────────────────────────────────────
const { me, can } = useMe();
const canAsk = computed(() => can("ai.use") && !!me.value?.ai?.enabled && !data.value?.archived);
const asking = ref(false);
const designing = ref(false);
const proposedFiles = useThemeFiles(computed(() => proposal.value ?? tokens.value));
const proposedChanges = computed(() => (proposal.value ? changedFiles(tokens.value.code, proposal.value.code) : []));
function openProposed(name: string) {
  if (componentOf(name)) openComponent(name);
  else openFile(name);
}
function propose(t: unknown) {
  proposal.value = t as ThemeTokens;
  pane.value = "preview";
}
function keepProposal() {
  if (proposal.value) replaceDraft(proposal.value);
  proposal.value = null;
}

onBeforeUnmount(() => toast.dismiss(WAY_BACK.id));

// ── Undo ────────────────────────────────────────────────────────────
const work = ref<HTMLElement | null>(null);
const { undo, redo, canUndo, canRedo, forget } = useUndo(
  () => ({ json: files.json.value, tokens: tokens.value }),
  (v) => {
    tokens.value = v.tokens;
    files.json.value = v.json;
  },
);
/** One change back or forth, and to where it was made. */
function step(move: typeof undo) {
  if (designing.value) return;
  const path = move();
  if (!path) return;
  view.value = "draft";
  check();
  const place = path[0] === "json" ? { file: path[1] ?? SETTINGS_FILE } : placeOf(path.slice(1), nav.value);
  if (!place) return;
  if ("section" in place) {
    mode.value = "settings";
    section.value = place.section;
    return;
  }
  const at = componentOf(place.file);
  if (at && !coding.value) {
    const { value: tab } = componentTab;
    openComponent(place.file);
    if (path.at(-1) === "css") componentTab.value = "css";
    else if (at.part === "json" && tab === "properties") componentTab.value = tab;
  } else if (tokens.value.code) {
    mode.value = "code";
    if (files.files.value.includes(place.file)) file.value = place.file;
  }
}
// A field keeps its own undo for what isn't in the theme yet, such as half a colour code.
const isField = (el: unknown): el is HTMLInputElement => el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement;
// The colour picker is a part of it, elsewhere in the page.
const isHere = (el: HTMLElement) => !!work.value?.contains(el) || !!el.closest('[data-scope="color-picker"]');
let settled = "";
const settle = () => nextTick(() => (settled = isField(document.activeElement) ? document.activeElement.value : ""));
useEventListener("focusin", settle);
watch(tokens, settle, { deep: true, flush: "post" });
useEventListener(
  "keydown",
  (e: KeyboardEvent) => {
    const key = e.key.toLowerCase();
    if (!mod(e) || e.altKey || (key !== "z" && !(key === "y" && e.ctrlKey))) return;
    const el = e.target as HTMLElement;
    if (isField(el) ? !isHere(el) || el.value !== settled : el.isContentEditable && !isHere(el)) return;
    e.preventDefault();
    e.stopPropagation();
    step(key === "y" || e.shiftKey ? redo : undo);
  },
  // Before the code editor, which would only undo in the open file.
  { capture: true },
);

// ── Preview ─────────────────────────────────────────────────────────
const view = ref<"draft" | "published">("draft");
const previewTokens = computed(() => (proposal.value ? proposal.value : view.value === "published" && data.value?.published ? data.value.published : tokens.value));
// Preview the sample report, or a real engagement's report as it stands
// (findings still in QA included, so a theme can be tried before delivery).
const docChoice = ref("sample");
const realDoc = ref<{ content: DocNode; meta: DocumentMeta; data: ReportData } | null>(null);
const { data: engagementList } = await useFetch<{ items: { id: string; code: string; title: string; status: string }[] }>("/api/engagements", { default: () => ({ items: [] }) });
const engagementOptions = computed(() => engagementList.value.items.slice(0, 40).map((e) => ({ label: `${e.code} ${e.title}`, value: e.id })));
const loadingDoc = ref(false);
watch(docChoice, async (v) => {
  if (v === "sample") {
    realDoc.value = null;
    return;
  }
  loadingDoc.value = true;
  try {
    const d = await api<{ content: DocNode; meta: DocumentMeta; data: ReportData }>(`/api/engagements/${v}/report`, { query: { drafts: "1" } });
    if (docChoice.value === v) realDoc.value = { content: d.content, meta: d.meta, data: d.data };
  } catch (e) {
    toast.error(errorMessage(e, "That report couldn't be loaded."));
    docChoice.value = "sample";
  } finally {
    loadingDoc.value = false;
  }
});
const previewDoc = computed(() => realDoc.value?.content ?? SAMPLE_DOCUMENT);
/** The report that is chosen, in this theme. */
const contextFor = (shown: ThemeTokens) =>
  createRenderContext({
    tokens: shown,
    meta: realDoc.value ? { ...realDoc.value.meta, status: "draft" } : { ...SAMPLE_META, fields: sampleFields.value },
    report: realDoc.value?.data ?? sampleReport(shown),
    fieldDefs: (ws.value?.fields ?? []).filter((f) => f.entity === "engagement"),
    components: reportComponents(shown, ws.value?.components),
    mode: "preview",
  });
const previewCtx = computed(() => contextFor(parseThemeTokens(!proposal.value && view.value === "draft" && codeIssues.value.length && workingCode.value ? { ...previewTokens.value, code: workingCode.value } : previewTokens.value)));
// Sample values for engagement fields, so fields chosen for the cover show up.
const sampleFields = computed(() =>
  Object.fromEntries(
    (ws.value?.fields ?? []).filter((f) => f.entity === "engagement").map((f) => [f.key, f.type === "number" ? 42 : f.type === "date" ? "2026-12-14" : f.type === "boolean" ? true : f.type === "select" ? (f.options[0] ?? "") : f.label]),
  ),
);

const pageCount = ref(0);
const renderMs = ref(0);
const host = ref<HTMLElement | null>(null);
const scroller = ref<HTMLElement | null>(null);
useNestedHeadings(scroller, 3);
const zoom = useCookie<"fit" | "0.5" | "0.75" | "1">("sk-theme-zoom", { default: () => "fit", ...cookieOpts });
const fitScale = ref(0.6);
useResizeObserver(host, (entries) => {
  const w = entries[0]?.contentRect.width ?? 600;
  const pageMm = tokens.value.page.orientation === "landscape" ? 297 : tokens.value.page.size === "A5" ? 148 : 210;
  fitScale.value = Math.min(1, Math.max(0.25, (w - 64) / ((pageMm / 25.4) * 96)));
});
const scale = computed(() => (zoom.value === "fit" ? fitScale.value : Number(zoom.value)));

function onPaginated(r: PaginateResult & { ms: number }) {
  pageCount.value = r.pages.length;
  renderMs.value = r.ms;
}
// Bring the part of the document a section changes into view.
function focusPreview() {
  const root = scroller.value;
  if (!root || !focus.value) return;
  const pages = Array.from(root.querySelectorAll<HTMLElement>(".sk-page"));
  const f = focus.value;
  const target =
    f === "cover" ? pages.find((p) => p.dataset.kind === "cover")
    : f === "toc" ? pages.find((p) => p.dataset.kind === "toc")
    : f === "table" ? pages.find((p) => p.querySelector("table"))
    : f === "callout" ? pages.find((p) => p.querySelector(".sk-callout, figure"))
    : f === "finding" ? pages.find((p) => p.querySelector("[data-sev][class$='-finding']"))
    : f === "severity" ? pages.find((p) => p.querySelector(".sk-sev"))
    : pages.find((p) => p.dataset.kind === "body");
  if (target) root.scrollTo({ top: target.offsetTop - 24, behavior: "smooth" });
}
watch(section, () => nextTick(focusPreview));

// ── What changes on the pages ───────────────────────────────────────
/** The draft from before an agent changed it, while somebody looks at what that did. */
const beforeAgent = shallowRef<ThemeTokens | null>(null);
const comparable = computed(() => !!(beforeAgent.value ?? data.value?.published) && !issues.value.length && !proposal.value);
const comparing = computed({
  get: () => route.query.compare === "1" && comparable.value,
  set: (v) => void navigateTo({ query: v ? { compare: "1" } : {} }),
});
const beforeCtx = computed(() => contextFor(parseThemeTokens(beforeAgent.value ?? data.value!.published ?? {})));
const afterCtx = computed(() => contextFor(parseThemeTokens(tokens.value)));
/** The reports being worked on that get the next version. They are what someone wants to look at first. */
const affected = ref<ThemeReports["change"]["items"]>([]);
const compareOptions = computed(() => {
  const changing = affected.value.map((e) => ({ label: `${e.code} ${e.title}`, value: e.id, description: "Updated when you publish" }));
  return [...changing, { label: "Sample report", value: "sample" }, ...engagementOptions.value.filter((o) => !affected.value.some((e) => e.id === o.value))];
});
watch(
  comparing,
  async (v) => {
    if (!v) beforeAgent.value = null;
    if (!v || import.meta.server) return;
    affected.value = (await api<ThemeReports>(`/api/themes/${id}/reports`).catch(() => null))?.change.items ?? [];
    if (docChoice.value === "sample" && affected.value[0]) docChoice.value = affected.value[0].id;
  },
  { immediate: true },
);

// ── Publish, versions, other actions ────────────────────────────────
const publishing = ref(false);
async function publish(note: string, keep: string[]): Promise<boolean> {
  if (!(await persist())) return false;
  try {
    await api(`/api/themes/${id}/publish`, { method: "POST", body: { note, keep, revision }, quiet: true });
  } catch (e) {
    if (isChangedError(e)) {
      publishing.value = false;
      conflict.value = true;
    } else toast.error(errorMessage(e));
    return false;
  }
  if (comparing.value) comparing.value = false;
  await refresh();
  void load(true);
  unpublished.value = false;
  toast.success(`Published version ${data.value?.version?.number}`, { description: "Draft reports now use it, except those set to keep another version." });
  return true;
}
/** The draft as the server has it now. */
async function reload() {
  const from = data.value!.origin?.version;
  await lastSave;
  await refresh();
  replaceDraft(data.value!.draft);
  revision = data.value!.revision;
  savedJson = JSON.stringify(tokens.value);
  unpublished.value = data.value!.unpublished;
  if (data.value!.origin?.version !== from) forget();
}
async function restoreVersion(n: number) {
  await api(`/api/themes/${id}/versions/${n}/restore`, { method: "POST" });
  await reload();
  toast.success(`Version ${n} copied to the draft`, { description: "Publish to make it current." });
}
async function discardDraft() {
  if (!data.value?.published) return;
  // An update that isn't published goes too, and with it which version this is.
  if (data.value.undoable) return restoreVersion(data.value.version!.number);
  replaceDraft(data.value.published);
  if (!(await persist())) return;
  toast.success("Draft reset to the published version", { description: "Undo brings your changes back." });
}
async function makeDefault() {
  await api(`/api/themes/${id}/default`, { method: "POST" });
  await Promise.all([refresh(), load(true)]);
  toast.success(`${data.value?.name} is now the default theme`);
}
async function duplicate() {
  if (!(await persist())) return;
  const copy = await api<{ id: string; name: string }>(`/api/themes/${id}/duplicate`, { method: "POST" });
  toast.success(`Created ${copy.name}`);
  void load(true);
  await navigateTo(`/settings/themes/${copy.id}`);
}
async function exportFile() {
  if (await persist()) downloadFile(`/api/themes/${id}/export`);
}

// ── Shared themes ───────────────────────────────────────────────────
const sharing = ref<{ id: string; name: string } | null>(null);
async function share() {
  if (!(await persist())) return;
  sharing.value = { id, name: data.value!.name };
}
const updating = ref(false);
async function updated(r: { version: string; nothingNew: boolean }) {
  await reload();
  if (r.nothingNew) toast.success(`Updated to version ${r.version}`, { description: "Nothing changed, because you had already edited everything it updates." });
  else toast.success(`Draft updated to version ${r.version}`, { description: "Review the changes, then publish." });
}
async function undoUpdate() {
  await api(`/api/themes/${id}/update`, { method: "DELETE" });
  await reload();
  toast.success("Update undone");
}
async function leaveTodo() {
  await api(`/api/themes/${id}`, { method: "PATCH", body: { settled: true } });
  data.value = { ...data.value!, todo: [] };
}


// ── What an agent changed ───────────────────────────────────────────
function viewAgentChange(before: ThemeTokens) {
  beforeAgent.value = before;
  comparing.value = true;
}
async function agentChangeUndone() {
  comparing.value = false;
  await reload();
  toast.success($t("themes.agent.undone"));
}

const { busy: makingFile, download: downloadAs } = useThemeDownload(id, async () => ((await persist()) ? revision : null), () => (conflict.value = true));

const showVersions = ref(false);
const editingName = ref(false);

const menu = computed(() => [
  { label: "View changes", icon: "eye", disabled: !unpublished.value || !comparable.value, onSelect: () => (comparing.value = true) },
  { label: "Versions", icon: "history", onSelect: () => (showVersions.value = true) },
  { label: "Edit name and description", icon: "pencil-line", onSelect: () => (editingName.value = true) },
  hasLayout(tokens.value.code)
    ? { label: "Switch to the built-in layout", icon: "undo-2", onSelect: () => (removingCode.value = true) }
    : { label: "Edit as code", icon: "code", onSelect: writeAsCode },
  { label: "Duplicate", icon: "copy", onSelect: duplicate },
  { label: $t("themes.file.asPdf"), icon: "file-text", disabled: makingFile.value || !!issues.value.length, onSelect: () => void downloadAs("pdf") },
  ...(can("reports.word") ? [{ label: $t("themes.file.asWord"), icon: "file-text", disabled: makingFile.value || !!issues.value.length, onSelect: () => void downloadAs("docx") }] : []),
  { label: "Export file", icon: "download", onSelect: exportFile },
  { label: "Share this theme", icon: "share-2", disabled: !!issues.value.length || data.value?.archived, onSelect: share },
  { label: "Make default", icon: "star", disabled: data.value?.isDefault, onSelect: makeDefault },
  { separator: true as const },
  { label: "Discard unpublished changes", icon: "undo-2", disabled: !unpublished.value || !data.value?.published, onSelect: discardDraft },
]);

const mod = (e: KeyboardEvent) => e.ctrlKey || e.metaKey;
onKeyStroke((e) => mod(e) && e.key.toLowerCase() === "s", (e) => {
  e.preventDefault();
  void persist();
});
</script>

<template>
  <div class="flex h-full min-h-0 flex-col">
    <!-- Bar -->
    <header class="grid shrink-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 border-b border-line bg-panel px-4 pt-1 pb-2 md:flex md:h-12 md:bg-transparent md:px-3 md:py-0">
      <LinkButton variant="ghost" size="sm" icon="chevron-left" to="/settings/themes" class="justify-self-start max-md:-ml-3 max-md:h-10"><span class="md:max-lg:sr-only">Themes</span></LinkButton>
      <span class="hidden text-faint md:inline">/</span>
      <div class="row-start-2 flex min-w-0 items-center gap-x-2 gap-y-1 max-md:flex-wrap">
        <h1 class="contents"><button
          type="button"
          class="min-w-0 rounded-md px-1.5 py-1 text-left text-ink hover:bg-hover max-md:-ml-1.5 max-md:font-display max-md:text-lg max-md:leading-tight max-md:font-bold max-md:tracking-tight max-md:[overflow-wrap:anywhere] md:truncate md:text-sm md:font-medium"
          :title="data!.name"
          @click="editingName = true"
        >{{ data!.name }}</button></h1>
        <Badge v-if="data!.isDefault" tone="accent">Default</Badge>
      </div>
      <Segmented v-model="chosenMode" size="xs" :aria-label="$t('themes.modes.label')" :options="modes" class="max-md:col-span-2 max-md:row-start-3 max-md:mt-2 max-md:*:h-9 max-md:*:flex-1 md:shrink-0" />
      <span class="col-start-2 row-start-1 flex shrink-0 items-center justify-self-end gap-1.5 text-xs whitespace-nowrap text-muted md:ml-1">
        <!-- Problems before Saving: their button mustn't go away while it is pressed. -->
        <template v-if="save === 'error'"><Icon name="circle-alert" :size="13" class="text-danger" />Not saved</template>
        <button v-else-if="issues.length" type="button" class="flex items-center gap-1.5 rounded-sm px-1 py-0.5 hover:bg-hover hover:text-ink" @click="openIssue(issues[0]!)"><Icon name="circle-alert" :size="13" class="text-danger" /><span class="md:max-lg:hidden">{{ $t("themes.problemsInCode", { count: issues.length }) }}</span><span class="hidden md:max-lg:inline">{{ $t("themes.problems", { count: issues.length }) }}</span></button>
        <template v-else-if="save === 'saving'"><Spinner :size="11" />Saving</template>
        <template v-else-if="unpublished"><span class="size-1.5 rounded-full bg-warning" /><span class="md:max-lg:sr-only">Unpublished changes</span></template>
        <template v-else><Icon name="check" :size="13" /><span class="md:max-lg:sr-only">{{ data!.version ? `Version ${data!.version.number} published` : "Published" }}</span></template>
      </span>
      <div class="ml-auto flex shrink-0 items-center gap-1">
        <!-- They leave the focus where it is, so the code shows what changed. -->
        <Tooltip content="Undo" shortcut="Mod+Z">
          <Button variant="ghost" size="sm" square icon="undo-2" aria-label="Undo" class="max-md:size-10" :disabled="!canUndo || designing" @mousedown.prevent @click="step(undo)" />
        </Tooltip>
        <Tooltip content="Redo" shortcut="Mod+Shift+Z">
          <Button variant="ghost" size="sm" square icon="redo-2" aria-label="Redo" class="max-md:size-10" :disabled="!canRedo || designing" @mousedown.prevent @click="step(redo)" />
        </Tooltip>
        <Button v-if="canAsk" variant="ghost" size="sm" icon="sparkles" title="Design assistant" class="max-md:hidden" :pressed="asking" :disabled="!!files.unsaved.value.length" @click="asking = !asking"><span class="max-xl:sr-only">Design assistant</span></Button>
        <Button variant="ghost" size="sm" icon="history" title="Versions" class="max-md:hidden" @click="showVersions = true"><span class="max-xl:sr-only">Versions</span></Button>
        <Menu :items="menu" placement="bottom-end">
          <Button variant="ghost" size="sm" square icon="ellipsis" aria-label="More" class="max-md:size-10" />
        </Menu>
        <Button variant="primary" size="sm" class="max-md:h-10" :disabled="!unpublished || data!.archived || !!issues.length || designing" @click="publishing = true">Publish</Button>
      </div>
    </header>

    <!-- A theme someone else shared: what there is to know or do about that. -->
    <template v-if="data!.origin && !data!.archived">
      <ThemeNotice v-if="data!.withdrawn" tone="danger" icon="shield-alert">Version {{ data!.origin.version }} was withdrawn: {{ data!.withdrawn }} Delivered reports don't change.
        <template v-if="data!.update" #action><Button size="xs" variant="secondary" @click="updating = true">See version {{ data!.update.version }}</Button></template>
      </ThemeNotice>
      <ThemeNotice v-if="data!.undoable" icon="circle-arrow-up">The draft is updated to version {{ data!.origin.version }} of {{ data!.origin.name }}.<template v-if="data!.kept.length"> Your own changes to {{ listed(data!.kept) }} were kept.</template> Reports use it once you publish.
        <template #action>
          <Button v-if="!comparing" size="xs" variant="secondary" :disabled="designing || !comparable" @click="comparing = true">View changes</Button>
          <Button size="xs" variant="ghost" :disabled="designing" @click="undoUpdate">Undo update</Button>
        </template>
      </ThemeNotice>
      <ThemeNotice v-else-if="data!.update && !data!.withdrawn" icon="circle-arrow-up">Version {{ data!.update.version }} from {{ data!.origin.publisher }} is available. You have {{ data!.origin.version }}.
        <template #action><Button size="xs" variant="secondary" :disabled="designing" @click="updating = true">See what's new</Button></template>
      </ThemeNotice>
      <ThemeNotice v-else-if="data!.later" icon="circle-arrow-up">Version {{ data!.later.version }} from {{ data!.origin.publisher }} is available, but needs {{ appName }} {{ data!.later.needs }} or newer. You have {{ data!.origin.version }}.</ThemeNotice>
      <ThemeNotice v-if="data!.todo.length" icon="pencil-line">Still to fill in: {{ listed(data!.todo) }}.
        <template #action><Button size="xs" variant="ghost" @click="leaveTodo">Dismiss</Button></template>
      </ThemeNotice>
    </template>
    <ThemeAgentNote
      v-if="data!.change && !data!.archived"
      :theme-id="id"
      :change="data!.change"
      :viewing="comparing && !!beforeAgent"
      :disabled="designing || !!proposal"
      :broken="!!issues.length"
      :before="async () => ((await persist()) ? revision : null)"
      @view="viewAgentChange"
      @undone="agentChangeUndone"
      @conflict="conflict = true"
    />

    <ClientOnly v-if="comparing">
      <ThemeCompare :doc="previewDoc" :before="beforeCtx" :after="afterCtx" :before-label="beforeAgent ? $t('themes.agent.before') : `Current, version ${data!.version!.number}`" after-label="Draft" :loading="loadingDoc">
        <Button size="sm" variant="ghost" icon="chevron-left" @click="comparing = false">Back to designer</Button>
        <Select v-model="docChoice" size="sm" :options="compareOptions" class="w-full sm:w-72" aria-label="Report to compare" />
      </ThemeCompare>
    </ClientOnly>
    <!-- A kept proposal replaces the draft, so the controls wait while one is being made or shown.
         The assistant is beside the pages. Where that gets narrow, it takes the room of the controls. -->
    <div v-show="!comparing" class="@container/designer flex min-h-0 flex-1">
      <div ref="work" class="flex min-h-0 min-w-0 flex-1">
        <!-- Section rail -->
        <ThemeComponents
          v-if="mode === 'components'"
          ref="componentEditor"
          v-model="edited"
          v-model:chosen="component"
          v-model:part="componentTab"
          :inert="designing && !proposal"
          :theme="{ id, name: data!.name, published: !!data!.version }"
          :files="proposal ? proposedFiles : files"
          :issues="proposal ? [] : issues"
          :working="workingCode"
          :component-names="componentNames"
          :readonly="data!.archived || !!proposal"
          @file="openFile"
        />
        <ThemeCodeEditor
          v-else-if="coding && edited.code"
          ref="fileEditor"
          v-model="edited"
          v-model:file="file"
          :inert="designing && !proposal"
          :files="proposal ? proposedFiles : files"
          :issues="proposal ? [] : issues"
          :component-names="componentNames"
          :readonly="data!.archived || !!proposal"
          :class="['border-r border-line', asking && !proposal && '@max-[1500px]/designer:hidden']"
        />
        <template v-else>
        <nav :inert="designing" :class="['sk-scroll hidden w-48 shrink-0 overflow-y-auto border-r border-line p-2', asking ? '@min-[1340px]/designer:block' : 'lg:block']" aria-label="Theme sections">
          <button
            v-for="s in nav"
            :key="s.key"
            type="button"
            :class="['flex h-8 w-full items-center gap-2.5 rounded-sm px-2 text-left text-sm transition-colors', current.key === s.key ? 'bg-active font-medium text-ink' : 'text-ink-2 hover:bg-hover hover:text-ink']"
            @click="section = s.key"
          >
            <Icon :name="s.icon" :size="15" :class="current.key === s.key ? 'text-ink' : 'text-muted'" />
            {{ s.label }}
          </button>
        </nav>

        <!-- Controls -->
        <aside :inert="designing" :class="['flex w-full shrink-0 flex-col border-r border-line md:w-[340px]', designing && 'opacity-60', asking && 'md:@max-[1100px]/designer:hidden']">
          <div :class="['border-b border-line px-5 py-2', asking ? '@min-[1340px]/designer:hidden' : 'lg:hidden']">
            <h2 class="sr-only">{{ current.label }}</h2>
            <Select :model-value="current.key" aria-label="Section" @update:model-value="(v) => v && (section = v)" :options="nav.map((s) => ({ label: s.label, value: s.key, icon: s.icon }))" size="sm" />
          </div>
          <div :class="['hidden h-10 shrink-0 items-center border-b border-line px-5', asking ? '@min-[1340px]/designer:flex' : 'lg:flex']">
            <h2 class="text-sm font-semibold text-ink">{{ current.label }}</h2>
          </div>
          <div class="sk-scroll min-h-0 flex-1 overflow-y-auto">
            <ThemeOwnSettings v-if="'groups' in current" :key="current.key" v-model="tokens" :groups="current.groups" :fields="fields" />
            <ThemeControls v-else v-model="tokens" :section="current.builtin" :fields="fields" />
          </div>
        </aside>
        </template>

        <!-- Preview -->
        <section v-if="mode !== 'components'" ref="host" class="sk-preview relative hidden min-w-0 flex-1 flex-col md:flex" aria-label="Preview">
          <div class="flex h-10 shrink-0 items-center gap-2 border-b border-line bg-panel px-3 text-xs text-muted">
            <Segmented v-if="coding" v-model="pane" size="xs" aria-label="Beside the code" :options="[{ label: 'Preview', value: 'preview' }, { label: 'Reference', value: 'reference' }]" />
            <Select
              v-model="docChoice"
              size="xs"
              variant="quiet"
              :options="[{ label: 'Sample report', value: 'sample' }, ...engagementOptions]"
              class="max-w-[260px]"
              aria-label="Report to preview"
            />
            <Spinner v-if="loadingDoc" :size="11" />
            <Segmented v-if="data!.published && unpublished" v-model="view" size="xs" aria-label="Version" :options="[{ label: 'Draft', value: 'draft' }, { label: 'Published', value: 'published' }]" />
            <span class="ml-auto tabular-nums">{{ pageCount ? plural(pageCount, "page") : "" }}</span>
            <Select
              v-model="zoom"
              aria-label="Zoom"
              size="xs"
              variant="quiet"
              :options="[
                { label: 'Fit', value: 'fit' },
                { label: '50 %', value: '0.5' },
                { label: '75 %', value: '0.75' },
                { label: '100 %', value: '1' },
              ]"
            />
          </div>
          <div v-if="coding && pane === 'reference'" class="sk-scroll min-h-0 flex-1 overflow-y-auto bg-panel"><ThemeCodeReference :file="file" :code="edited.code!" /></div>
          <p v-if="!proposal && codeIssues.length && view === 'draft'" role="status" class="shrink-0 border-b border-line bg-warning-soft px-4 py-2 text-xs text-ink-2">{{ workingCode ? "The code has errors. Showing the last version that worked." : "The code has errors. They show where they are on the pages." }}</p>
          <h2 class="sr-only">Preview</h2>
          <div v-show="!coding || pane === 'preview'" ref="scroller" class="sk-scroll min-h-0 flex-1 overflow-auto" role="group" aria-label="The report on pages" tabindex="0">
            <div class="sk-preview-pages py-6" :style="{ '--sk-preview-scale': scale }">
              <ClientOnly>
                <PagedDocument :doc="previewDoc" :ctx="previewCtx" :debounce="250" live @paginated="onPaginated" />
              </ClientOnly>
            </div>
          </div>
        </section>
      </div>
      <DesignAssistant
        v-if="asking && canAsk"
        :url="`/api/themes/${id}/generate`"
        v-model:active="designing"
        :before="persist"
        class="w-[340px] border-l border-line max-md:hidden"
        placeholder="e.g. A dark cover with a thin gold line, and finding titles in small capitals"
        files-hint="Your logo as SVG or PNG, or a screenshot or PDF of a document it should look like."
        sends="Only this theme's code and settings, and the files you add, are sent to the AI provider."
        @propose="propose"
        @keep="keepProposal"
        @discard="proposal = null"
        @close="asking = false"
      >
        <template v-if="proposedChanges.length" #proposed>
          <section aria-labelledby="proposed-files">
            <h3 id="proposed-files" class="mb-1 text-xs font-medium text-muted">{{ $t("themes.proposed.files") }}</h3>
            <ul class="-mx-2">
              <li v-for="f in proposedChanges" :key="f.file">
                <component
                  :is="f.how === 'removed' ? 'div' : 'button'"
                  :type="f.how === 'removed' ? undefined : 'button'"
                  :class="['flex min-h-8 w-full items-center gap-3 rounded-sm px-2 py-1 text-left text-sm', f.how === 'removed' ? 'text-muted' : 'text-ink-2 hover:bg-hover hover:text-ink']"
                  @click="f.how !== 'removed' && openProposed(f.file)"
                >
                  <span class="min-w-0 flex-1 font-mono text-xs [overflow-wrap:anywhere]">{{ fileName(f.file) }}</span>
                  <span class="shrink-0 text-xs text-muted">{{ $t(`themes.proposed.${f.how}`) }}</span>
                </component>
              </li>
            </ul>
          </section>
        </template>
      </DesignAssistant>
    </div>

    <ThemeShare v-model:theme="sharing" />
    <ThemeUpdate :id="id" v-model:open="updating" :name="data!.origin?.name ?? data!.name" :before="persist" @updated="updated" />

    <!-- Publish -->
    <ThemePublish
      :id="id"
      v-model:open="publishing"
      :next="(data!.version?.number ?? 0) + 1"
      :suggestion="data!.undoable ? `${data!.origin!.name} ${data!.origin!.version}` : ''"
      :compare="comparable && !comparing"
      :publish="publish"
      @compare="comparing = true"
    />

    <!-- Back to the built-in layout -->
    <Dialog v-model:open="removingCode" title="Switch to the built-in layout?" size="sm">
      <p class="text-sm text-ink-2">The theme's templates, CSS and own settings are removed from the draft. Its components, colours, typography and other built-in settings are kept. Published versions keep their code, and you can restore it from Versions.</p>
      <template #footer>
        <Button variant="ghost" @click="removingCode = false">Cancel</Button>
        <Button variant="danger" @click="removeCode">Remove code</Button>
      </template>
    </Dialog>

    <!-- Leaving with something that isn't saved -->
    <Dialog v-model:open="confirmLeave" :title="save === 'error' ? 'Leave without your latest changes?' : $t('themes.leave.title', { files: formatList(files.unsaved.value) })" size="sm">
      <p class="text-sm text-ink-2">{{ save === "error" ? "Your latest changes couldn't be saved. Keep editing and press Ctrl+S to try again." : $t("themes.leave.about", { files: formatList(files.unsaved.value), count: files.unsaved.value.length }) }}</p>
      <template #footer>
        <Button variant="ghost" @click="leave">Leave</Button>
        <Button variant="primary" @click="confirmLeave = false">Keep editing</Button>
      </template>
    </Dialog>

    <!-- Saved elsewhere in the meantime -->
    <Dialog v-model:open="conflict" :title="$t('themes.conflict.title')" size="sm" stay hide-close>
      <p class="text-sm text-ink-2">{{ $t("themes.conflict.about") }}</p>
      <template #footer>
        <Button variant="ghost" @click="keepMine">{{ $t("themes.conflict.mine") }}</Button>
        <Button variant="primary" @click="takeTheirs">{{ $t("themes.conflict.theirs") }}</Button>
      </template>
    </Dialog>

    <!-- Name -->
    <Dialog v-model:open="editingName" title="Theme name" size="sm">
      <form class="flex flex-col gap-4" @submit.prevent="saveName().then(() => (editingName = false))">
        <TextField v-model="name" label="Name" size="sm" autofocus />
        <TextArea v-model="description" label="Description" :rows="2" placeholder="Where this theme is used" />
      </form>
      <template #footer>
        <Button variant="ghost" @click="editingName = false">Cancel</Button>
        <Button variant="primary" @click="saveName().then(() => (editingName = false))">Save</Button>
      </template>
    </Dialog>

    <!-- Versions -->
    <Sheet v-model:open="showVersions" side="right" title="Versions" width-class="w-[min(92vw,400px)]">
      <div class="px-5 py-4">
      <p class="mb-4 text-sm text-muted">All published versions are kept. Delivered reports keep the version they were delivered with.</p>
      <ol class="flex flex-col">
        <li v-for="v in data!.versions" :key="v.number" class="flex gap-3 border-b border-line py-3 last:border-b-0">
          <span class="w-7 shrink-0 pt-0.5 text-sm font-medium tabular-nums text-muted">{{ v.number }}</span>
          <div class="min-w-0 flex-1">
            <p class="flex items-center gap-2 text-sm text-ink">
              <span class="truncate">{{ v.note || "No note" }}</span>
              <Badge v-if="v.current" tone="success">Current</Badge>
            </p>
            <p class="text-xs text-muted">{{ fullDate(v.date) }}{{ v.author ? ` by ${v.author}` : "" }}</p>
            <p v-if="v.pinnedBy" class="text-xs text-muted">Used by {{ plural(v.pinnedBy, "delivered report") }}</p>
            <p v-if="v.keptBy" class="text-xs text-muted">{{ plural(v.keptBy, "engagement") }} {{ v.keptBy === 1 ? "keeps" : "keep" }} this version</p>
          </div>
          <Button size="xs" variant="ghost" :disabled="v.current && !unpublished" @click="restoreVersion(v.number)">Copy to draft</Button>
        </li>
      </ol>
      </div>
    </Sheet>
  </div>
</template>
