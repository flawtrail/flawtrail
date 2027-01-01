<script setup lang="ts">
import { activityAsked, commentThreadIds, composeReport, docPlainText, findTodos, pageDimensions, wordCount, FINDING_DETAILS, type DocNode, type DocumentMeta, type FieldDefinition, type ReportData, type SectionRole, type ThemeTokens } from "@flawtrail/core";
import { PagedDocument, breathe, createRenderContext, type RenderContext, type VersionEntry } from "@flawtrail/renderer";
import type { CustomComponentSource } from "@flawtrail/renderer/custom";
import { reportTexts } from "@flawtrail/renderer/texts";
import { goToTodo, provideEditorEnv, useSelectedNode } from "@flawtrail/editor";
import { AvatarStack, Button, Dialog, EmptyState, Icon, Kbd, Menu, PaneDivider, Sheet, Spinner, Tabs, Tooltip, toast, type MenuEntry } from "@flawtrail/ui";
import type { Editor } from "@tiptap/core";
import { onKeyStroke, useElementSize, useEventListener, useMediaQuery, useResizeObserver, useSSRWidth, watchDebounced } from "@vueuse/core";
import ReportSection from "./ReportSection.vue";
import type { ReportThread } from "./ReportComments.vue";
import type { OutlineFinding } from "./ReportOutline.vue";
import type { ReportVersionRow } from "./ReportVersions.vue";
import type { AgentChange } from "~/utils/finding-types";

// The team's report workspace. The report is its sections (written here,
// live, one shared room per engagement) and the findings, scope and team
// (rendered from the records by report components). Outline on the left,
// the sections as sheets in the middle, the real pages beside them, and
// comments, versions, the assistant and the block inspector on the right.

const route = useRoute();
const router = useRouter();
const { engagement, refresh: refreshEngagement } = useEngagement();
const id = computed(() => engagement.value.id);
const { user, can } = useMe();
const { data: ws, load: loadWorkspace } = useWorkspace();
// Together with the report: neither needs the other.
const workspaceLoaded = loadWorkspace();

// ── Persistent layout ───────────────────────────────────────────────
type PanelTab = "inspect" | "comments" | "versions" | "assistant";
const DEFAULT_LAYOUT = { outline: true, preview: true, previewShare: null as number | null, panel: null as PanelTab | null, drafts: true, outlineWidth: 264, panelWidth: 340 };
const layoutCookie = useCookie<Partial<typeof DEFAULT_LAYOUT>>("sk-report", { default: () => ({}), maxAge: 60 * 60 * 24 * 365, sameSite: "lax" });
const layout = ref({ ...DEFAULT_LAYOUT, ...layoutCookie.value });
// Nothing is selected when the page opens, so this panel would be empty.
if (layout.value.panel === "inspect") layout.value.panel = null;
watch(layout, (v) => (layoutCookie.value = { ...v }), { deep: true });
const wide = useMediaQuery("(min-width: 1024px)");
const mobileOutline = ref(false);
const mobilePanel = ref(false);
const workspace = ref<HTMLElement | null>(null);
const { width } = useElementSize(workspace, { width: useSSRWidth() ?? 1440, height: 900 });
const focusMode = ref(false);
const reduceMotion = useMediaQuery("(prefers-reduced-motion: reduce)");

// Keep display preferences when writing in focus mode or temporarily making
// space for a panel. The editor and its live collaboration stay mounted.
const panelOpen = computed(() => wide.value && !!layout.value.panel);
const columnsWith = (panel: boolean) => {
  const { outline, outlineWidth, panelWidth, preview } = layout.value;
  return reportColumns({ width: width.value, outline: outline ? outlineWidth : 0, panel: panel ? panelWidth : 0, pages: preview });
};
const columns = computed(() => columnsWith(panelOpen.value));
const outlineOpen = computed(() => wide.value && columns.value.outline);
const previewOpen = computed(() => wide.value && columns.value.pages);
/** The panel would take the place of the pages. */
const panelOrPages = computed(() => previewOpen.value && !columnsWith(true).pages);
function togglePreview() {
  if (!wide.value) return;
  const enable = !previewOpen.value;
  focusMode.value = false;
  layout.value.preview = enable;
  if (enable && !previewOpen.value) layout.value.panel = null;
  if (enable && !previewOpen.value) layout.value.outline = false;
}
function toggleOutline() {
  focusMode.value = false;
  if (!wide.value) {
    mobileOutline.value = !mobileOutline.value;
    return;
  }
  layout.value.outline = !outlineOpen.value;
  if (layout.value.outline && !outlineOpen.value) layout.value.panel = null;
}
onKeyStroke("Escape", (event) => {
  if (!event.defaultPrevented && !document.querySelector('[role="dialog"],[role="menu"],[role="listbox"]')) focusMode.value = false;
});

function openPanel(tab: PanelTab) {
  focusMode.value = false;
  if (!wide.value) {
    layout.value.panel = tab;
    mobilePanel.value = true;
    return;
  }
  layout.value.panel = layout.value.panel === tab ? null : tab;
}
function showPanel(tab: PanelTab) {
  focusMode.value = false;
  layout.value.panel = tab;
  if (!wide.value) mobilePanel.value = true;
}

// ── The report ──────────────────────────────────────────────────────
interface SectionRow {
  id: string;
  title: string;
  role: SectionRole | "";
  order: number;
  content: DocNode | null;
  updatedAt: string;
  openThreads: number;
  changedByAgent: AgentChange | null;
}
interface ReportResponse {
  sections: SectionRow[];
  content: DocNode;
  data: ReportData;
  meta: DocumentMeta;
  tokens: ThemeTokens;
  /** What its theme is called. */
  theme: string;
  components: CustomComponentSource[];
  fields: FieldDefinition[];
  versions: VersionEntry[];
  pictures: PictureSizes;
  access: { canWrite: boolean; canDeliver: boolean; canManage: boolean; canSendLetter: boolean };
}
const [found] = await Promise.all([
  useFetch<ReportResponse>(() => `/api/engagements/${id.value}/report`, {
    key: `report-${id.value}`,
    query: { drafts: computed(() => (layout.value.drafts ? "1" : "0")) },
  }),
  workspaceLoaded,
]);
const { data, refresh } = mustLoad(found);
const tokens = useSteady(() => data.value!.tokens);
const registry = useComponentRegistry(tokens);

const access = computed(() => data.value!.access);
const canWrite = computed(() => access.value.canWrite);
const canDeliver = computed(() => access.value.canDeliver && ["active", "reporting", "delivered"].includes(engagement.value.status));
const numbered = computed(() => tokens.value.typography.numberedHeadings);
const language = computed(() => data.value!.meta.language);
await reportTexts(language.value);

const sections = ref<SectionRow[]>([]);
watch(
  () => data.value?.sections,
  (s) => s && (sections.value = s.map((x) => ({ ...x }))),
  { immediate: true },
);
const titleOf = (sid: string | null) => sections.value.find((s) => s.id === sid)?.title ?? "";

// What each section says right now (from its editor), for the preview.
const live = shallowRef<Record<string, DocNode>>({});
function onSectionUpdate(sid: string, json: DocNode) {
  live.value = { ...live.value, [sid]: json };
  retry();
}
const sectionInputs = computed(() => sections.value.map((s) => ({ id: s.id, title: s.title, role: s.role, content: live.value[s.id] ?? s.content })));
const composed = computed(() => composeReport(sectionInputs.value, data.value!.data));
const words = computed(() => wordCount(sectionInputs.value.map((s) => docPlainText(s.content)).join(" ")));
const findingsAt = computed(() => sectionInputs.value.find((s) => s.content?.content?.some((b) => b.type === "componentBlock" && b.attrs?.name === FINDING_DETAILS))?.id ?? null);

const todoWords = computed(() => ws.value?.todoWords ?? []);

const renderCtx = computed<RenderContext>(() =>
  createRenderContext({
    tokens: tokens.value,
    meta: data.value!.meta,
    fieldDefs: data.value!.fields,
    components: registry.value,
    report: data.value!.data,
    versions: data.value!.versions,
    assetUrl: lightAssetUrl,
    mode: "editor",
    todoWords: todoWords.value,
    missing: missingComponentText,
  }),
);
const nearPictures = useNearPictures(() => data.value?.pictures);
const previewCtx = computed<RenderContext>(() => ({ ...renderCtx.value, assetUrl: nearPictures.assetUrl, mode: "preview" }));

// The activity log comes along only when a section shows it, and only what that shows.
watchDebounced(
  () => JSON.stringify(activityAsked(sectionInputs.value.map((s) => s.content))),
  () => refresh(),
  { debounce: 800 },
);

// The findings the report writes out, with their QA state, for the outline.
const outlineFindings = ref<OutlineFinding[] | null>(null);
interface FindingItem {
  id: string;
  ref: string | null;
  title: string;
  severity: string;
  state: string | null;
  todos: number | null;
}
async function loadFindings() {
  const r = await $fetch<{ items: FindingItem[] }>(`/api/engagements/${id.value}/findings`).catch(sayStale);
  if (r) outlineFindings.value = r.items.filter((f) => f.ref && f.state && f.state !== "triage" && f.state !== "dismissed");
}

// ── Live editing ────────────────────────────────────────────────────
const provider = useRoom(
  computed(() => `report:${id.value}`),
  // Renames, new sections, findings and comments by others.
  () => {
    void refresh();
    void loadThreads();
    void loadFindings();
  },
);
const liveFailed = ref(false);
onMounted(() =>
  setTimeout(() => {
    if (!provider.value?.synced.value) liveFailed.value = true;
  }, 6000),
);
watch(
  () => provider.value?.synced.value,
  (s) => s && (liveFailed.value = false),
);
const synced = computed(() => !!provider.value?.synced.value);
const ready = computed(() => synced.value || liveFailed.value);
const ydoc = computed(() => (synced.value && !liveFailed.value ? provider.value!.doc : null));
/** How many sections are open. They come one after the other, so that the first is there at once. */
const opened = ref(0);
watch(
  ready,
  async (is) => {
    if (!is) return;
    while (opened.value < sections.value.length) {
      opened.value++;
      await breathe();
    }
    opened.value = Infinity;
  },
  { immediate: true },
);
const editable = computed(() => canWrite.value && !!ydoc.value && !!provider.value?.canEdit.value);
const peers = computed(() => (provider.value?.peers.value ?? []).filter((p) => p.id !== user.value?.id));
const me = computed(() => (user.value ? { name: user.value.name, color: colorFor(user.value.id) } : null));
const sync = computed<Omit<SaveState, "key">>(() => {
  const p = provider.value;
  if (!canWrite.value && !p?.pending.value) return { icon: "lock", text: "Read-only", hint: "You can read this report but not edit it." };
  if (liveFailed.value) return { icon: "cloud-off", text: "Offline", hint: "Not connected, so you can't edit right now.", bad: true };
  return p ? saveState(p) : { icon: "loader", text: "Connecting", hint: "Connecting to the live report." };
});

const editors = shallowRef<Record<string, Editor>>({});
const activeId = ref<string | null>(null);
const activeEditor = computed<Editor | null>(() => (activeId.value ? (editors.value[activeId.value] ?? null) : null));
const { views: pluginViews } = usePlugins();
const providers = computed(() => engagement.value.pluginsExcluded ? [] : pluginViews("sidebar").flatMap(({ plugin, view }) =>
  plugin.snapshots.filter(s => s.view === view.id).map(s => ({ plugin, view, label: s.label, collection: s.collection, prefix: [plugin.id, view.id, s.collection].join("/") + "/" }))));
type Provider = (typeof providers.value)[number];
const source = computed(() => {
  const key = inspecting.value?.attrs.pluginSource;
  if (!editable.value || typeof key !== "string") return;
  const provider = providers.value.find(p => key.startsWith(p.prefix));
  const document = provider && key.slice(provider.prefix.length);
  if (provider && document && /^[\w-]{1,64}$/.test(document)) return { provider, document, href: "/plugins/" + provider.plugin.id + "/" + provider.view.id + "?at=" + document };
});
const picker = shallowRef<{ provider: Provider; document?: string }>();
const preview = shallowRef<{ document: string; url: string; title: string; file: File }>();
const choosing = computed({ get: () => !!picker.value, set: v => { if (!v) picker.value = undefined; } });
watch(picker, () => { preview.value = undefined; });
const inserting = ref(false);
// A plugin may propose a raster image. Only the host can approve and persist a report asset.
async function propose(document: string, png: Blob) {
  const selected = picker.value;
  if (!selected || preview.value || (selected.document && selected.document !== document)) throw new Error("Invalid selection.");
  const { plugin, collection } = selected.provider;
  const record = await $fetch<{ engagementId: string; title: string }>("/api/plugins/" + plugin.id + "/documents/" + collection + "/" + document);
  if (record.engagementId !== id.value) throw new Error("Choose a document from this engagement.");
  const header = new DataView(await png.slice(0, 24).arrayBuffer());
  if (header.byteLength < 24 || header.getUint32(0) !== 0x89504e47 || header.getUint32(4) !== 0x0d0a1a0a || header.getUint32(16) > 4096 || header.getUint32(20) > 4096) throw new Error("Invalid PNG.");
  const bitmap = await createImageBitmap(png);
  const canvas = window.document.createElement("canvas");
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0);
  bitmap.close();
  const image = await new Promise<Blob | null>(done => canvas.toBlob(done, "image/png"));
  if (image && picker.value === selected) preview.value = { document, title: record.title, url: canvas.toDataURL(), file: new File([image], record.title + ".png", { type: "image/png" }) };
}
async function snapshot() {
  const editor = activeEditor.value, selected = picker.value, proposal = preview.value;
  if (!editor || !editable.value || inserting.value || !selected || !proposal) return;
  inserting.value = true;
  const engagementId = id.value;
  const { title, document, file } = proposal;
  const pluginSource = selected.provider.prefix + document;
  const replace = !!selected.document;
  try {
    const { id: assetId } = await uploadAsset(file, "image", engagementId);
    const figure = { assetId, alt: title, caption: title, pluginSource };
    if (selected !== picker.value || id.value !== engagementId || editor !== activeEditor.value || !editable.value || (replace && inspecting.value?.attrs.pluginSource !== pluginSource)) {
      toast.error($t('plugins.documents.selection'));
      return;
    }
    const chain = editor.chain().focus();
    if (replace) chain.updateFigure({ assetId: figure.assetId }).run();
    else chain.insertFigure(figure).run();
    picker.value = undefined;
    toast.success(replace ? $t('plugins.documents.refreshed') : $t('plugins.documents.inserted'));
  } catch (e) { toast.error(errorMessage(e)); }
  finally { inserting.value = false; }
}
function onEditorReady(sid: string, e: Editor) {
  editors.value = { ...editors.value, [sid]: e };
}
const sectionRefs: Record<string, { focusTitle: () => void; focusText: () => void } | null> = {};

// ── AI ──────────────────────────────────────────────────────────────
const aiStatus = ref<{ enabled: boolean; blockedLabels: string[]; sendsContext: boolean; notice: string } | null>(null);
const aiEnabled = computed(() => !!aiStatus.value?.enabled && canWrite.value);
const aiBlocked = computed(() => {
  const e = engagement.value;
  if (e.aiExcluded) return "AI is turned off for this engagement. A lead can change that in its settings.";
  if (e.label && aiStatus.value?.blockedLabels.includes(e.label)) return `AI is turned off for everything classified “${e.label.replace(/-/g, " ")}”.`;
  return null;
});
const aiFocus = ref(0);

// ── Comments ────────────────────────────────────────────────────────
const threads = ref<ReportThread[]>([]);
const threadsState = ref<"loading" | "loaded" | "failed">("loading");
const canComment = ref(can("comments.write"));
const activeThread = ref<string | null>(null);
async function loadThreads() {
  const r = await $fetch<{ items: ReportThread[]; canComment: boolean }>(`/api/engagements/${id.value}/threads`).catch((e) => {
    if (threadsState.value === "loaded") sayStale(e);
    else threadsState.value = "failed";
  });
  if (!r) return;
  threadsState.value = "loaded";
  threads.value = r.items;
  canComment.value = r.canComment;
}
const openThreadCount = computed(() => threads.value.filter((t) => !t.resolved).length);
const threadsBySection = computed(() => {
  const m: Record<string, number> = {};
  for (const t of threads.value) if (!t.resolved && t.field) m[t.field] = (m[t.field] ?? 0) + 1;
  return m;
});
const orphaned = computed(() => {
  const present = new Set<string>();
  for (const s of sectionInputs.value) for (const tid of commentThreadIds(s.content)) present.add(tid);
  return new Set(threads.value.filter((t) => !present.has(t.id)).map((t) => t.id));
});

// The editor asks for a thread when someone comments on a selection.
const commentDraft = ref<{ quote: string; section: string; resolve: (id: string | null) => void } | null>(null);
function startComment(quote: string): Promise<string | null> {
  const sid = activeId.value;
  if (!sid) return Promise.resolve(null);
  commentDraft.value?.resolve(null);
  showPanel("comments");
  return new Promise((resolve) => {
    commentDraft.value = { quote, section: sid, resolve };
  });
}
async function submitDraft(body: string) {
  const d = commentDraft.value;
  if (!d) return;
  const r = await api<{ id: string }>(`/api/engagements/${id.value}/threads`, { method: "POST", body: { field: d.section, quote: d.quote, body } });
  commentDraft.value = null;
  d.resolve(r.id);
  activeThread.value = r.id;
  await loadThreads();
}
function cancelDraft() {
  commentDraft.value?.resolve(null);
  commentDraft.value = null;
}
async function reply(threadId: string, body: string) {
  await api(`/api/threads/${threadId}/comments`, { method: "POST", body: { body } });
  await loadThreads();
}
async function resolveThread(threadId: string, resolved: boolean) {
  await api(`/api/threads/${threadId}`, { method: "PATCH", body: { resolved } });
  if (resolved && activeThread.value === threadId) activeThread.value = null;
  await loadThreads();
}
async function removeThread(threadId: string) {
  const t = threads.value.find((x) => x.id === threadId);
  await api(`/api/threads/${threadId}`, { method: "DELETE" });
  // Take the highlight out of the text too.
  const e = t?.field ? editors.value[t.field] : null;
  if (e && editable.value && !e.isDestroyed) {
    const { tr, doc } = e.state;
    const type = e.schema.marks.comment;
    if (type) {
      doc.descendants((node, pos) => {
        if (node.isText && node.marks.some((m) => m.type === type && m.attrs.threadId === threadId)) tr.removeMark(pos, pos + node.nodeSize, type);
      });
      if (tr.docChanged) e.view.dispatch(tr);
    }
  }
  await loadThreads();
}
async function removeComment(commentId: string) {
  await api(`/api/comments/${commentId}`, { method: "DELETE" });
  await loadThreads();
}

// ── Editor environment ──────────────────────────────────────────────
const spelling = useSpelling(() => engagementNames(engagement.value));
provideEditorEnv({
  components: registry,
  themeName: computed(() => data.value!.theme),
  renderCtx,
  snippets: computed(() => ws.value?.snippets ?? []),
  assetUrl: lightAssetUrl,
  upload: (file: File) => pictureForText(file, id.value),
  comment: can("comments.write") ? startComment : undefined,
  ai: () => {
    showPanel("assistant");
    aiFocus.value++;
  },
  aiEnabled,
  spelling: spelling.env,
  todoWords,
});

// The block inspector follows the selection in the section being edited.
const selected = useSelectedNode(activeEditor);
const inspecting = computed(() => (selected.value && ["componentBlock", "componentInline", "figure"].includes(selected.value.type) ? selected.value : null));
watch(
  () => (inspecting.value ? `${activeId.value}:${inspecting.value.type}@${inspecting.value.pos}` : null),
  (key, prev) => {
    if (!key || key === prev || !wide.value || focusMode.value || panelOrPages.value) return;
    if (layout.value.panel !== "assistant" && layout.value.panel !== "comments") layout.value.panel = "inspect";
  },
);

/** Without room for the panel, what can be set on a block stands above the pages. */
const aboveThePages = computed(() => {
  const node = inspecting.value;
  if (!node || !panelOrPages.value) return false;
  const def = registry.value.find((c) => c.name === node.attrs.name);
  return node.type === "figure" || !def || def.args.length > 0;
});

// ── Scrolling and the outline ───────────────────────────────────────
const canvas = ref<HTMLElement | null>(null);
const inView = ref<string | null>(null);
function sectionEl(sid: string) {
  return canvas.value?.querySelector<HTMLElement>(`[data-section="${CSS.escape(sid)}"]`) ?? null;
}
function onScroll() {
  const els = Array.from(canvas.value?.querySelectorAll<HTMLElement>("[data-section]") ?? []);
  const top = (canvas.value?.getBoundingClientRect().top ?? 0) + 140;
  let cur = els[0]?.dataset.section ?? null;
  for (const el of els) {
    if (el.getBoundingClientRect().top <= top) cur = el.dataset.section ?? cur;
    else break;
  }
  // At the very end the last sections can't reach the top: the last one is the one being read.
  const c = canvas.value;
  if (c && c.scrollTop > 0 && c.scrollTop + c.clientHeight >= c.scrollHeight - 4) cur = els.at(-1)?.dataset.section ?? cur;
  inView.value = cur;
}
function jump(sid: string) {
  const el = sectionEl(sid);
  if (el && canvas.value) canvas.value.scrollTo({ top: el.offsetTop - 16, behavior: reduceMotion.value ? "auto" : "smooth" });
  mobileOutline.value = false;
}
const { soon, retry } = useSoon();
/** To one of the TODOs in a section, counted from 0. */
function jumpToTodo(sid: string, n = 0) {
  const there = soon(() => !!editors.value[sid] && goToTodo(editors.value[sid], n));
  if (there) mobileOutline.value = false;
  else jump(sid);
}
function selectThread(threadId: string) {
  activeThread.value = threadId;
  const el = canvas.value?.querySelector<HTMLElement>(`span[data-thread="${CSS.escape(threadId)}"]`);
  if (el) el.scrollIntoView({ block: "center", behavior: reduceMotion.value ? "auto" : "smooth" });
  else {
    const t = threads.value.find((x) => x.id === threadId);
    if (t?.field) jump(t.field);
  }
}
function onCanvasClick(e: MouseEvent) {
  const t = (e.target as HTMLElement).closest<HTMLElement>("span[data-thread]");
  if (t?.dataset.thread) {
    activeThread.value = t.dataset.thread;
    if (layout.value.panel !== "comments" || !panelOpen.value) showPanel("comments");
  }
}
watch(activeThread, (tid) => {
  canvas.value?.querySelectorAll("span[data-thread].is-active").forEach((el) => el.classList.remove("is-active"));
  if (tid) canvas.value?.querySelectorAll(`span[data-thread="${CSS.escape(tid)}"]`).forEach((el) => el.classList.add("is-active"));
});

// ── Sections ────────────────────────────────────────────────────────
async function addSection(after: string | null) {
  const r = await api<{ id: string }>(`/api/engagements/${id.value}/sections`, { method: "POST", body: { title: "New section", after } });
  await refresh();
  await nextTick();
  jump(r.id);
  setTimeout(() => sectionRefs[r.id]?.focusTitle(), 250);
}
function renameFromOutline(sid: string) {
  jump(sid);
  setTimeout(() => sectionRefs[sid]?.focusTitle(), 300);
}
async function renameSection(sid: string, title: string) {
  const s = sections.value.find((x) => x.id === sid);
  if (!s) return;
  const old = s.title;
  s.title = title;
  try {
    await api(`/api/sections/${sid}`, { method: "PATCH", body: { title } });
  } catch {
    s.title = old;
  }
}
async function setRole(sid: string, role: SectionRole | "") {
  const s = sections.value.find((x) => x.id === sid);
  if (!s || s.role === role) return;
  const old = s.role;
  s.role = role;
  try {
    await api(`/api/sections/${sid}`, { method: "PATCH", body: { role } });
  } catch {
    s.role = old;
  }
}
async function reorder(ids: string[]) {
  const old = sections.value;
  sections.value = ids.map((x) => old.find((s) => s.id === x)!).filter(Boolean);
  try {
    await api(`/api/engagements/${id.value}/sections/order`, { method: "POST", body: { ids } });
  } catch {
    sections.value = old;
    await refresh();
  }
}
const removing = ref<SectionRow | null>(null);
function askRemove(sid: string) {
  removing.value = sections.value.find((s) => s.id === sid) ?? null;
}
const removeThreads = computed(() => (removing.value ? (threadsBySection.value[removing.value.id] ?? 0) : 0));
async function removeSection() {
  const s = removing.value;
  if (!s) return;
  await api(`/api/sections/${s.id}`, { method: "DELETE" });
  removing.value = null;
  const rest = { ...editors.value };
  delete rest[s.id];
  editors.value = rest;
  if (activeId.value === s.id) activeId.value = null;
  toast.success(`Deleted “${s.title}”`);
  await Promise.all([refresh(), loadThreads()]);
}

// ── What agents changed ─────────────────────────────────────────────
const changesOf = ref<string | null>(null);
const changesOpen = ref(false);
/** With the text as it is in the editor right now. */
const compared = computed(() => {
  const s = sections.value.find((x) => x.id === changesOf.value);
  return s && { ...s, content: live.value[s.id] ?? s.content };
});
function showChanges(sid: string) {
  changesOf.value = sid;
  changesOpen.value = true;
}
/** From the dialog that delivers the report, which can know of a change before this page does. */
async function readBeforeDelivery(sid: string) {
  await refresh();
  jump(sid);
  const change = sections.value.find((x) => x.id === sid)?.changedByAgent;
  if (change?.since) showChanges(sid);
}
async function markRead(sid: string) {
  const s = sections.value.find((x) => x.id === sid);
  if (!s?.changedByAgent) return;
  await api(`/api/sections/${sid}/read`, { method: "POST", body: { version: s.changedByAgent.version } });
  changesOpen.value = false;
  await refresh();
}

// ── Preview ─────────────────────────────────────────────────────────
const pages = ref<number | null>(null);
const previewHost = ref<HTMLElement | null>(null);
const previewId = useId();
const previewScale = ref(0.5);
const pagePx = computed(() => (pageDimensions(tokens.value).width / 25.4) * 96);
const previewLimits = computed(() => pagesLimits(columns.value.room, pagePx.value));
const previewCss = computed(() => pagesWidthCss(layout.value.previewShare, columns.value.taken, pagePx.value));
const previewWidth = computed({
  get: () => pagesWidth(layout.value.previewShare, columns.value.room, pagePx.value),
  set: (px) => (layout.value.previewShare = Number((px / columns.value.room).toFixed(4))),
});
const resizePreview = (d: -1 | 1) => (previewWidth.value = Math.max(previewLimits.value.min, Math.min(previewLimits.value.max, previewWidth.value + d * 80)));
useResizeObserver(previewHost, ([entry]) => {
  const w = entry?.contentRect.width;
  if (!w) return;
  // Larger or smaller, the same lines stay in view.
  const host = entry.target;
  const at = host.scrollTop / previewScale.value;
  previewScale.value = Math.min(1, Math.max(0.2, (w - 40) / pagePx.value));
  void nextTick(() => (host.scrollTop = at * previewScale.value));
});
// The button that was pressed is gone, and the one that undoes it stands in the same place.
const hideButton = ref<HTMLElement | null>(null);
const showButton = ref<HTMLElement | null>(null);
async function pressPreview() {
  togglePreview();
  await nextTick();
  (hideButton.value ?? showButton.value)?.focus();
}

// ── Files and delivery ──────────────────────────────────────────────
const { busy: fileBusy, download } = useReportFiles(() => id.value);
const downloadLive = (format: ReportFormat) => void download(format, { drafts: layout.value.drafts });
const deliverOpen = ref(false);
/** The letter for the customer, where the organisation has them. It says when the report was delivered. */
const canSendLetter = computed(() => access.value.canSendLetter && engagement.value.reports.length > 0);
const letterOpen = ref(false);
/** The version somebody makes a link to. */
const sharing = ref<ReportVersionRow | null>(null);
const versionsKey = ref(0);
watch(
  () => route.query.deliver,
  (d) => {
    if (d !== "1") return;
    if (canDeliver.value) deliverOpen.value = true;
    const query = { ...route.query };
    delete query.deliver;
    void router.replace({ query });
  },
  { immediate: true },
);
async function onDelivered(r: { version: number; released: number }) {
  // The panel that opens says which ones nobody got.
  const got = r.released - engagement.value.findings.noSystem;
  toast.success(`Delivered version ${r.version}`, {
    description: got > 0 ? `${plural(got, "finding")} released to the system owners. The PDF is rendering.` : "The PDF is rendering.",
  });
  versionsKey.value++;
  showPanel("versions");
  await Promise.all([refreshEngagement(), refresh(), loadFindings()]);
}
function openPrint(opts: { version?: number; drafts?: boolean } = {}) {
  const q = new URLSearchParams();
  if (opts.version) q.set("v", String(opts.version));
  if (opts.drafts) q.set("drafts", "1");
  const qs = q.toString();
  window.open(`/print/${id.value}${qs ? `?${qs}` : ""}`, "_blank");
}
const menu = computed<MenuEntry[]>(() => [
  ...(editable.value ? providers.value.map(p => ({ label: p.label, icon: p.view.icon, onSelect: () => {
    if (activeEditor.value) picker.value = { provider: p };
    else toast.error("Click in a report section first.");
  } })) : []),
  { label: "Open print view", icon: "printer", onSelect: () => openPrint({ drafts: layout.value.drafts }) },
  { label: "Download PDF", icon: "file-down", shortcut: "Mod+Shift+E", onSelect: () => downloadLive("pdf") },
  ...(can("reports.word") ? [{ label: "Download as Word", icon: "pencil-line", onSelect: () => downloadLive("docx") }] : []),
  { separator: true },
  { label: "Include findings in QA", icon: "file-clock", checked: layout.value.drafts, onSelect: () => (layout.value.drafts = !layout.value.drafts) },
  // The same as dragging the edge between them.
  ...(previewOpen.value && !focusMode.value
    ? [
        { label: "Wider page preview", icon: "maximize-2", disabled: previewWidth.value >= previewLimits.value.max, onSelect: () => resizePreview(1) },
        { label: "Narrower page preview", icon: "minimize-2", disabled: previewWidth.value <= previewLimits.value.min, onSelect: () => resizePreview(-1) },
      ]
    : []),
  ...(canWrite.value ? spelling.menuEntries(language.value) : []),
  ...(canDeliver.value ? [{ separator: true } as MenuEntry, { label: engagement.value.reports.length ? "Deliver a new version…" : "Deliver report…", icon: "send", onSelect: () => (deliverOpen.value = true) }] : []),
  ...(canSendLetter.value ? [...(canDeliver.value ? [] : [{ separator: true } as MenuEntry]), { label: "Customer letter…", icon: "mail", onSelect: () => (letterOpen.value = true) }] : []),
  ...(canWrite.value ? [{ separator: true } as MenuEntry, { label: "Add section", icon: "plus", onSelect: () => void addSection(null) }] : []),
]);

// ── Lifecycle ───────────────────────────────────────────────────────
async function loadAi() {
  aiStatus.value = await $fetch<{ enabled: boolean; blockedLabels: string[]; sendsContext: boolean; notice: string }>("/api/ai/status").catch(() => null);
}
onMounted(async () => {
  await loadAi();
  if (layout.value.panel === "assistant" && !aiEnabled.value) layout.value.panel = null;
  void loadThreads();
  void loadFindings();
  onScroll();
});
// The same after the computer slept or the connection was gone.
useEventListener(
  () => (import.meta.client ? document : null),
  "visibilitychange",
  () => {
    if (document.visibilityState !== "visible") return;
    void refresh();
    void loadThreads();
    void loadFindings();
    if (!aiStatus.value) void loadAi();
  },
);

// ── Keyboard ────────────────────────────────────────────────────────
const mod = (e: KeyboardEvent) => e.ctrlKey || e.metaKey;
onKeyStroke((e) => mod(e) && e.altKey && (e.code === "BracketLeft" || e.key === "["), (e) => {
  e.preventDefault();
  toggleOutline();
});
onKeyStroke((e) => mod(e) && e.altKey && (e.code === "BracketRight" || e.key === "]"), (e) => {
  e.preventDefault();
  openPanel(layout.value.panel ?? "comments");
});
onKeyStroke((e) => mod(e) && e.altKey && e.code === "KeyP", (e) => {
  e.preventDefault();
  togglePreview();
});
// In the text, the editor's own Mod+J opens the assistant; this covers the rest of the page.
onKeyStroke((e) => mod(e) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "j", (e) => {
  if (!aiEnabled.value || e.defaultPrevented) return;
  e.preventDefault();
  if (layout.value.panel === "assistant" && panelOpen.value) layout.value.panel = null;
  else {
    showPanel("assistant");
    aiFocus.value++;
  }
});
onKeyStroke((e) => mod(e) && e.shiftKey && e.key.toLowerCase() === "e", (e) => {
  e.preventDefault();
  downloadLive("pdf");
});

useCommandSource(() => [
  { id: "rep-preview", label: previewOpen.value ? "Hide page preview" : "Show page preview", icon: "book-open", group: "Report", shortcut: "Mod+Alt+P", run: togglePreview },
  { id: "rep-outline", label: "Show or hide outline", icon: "list-tree", group: "Report", shortcut: "Mod+Alt+[", run: toggleOutline },
  { id: "rep-comments", label: "Report comments", icon: "message-square", group: "Report", run: () => showPanel("comments") },
  { id: "rep-versions", label: "Delivered versions", icon: "history", group: "Report", run: () => showPanel("versions") },
  { id: "rep-pdf", label: "Download report as PDF", icon: "file-down", group: "Report", shortcut: "Mod+Shift+E", run: () => downloadLive("pdf") },
  ...(can("reports.word") ? [{ id: "rep-word", label: "Download report as Word", icon: "pencil-line", group: "Report", run: () => downloadLive("docx") }] : []),
  { id: "rep-print", label: "Open print view", icon: "printer", group: "Report", run: () => openPrint({ drafts: layout.value.drafts }) },
  ...(canDeliver.value ? [{ id: "rep-deliver", label: "Deliver report…", icon: "send", group: "Report", run: () => void (deliverOpen.value = true) }] : []),
  ...(canSendLetter.value ? [{ id: "rep-letter", label: "Customer letter…", icon: "mail", group: "Report", run: () => void (letterOpen.value = true) }] : []),
  ...(aiEnabled.value && !aiBlocked.value ? [{ id: "rep-ai-summary", label: "AI: Draft executive summary", icon: "sparkles", group: "Report", run: () => showPanel("assistant") }] : []),
  ...sections.value.map((s, i) => ({ id: `rep-s-${s.id}`, label: `${numbered.value ? `${i + 1} ` : ""}${s.title}`, icon: "hash", group: "Sections", run: () => jump(s.id) })),
]);

// ── Panel tabs ──────────────────────────────────────────────────────
const tabs = computed(() =>
  [
    { label: "Block", value: "inspect" },
    { label: "Comments", value: "comments", count: openThreadCount.value || undefined },
    { label: "Versions", value: "versions", count: engagement.value.reports.length || undefined },
    aiEnabled.value ? { label: "Assistant", value: "assistant" } : null,
  ].filter(Boolean) as { label: string; value: PanelTab; count?: number }[],
);
const delivered = computed(() => engagement.value.reports[0] ?? null);
const agentChanged = computed(() => new Set(sections.value.filter((s) => s.changedByAgent).map((s) => s.id)));
const outlineSections = computed(() => sectionInputs.value.map((s) => ({ id: s.id, title: s.title, openThreads: threadsBySection.value[s.id] ?? 0, todos: findTodos(s.content, todoWords.value).length, changed: agentChanged.value.has(s.id) })));
</script>

<template>
  <div ref="workspace" class="flex h-full min-h-0 flex-col bg-bg" :class="focusMode && 'sk-report-focus'">
    <!-- Toolbar -->
    <div class="report-toolbar relative z-10 flex min-h-12 shrink-0 items-center gap-1 border-b border-line bg-panel px-2 lg:px-4 max-lg:[&_button]:min-h-10 max-lg:[&_button]:min-w-10 max-[360px]:[&_button]:min-w-8">
      <Tooltip v-if="!focusMode" content="Outline" shortcut="Mod+Alt+[">
        <button
          type="button"
          class="flex h-8 items-center gap-2 rounded-md px-2 text-sm font-medium hover:bg-hover"
          :class="outlineOpen ? 'bg-accent-soft text-accent' : 'text-muted'"
          aria-label="Toggle outline"
          :aria-pressed="outlineOpen"
          @click="toggleOutline"
        >
          <Icon name="list-tree" :size="17" /><span class="hidden lg:inline">Outline</span>
        </button>
      </Tooltip>
      <span v-else class="min-w-0 truncate px-2 text-sm font-semibold">{{ engagement.title }}</span>
      <Tooltip :content="sync.hint">
        <span class="ml-1 flex min-w-0 items-center gap-1.5 text-xs max-sm:truncate sm:ml-2 sm:border-l sm:border-line sm:pl-3" :class="sync.bad ? 'text-danger' : 'text-muted'" aria-live="polite">
          <Spinner v-if="sync.icon === 'loader'" :size="12" />
          <Icon v-else :name="sync.icon" :size="15" :class="sync.icon === 'cloud-check' && 'text-success'" />{{ sync.text }}
        </span>
      </Tooltip>
      <AvatarStack v-if="peers.length" :people="peers" :size="22" class="ml-2 max-sm:hidden" />

      <div class="ml-auto flex shrink-0 items-center gap-1">
        <button type="button" class="flex h-8 items-center gap-1.5 rounded-md px-2 text-sm font-medium text-ink-2 hover:bg-hover" :aria-label="focusMode ? 'Exit focus mode' : 'Focus mode'" @click="focusMode = !focusMode">
          <Icon :name="focusMode ? 'minimize-2' : 'focus'" :size="16" />
          <span :class="!focusMode && 'hidden lg:inline'">{{ focusMode ? "Exit focus" : "Focus" }}</span>
          <span v-if="focusMode" class="hidden lg:inline"><Kbd shortcut="Esc" class="ml-1" /></span>
        </button>
      </div>

      <div v-show="!focusMode" class="flex shrink-0 items-center gap-1">
        <Tooltip content="Page preview" shortcut="Mod+Alt+P">
          <button type="button" class="hidden h-8 items-center gap-1.5 rounded-md px-2 text-sm font-medium hover:bg-hover lg:flex" :class="previewOpen ? 'bg-accent-soft text-accent' : 'text-muted'" aria-label="Page preview" :aria-pressed="previewOpen" @click="togglePreview">
            <Icon name="book-open" :size="17" /> Preview
          </button>
        </Tooltip>
        <Tooltip content="Comments">
          <button type="button" class="relative grid size-8 place-items-center rounded-md hover:bg-hover hover:text-ink" :class="panelOpen && layout.panel === 'comments' ? 'bg-accent-soft text-accent' : 'text-muted'" :aria-label="openThreadCount ? `Comments, ${openThreadCount} open` : 'Comments'" :aria-pressed="panelOpen && layout.panel === 'comments'" @click="openPanel('comments')">
            <Icon name="message-square" :size="17" />
            <span v-if="openThreadCount" class="absolute right-0.5 top-0.5 min-w-3.5 rounded-full bg-attention px-1 text-[0.59375rem] font-semibold leading-3.5 text-[#2b1d05]">{{ openThreadCount }}</span>
          </button>
        </Tooltip>
        <Tooltip content="Delivered versions">
          <button type="button" class="grid size-8 place-items-center rounded-md hover:bg-hover hover:text-ink" :class="panelOpen && layout.panel === 'versions' ? 'bg-accent-soft text-accent' : 'text-muted'" aria-label="Delivered versions" :aria-pressed="panelOpen && layout.panel === 'versions'" @click="openPanel('versions')">
            <Icon name="history" :size="17" />
          </button>
        </Tooltip>
        <Tooltip v-if="aiEnabled" content="Assistant" shortcut="Mod+J">
          <button type="button" class="grid size-8 place-items-center rounded-md hover:bg-hover hover:text-ink" :class="panelOpen && layout.panel === 'assistant' ? 'bg-accent-soft text-accent' : 'text-muted'" aria-label="Assistant" :aria-pressed="panelOpen && layout.panel === 'assistant'" @click="openPanel('assistant')">
            <Icon name="sparkles" :size="17" />
          </button>
        </Tooltip>
        <Tooltip content="Block settings" shortcut="Mod+Alt+]">
          <button type="button" class="hidden size-8 place-items-center rounded-md hover:bg-hover hover:text-ink lg:grid" :class="panelOpen && layout.panel === 'inspect' ? 'bg-accent-soft text-accent' : 'text-muted'" aria-label="Block settings" :aria-pressed="panelOpen && layout.panel === 'inspect'" @click="openPanel('inspect')">
            <Icon name="panel-right" :size="17" />
          </button>
        </Tooltip>

        <div class="mx-1 hidden h-5 w-px bg-line sm:block" />
        <ReportDownload class="max-sm:hidden" what="the current report" shortcut="Mod+Shift+E" :busy="fileBusy === 'live'" :disabled="!!fileBusy" :password="engagement.pdf.protected" @download="downloadLive" />
        <!-- In reporting, the engagement header carries the Deliver button. -->
        <Button v-if="canDeliver && engagement.status !== 'reporting'" class="max-sm:hidden" size="sm" variant="secondary" icon="send" @click="deliverOpen = true">
          {{ engagement.reports.length ? "Deliver again" : "Deliver" }}
        </Button>
        <Menu :items="menu" placement="bottom-end" width="w-60">
          <button type="button" class="grid size-8 place-items-center rounded-md text-muted hover:bg-hover hover:text-ink" aria-label="More report actions">
            <Icon name="ellipsis" :size="17" />
          </button>
        </Menu>
      </div>
    </div>

    <div v-if="source && !wide" class="flex shrink-0 items-center justify-between gap-2 border-b border-line bg-panel px-3 py-2">
      <a class="text-sm text-accent" target="_blank" rel="noopener" :href="source.href">{{ $t("plugins.documents.edit") }}</a>
      <Button icon="refresh-cw" size="xs" :loading="inserting" @click="picker = source">{{ $t("plugins.documents.refresh") }}</Button>
    </div>

    <!-- State of the report -->
    <div v-if="liveFailed && canWrite" class="flex shrink-0 items-center gap-2 border-b border-line bg-[var(--sk-attention-soft)] px-4 py-1.5 text-xs text-warning">
      <Icon name="cloud-off" :size="14" />
      {{ provider?.error.value || "Can't connect to the live report. Showing the last saved version, read-only, while reconnecting." }}
    </div>
    <div v-else-if="engagement.status === 'delivered' && delivered" class="flex shrink-0 items-center gap-2 border-b border-line bg-accent-soft px-4 py-1.5 text-xs text-accent">
      <Icon name="badge-check" :size="14" />
      <span>Version {{ delivered.versionLabel || delivered.number }} was delivered {{ formatDate(delivered.createdAt, { day: "numeric", month: "short" }) }}. Changes you make now are included the next time you deliver.</span>
    </div>
    <div v-else-if="!canWrite" class="flex shrink-0 items-center gap-2 border-b border-line bg-sunken px-4 py-1.5 text-xs text-muted">
      <Icon name="lock" :size="13" /> Read-only. Only the engagement's testers can edit the report.
    </div>

    <div class="flex min-h-0 flex-1">
      <!-- Outline -->
      <div v-if="outlineOpen" v-show="!focusMode" class="hidden shrink-0 border-r border-line bg-panel lg:block" :style="{ width: `${layout.outlineWidth}px` }">
        <ReportOutline
          :sections="outlineSections"
          :active="inView ?? sections[0]?.id ?? null"
          :numbered="numbered"
          :can-write="canWrite"
          :findings="outlineFindings"
          :findings-at="findingsAt"
          :engagement-id="id"
          :words="words"
          :pages="pages"
          @jump="jump"
          @todo="jumpToTodo"
          @reorder="reorder"
          @add="addSection"
          @rename="renameFromOutline"
          @remove="askRemove"
        />
      </div>

      <!-- The sections -->
      <div ref="canvas" class="sk-canvas sk-scroll relative min-w-0 flex-1 overflow-y-auto" @scroll.passive="onScroll" @click="onCanvasClick">
        <div class="mx-auto max-w-[900px] px-3 pb-[30vh] pt-6 sm:px-6 sm:pt-6">
          <div v-if="!ready" class="flex flex-col gap-5" aria-busy="true">
            <div v-for="n in 3" :key="n" class="sk-page-skel mx-auto w-full">
              <div class="h-7 w-1/2 rounded bg-hover" />
              <div v-for="m in 4" :key="m" class="mt-4 h-3.5 rounded bg-hover" :style="{ width: `${92 - (m % 3) * 14}%` }" />
            </div>
          </div>
          <ClientOnly v-else>
            <EmptyState v-if="!sections.length" icon="file-text" title="The report has no sections" :description="canWrite ? 'Add the first section: an executive summary, the scope, the findings.' : undefined" />
            <div v-if="!sections.length && canWrite" class="mt-2 flex justify-center">
              <Button size="sm" icon="plus" @click="addSection(null)">Add section</Button>
            </div>
            <ReportSection
              v-for="(s, i) in sections.slice(0, opened)"
              :key="s.id"
              :ref="(el) => (sectionRefs[s.id] = el as unknown as { focusTitle: () => void; focusText: () => void } | null)"
              :section="s"
              :index="i"
              :numbered="numbered"
              :ydoc="ydoc"
              :awareness="ydoc ? (provider?.awareness ?? null) : null"
              :user="me"
              :editable="editable"
              :can-write="canWrite && !liveFailed"
              :lang="language"
              :active="activeId === s.id"
              :open-threads="threadsBySection[s.id] ?? 0"
              @ready="onEditorReady(s.id, $event)"
              @update="onSectionUpdate(s.id, $event)"
              @focus="activeId = s.id"
              @rename="renameSection(s.id, $event)"
              @role="setRole(s.id, $event)"
              @add="addSection(s.id)"
              @remove="askRemove(s.id)"
              @comments="showPanel('comments')"
              @changes="showChanges(s.id)"
              @read="markRead(s.id)"
            />
          </ClientOnly>
        </div>
      </div>

      <!-- Live page preview, and the divider that says how much of the room it gets -->
      <div v-if="previewOpen" v-show="!focusMode" class="@container/pages hidden shrink-0 lg:flex" :style="{ width: previewCss }">
        <PaneDivider v-model="previewWidth" label="Resize page preview" v-bind="previewLimits" :room="columns.room" :controls="previewId" @reset="layout.previewShare = null" />
        <div class="flex min-w-0 flex-1 flex-col">
          <section v-if="aboveThePages && activeEditor" class="sk-scroll max-h-1/2 shrink-0 overflow-y-auto border-b border-line bg-panel" aria-label="Block">
            <ReportBlock :editor="activeEditor" :node="inspecting!" :section="titleOf(activeId)" :field-defs="data!.fields" :source="source" :busy="inserting" @refresh="source && (picker = source)" />
          </section>
          <section :id="previewId" ref="previewHost" class="sk-preview sk-scroll min-h-0 flex-1 overflow-y-auto" aria-label="Page preview">
            <div class="sticky top-0 z-10 flex h-12 items-center gap-2 border-b border-line bg-panel/95 pl-4 pr-1.5 text-xs font-semibold text-muted backdrop-blur">
              <span>Page preview</span>
              <span v-if="pages" class="font-medium tabular-nums @max-[22rem]/pages:hidden">{{ plural(pages, "page") }}</span>
              <Tooltip v-if="engagement.keeps" :content="`${engagement.keeps.name} is at version ${engagement.keeps.newest}. This report stays on version ${engagement.keeps.version} until somebody changes it in the engagement's settings.`">
                <NuxtLink :to="`/engagements/${engagement.id}/settings#theme`" class="inline-flex min-w-0 items-center gap-1 font-medium text-ink-2 hover:text-ink hover:underline @max-[26rem]/pages:hidden"><Icon name="lock" :size="12" />Theme version {{ engagement.keeps.version }}</NuxtLink>
              </Tooltip>
              <Tooltip :content="layout.drafts ? 'Includes findings still in QA. They aren\'t in the delivered report.' : 'Only findings that passed QA, as in the delivered report.'">
                <button
                  type="button"
                  class="ml-auto inline-flex h-6 shrink-0 items-center gap-1 whitespace-nowrap rounded-full border px-2 text-2xs font-medium"
                  :class="layout.drafts ? 'border-[color-mix(in_oklab,var(--sk-attention)_45%,transparent)] bg-[var(--sk-attention-soft)] text-warning' : 'border-line text-muted hover:text-ink'"
                  :aria-pressed="layout.drafts"
                  @click="layout.drafts = !layout.drafts"
                >
                  <Icon :name="layout.drafts ? 'file-clock' : 'file-check-2'" :size="12" />
                  {{ layout.drafts ? "With QA drafts" : "As delivered" }}
                </button>
              </Tooltip>
              <Tooltip content="Hide page preview" shortcut="Mod+Alt+P">
                <button ref="hideButton" type="button" class="sk-icon-button" aria-label="Hide page preview" @click="pressPreview"><Icon name="x" :size="16" /></button>
              </Tooltip>
            </div>
            <!-- A picture of the pages: the same text is in the editor, so assistive tech skips it. -->
            <div class="sk-preview-pages pt-4" :style="{ '--sk-preview-scale': previewScale }" aria-hidden="true" inert>
              <ClientOnly>
                <PagedDocument :doc="composed" :ctx="previewCtx" :debounce="500" live @shown="nearPictures.onPages" @paginated="pages = $event.pages.length" />
              </ClientOnly>
            </div>
          </section>
        </div>
      </div>
      <button
        v-else-if="wide && columns.strip"
        v-show="!focusMode"
        ref="showButton"
        type="button"
        class="hidden shrink-0 items-center gap-2 border-l border-line bg-panel px-4 text-xs font-semibold text-muted [writing-mode:vertical-rl] hover:bg-hover hover:text-ink lg:flex"
        :style="{ width: `${PAGES_STRIP}px` }"
        @click="pressPreview"
      >
        <Icon name="book-open" :size="16" />Show page preview
      </button>

      <!-- Right panel -->
      <aside v-if="panelOpen" v-show="!focusMode" aria-label="Report panel" class="hidden shrink-0 flex-col border-l border-line bg-panel lg:flex" :style="{ width: `${layout.panelWidth}px` }">
        <div class="flex shrink-0 items-center border-b border-line">
          <Tabs class="min-w-0 flex-1" :model-value="layout.panel ?? 'comments'" :tabs="tabs" aria-label="Report panel" list-class="border-0" @update:model-value="layout.panel = $event as PanelTab" />
          <button type="button" aria-label="Close report panel" class="sk-icon-button mr-1" @click="layout.panel = null"><Icon name="x" :size="16" /></button>
        </div>
        <div class="sk-scroll min-h-0 flex-1 overflow-y-auto">
          <template v-if="layout.panel === 'inspect'">
            <ReportBlock v-if="inspecting && activeEditor" :editor="activeEditor" :node="inspecting" :section="titleOf(activeId)" :field-defs="data!.fields" :source="source" :busy="inserting" @refresh="source && (picker = source)" />
            <EmptyState v-else compact icon="component" title="Nothing selected" description="Select a component or an image in a section to change its settings. Type {{ in the text to insert a component." />
          </template>
          <ReportComments
            v-else-if="layout.panel === 'comments'"
            :threads="threads"
            :failed="threadsState === 'failed'"
            :again="loadThreads"
            :sections="sections"
            :active="activeThread"
            :can-comment="canComment"
            :draft="commentDraft ? { quote: commentDraft.quote, section: titleOf(commentDraft.section) } : null"
            :orphaned="orphaned"
            :me-id="user?.id ?? null"
            @select="selectThread"
            @submit-draft="submitDraft"
            @cancel-draft="cancelDraft"
            @reply="reply"
            @resolve="resolveThread"
            @remove="removeThread"
            @remove-comment="removeComment"
          />
          <ReportVersions
            v-else-if="layout.panel === 'versions'"
            :engagement-id="id"
            :busy="fileBusy"
            :reload-key="versionsKey"
            :can-deliver="canDeliver"
            :password="engagement.pdf.protected"
            :can-share="engagement.access.canShare"
            :unseen="engagement.findings.unseen"
            @share="sharing = $event"
            @download="(f, n) => download(f, { version: n })"
            @view="(n) => openPrint({ version: n })"
            @deliver="deliverOpen = true"
          />
          <ReportAi
            v-else-if="layout.panel === 'assistant'"
            :editor="activeEditor"
            :section-title="activeId ? titleOf(activeId) : null"
            :sections="sectionInputs"
            :editors="editors"
            :engagement-id="id"
            :language="language"
            :blocked-reason="aiBlocked"
            :sends-context="!!aiStatus?.sendsContext"
            :notice="aiStatus?.notice ?? ''"
            :focus-key="aiFocus"
          />
        </div>
      </aside>
    </div>

    <!-- Small screens -->
    <Sheet v-model:open="mobileOutline" side="left" title="Outline">
      <ReportOutline
        :sections="outlineSections"
        :active="inView"
        :numbered="numbered"
        :can-write="canWrite"
        :findings="outlineFindings"
        :findings-at="findingsAt"
        :engagement-id="id"
        :words="words"
        :pages="pages"
        @jump="jump"
        @todo="jumpToTodo"
        @reorder="reorder"
        @add="addSection"
        @rename="renameFromOutline"
        @remove="askRemove"
      />
    </Sheet>
    <Sheet v-model:open="mobilePanel" side="bottom" label="Report panel">
      <div class="flex items-center border-b border-line">
        <Tabs class="min-w-0 flex-1" :model-value="layout.panel ?? 'comments'" :tabs="tabs.filter((t) => t.value !== 'inspect')" aria-label="Report panel" list-class="border-0" @update:model-value="layout.panel = $event as PanelTab" />
        <button type="button" aria-label="Close report panel" class="sk-icon-button mr-2" @click="mobilePanel = false"><Icon name="x" :size="16" /></button>
      </div>
      <ReportVersions v-if="layout.panel === 'versions'" :engagement-id="id" :busy="fileBusy" :reload-key="versionsKey" :can-deliver="canDeliver" :password="engagement.pdf.protected" :can-share="engagement.access.canShare" :unseen="engagement.findings.unseen" @share="sharing = $event" @download="(f, n) => download(f, { version: n })" @view="(n) => openPrint({ version: n })" @deliver="deliverOpen = true" />
      <ReportAi
        v-else-if="layout.panel === 'assistant'"
        :editor="activeEditor"
        :section-title="activeId ? titleOf(activeId) : null"
        :sections="sectionInputs"
        :editors="editors"
        :engagement-id="id"
        :language="language"
        :blocked-reason="aiBlocked"
        :sends-context="!!aiStatus?.sendsContext"
        :notice="aiStatus?.notice ?? ''"
        :focus-key="aiFocus"
      />
      <ReportComments
        v-else
        :threads="threads"
        :failed="threadsState === 'failed'"
        :again="loadThreads"
        :sections="sections"
        :active="activeThread"
        :can-comment="canComment"
        :draft="commentDraft ? { quote: commentDraft.quote, section: titleOf(commentDraft.section) } : null"
        :orphaned="orphaned"
        :me-id="user?.id ?? null"
        @select="selectThread"
        @submit-draft="submitDraft"
        @cancel-draft="cancelDraft"
        @reply="reply"
        @resolve="resolveThread"
        @remove="removeThread"
        @remove-comment="removeComment"
      />
    </Sheet>

    <ReportDeliverDialog v-if="canDeliver" v-model:open="deliverOpen" :engagement="engagement" @delivered="onDelivered" @todo="jumpToTodo" @changes="readBeforeDelivery" @section="jump" />
    <LazyReportSectionVersions v-if="compared" v-model:open="changesOpen" :section="compared" :can-write="canWrite" @restored="refresh()" @read="markRead(compared.id)" />
    <LazyReportLetterDialog v-if="canSendLetter" v-model:open="letterOpen" :engagement-id="id" :busy="fileBusy === 'letter'" :password="engagement.pdf.protected" @download="(format, letter) => download(format, { letter })" />

    <LazyReportLinkDialog v-if="engagement.access.canShare" v-model:version="sharing" :engagement="engagement" />

    <Dialog v-model:open="choosing" :title="picker?.provider.label || ''" size="xl" :description="$t('plugins.documents.choose')">
      <div v-if="preview" class="space-y-3 p-4">
        <img :src="preview.url" :alt="preview.title" class="max-h-[50vh] w-full object-contain" />
        <Button variant="primary" :loading="inserting" @click="snapshot">{{ picker?.document ? $t('plugins.documents.refresh') : picker?.provider.label }}</Button>
      </div>
      <div v-else-if="picker" class="h-[60vh]"><PluginView :plugin="picker.provider.plugin" :view="picker.provider.view" :place="{ engagementId: id }" :snapshot="{ collection: picker.provider.collection, document: picker.document }" :on-snapshot="propose" /></div>
    </Dialog>
    <Dialog :open="!!removing" title="Delete this section?" size="sm" @update:open="(o) => !o && (removing = null)">
      <p class="text-sm text-ink-2">
        “{{ removing?.title }}” and its text are removed from the report for everyone<template v-if="removeThreads">, with {{ plural(removeThreads, "open comment") }}</template>. Delivered versions keep it. This can't be undone.
      </p>
      <template #footer>
        <Button variant="ghost" @click="removing = null">Cancel</Button>
        <Button variant="danger" icon="trash-2" @click="removeSection">Delete section</Button>
      </template>
    </Dialog>
  </div>
</template>
