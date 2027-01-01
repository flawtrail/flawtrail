<script setup lang="ts">
import { useEventListener } from "@vueuse/core";
import { VIEW_COLORS } from "@flawtrail/plugin-kit/view/document";
import type { ViewContext } from "@flawtrail/plugin-kit/view";
import { Button, Dialog, toast } from "@flawtrail/ui";
import type { InboxDetail } from "~/components/inbox/InboxPreview.vue";

// A plugin's own screen, in a frame with an origin of its own: no cookies,
// nothing loaded or fetched, no way into this page. It asks for things over a message channel,
// and this decides (the frame's side is packages/plugin-kit/src/view/runtime.ts).
const props = defineProps<{
  plugin: { id: string; name: string; repository: string };
  view: { id: string; title: string };
  place?: PluginPlace;
  snapshot?: ViewContext["snapshot"];
  onSnapshot?: (document: string, png: Blob) => Promise<void>;
  /** As tall as its content, for a spot between other things. Otherwise it fills the space it is in, and scrolls. */
  fit?: boolean;
  /** The column its content is in, when it is a page. */
  page?: PluginFrame;
}>();

const { me, user } = useMe();
const route = useRoute();
/** Where in a screen that is a page somebody is. The rest of the address belongs to Flawtrail. */
const at = computed(() => (props.page && typeof route.query.at === "string" ? route.query.at.slice(0, 200) : ""));
const { offered: offersAway, show: showAway } = useTimeAway();
const colorMode = useColorMode();
const { look } = useBrand();
const { load: loadCounts } = usePluginCounts();
const { load: loadPlugins } = usePlugins();
const { load: loadWaiting } = useWaiting();
const frame = ref<HTMLIFrameElement | null>(null);
const height = ref(80);
const focused = ref(false);
function exitFocus() {
  if (!focused.value) return;
  focused.value = false;
  port?.postMessage({ type: "exitFocus" });
  frame.value?.focus();
}
useEventListener(import.meta.client ? window : null, "keydown", (e: KeyboardEvent) => {
  if (e.key === "Escape") exitFocus();
});
// The frame loads after this page listens, so its first message isn't missed.
const src = ref<string>();
let port: MessagePort | null = null;

/** The typeface the organisation chose, which the frame can't fetch. The browser has it already. */
async function sendTypeface() {
  const [file] = fontPreloads(look.value.typeface);
  const data = file && (await fetch(file.href).then((r) => (r.ok ? r.arrayBuffer() : null)).catch(() => null));
  if (data) port?.postMessage({ type: "typeface", data });
}
function theme() {
  const style = getComputedStyle(document.documentElement);
  return { dark: colorMode.value === "dark", colors: Object.fromEntries(VIEW_COLORS.map((c) => [c, style.getPropertyValue(c).trim()])) };
}

function connect(e: MessageEvent) {
  if (!frame.value?.contentWindow || e.source !== frame.value.contentWindow || e.data?.flawtrail !== 1 || e.data.type !== "hello") return;
  port?.close();
  focused.value = false;
  dirty = false;
  const channel = new MessageChannel();
  port = channel.port1;
  port.onmessage = ({ data }) => void receive(channel.port1, data);
  const context: ViewContext = { view: props.view.id, snapshot: props.snapshot && { ...props.snapshot }, customerId: props.place?.customerId ?? null, engagementId: props.place?.engagementId ?? null, findingId: props.place?.findingId ?? null, person: { name: user.value?.name ?? "", timeAway: offersAway.value }, language: navigator.language, at: at.value };
  // "*": the frame has no origin to name. The check above made sure it is ours.
  frame.value.contentWindow.postMessage({ flawtrail: 1, theme: theme(), page: props.page, context }, "*", [channel.port2]);
  void sendTypeface();
}

const text = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");
/** Clicking in the frame counts as a click here too, for a few seconds. */
function needsClick() {
  if (navigator.userActivation && !navigator.userActivation.isActive) throw new Error("This only works directly after a click.");
}

async function receive(from: MessagePort, m: Record<string, unknown>) {
  if (from !== port || !m || typeof m !== "object") return;
  if (m.type === "dirty") {
    dirty = m.value === true;
    return;
  }
  if (m.type === "height") {
    if (props.fit) height.value = Math.min(2000, Math.max(40, Number(m.height) || 0));
    return;
  }
  try {
    from.postMessage({ id: m.id, value: await answer(m) });
  } catch (e) {
    from.postMessage({ id: m.id, status: (e as { status?: number })?.status, error: (e as { data?: unknown }).data ? errorMessage(e) : (e as Error).message || "Something went wrong." });
  }
}

const validId = (v: unknown): v is string => typeof v === "string" && /^[a-zA-Z0-9_-]{1,64}$/.test(v);
// Never forward an arbitrary URL, HTTP verb, headers or fetch options supplied by a frame.
async function documents(m: Record<string, unknown>) {
  if (!validId(m.collection)) throw new Error("Invalid collection.");
  const base = "/api/plugins/" + props.plugin.id + "/documents/" + m.collection;
  const o = (m.options ?? {}) as { document?: unknown; version?: unknown; query?: Record<string, unknown>; body?: unknown };
  const query: Record<string, string | number> = {};
  for (const key of ["engagement", "customer", "finding", "revision", "since"]) {
    const value = o.query?.[key];
    if (validId(value) || typeof value === "number") query[key] = value;
  }
  const body = o.body as Record<string, unknown>;
  if (m.operation === "list") return $fetch<unknown>(base, { query });
  if (m.operation === "create" && !props.snapshot) return $fetch<unknown>(base, { method: "POST", body });
  if (!validId(o.document)) throw new Error("Invalid document.");
  const path = base + "/" + o.document;
  if (m.operation === "get") return $fetch<unknown>(path, { query });
  if (m.operation === "update" && !props.snapshot) return $fetch<unknown>(path, { method: "PUT", body, retry: 0 });
  if (m.operation === "delete" && !props.snapshot) return $fetch<unknown>(path, { method: "DELETE", query, retry: 0 });
  if (m.operation === "links" || m.operation === "thumbnail" || m.operation === "history") return $fetch<unknown>(path + "/" + m.operation);
  if (m.operation === "revision" && validId(o.version)) return $fetch<unknown>(path + "/history/" + o.version);
  throw new Error("Unsupported document operation.");
}

async function answer(m: Record<string, unknown>): Promise<unknown> {
  switch (m.type) {
    case "focusMode":
      if (m.active === true) {
        needsClick();
        if (!props.page || props.fit || props.snapshot) throw new Error("Focus mode is only available on a plugin page.");
      }
      focused.value = m.active === true;
      return null;
    case "documents": return documents(m);
    case "snapshot": {
      if (!props.snapshot || !props.onSnapshot || !validId(m.document) || !(m.png instanceof Blob) || m.png.type !== "image/png" || m.png.size > 12 * 1024 * 1024) throw new Error("Invalid snapshot.");
      return props.onSnapshot(m.document, m.png);
    }
    case "exportFile": {
      needsClick();
      const name = text(m.name, 150).replace(/[^a-zA-Z0-9 ._-]/g, "_");
      const file = m.data;
      if (!(file instanceof Blob) || file.size > 24 * 1024 * 1024 || download.value) throw new Error("Invalid file.");
      const allowed = (file.type === "image/png" && name.endsWith(".png")) || (file.type === "application/json" && name.endsWith(".json")) || (file.type === "image/svg+xml" && name.endsWith(".svg"));
      if (!allowed) throw new Error("Unsupported file format.");
      download.value = { name, file };
      return null;
    }
    case "call":
      return (await runPlugin<{ value: unknown }>(props.plugin.id, "call", text(m.name, 40), props.place ?? {}, m.input ?? null)).value;
    case "toast":
      toast[m.tone === "error" ? "error" : "success"](text(m.message, 300), { description: props.plugin.name });
      return null;
    case "open":
      return open(text(m.href, 2000));
    case "go":
      return go(text(m.at, 200), m.replace === true);
    case "assign":
      needsClick();
      return assign(text(m.engagement, 64), text(m.person, 64));
    case "timeAway":
      needsClick();
      if (!offersAway.value) throw new Error("You can't add time away here.");
      return showAway();
    case "review":
      needsClick();
      return readFirst(m.request ? { request: text(m.request, 64) } : { plugin: props.plugin.id, tool: text(m.tool, 40), input: (m.input ?? {}) as Record<string, unknown> });
    case "accept":
      needsClick();
      return accept(text(m.report, 64));
    case "changed":
      void loadCounts();
      // The formats that people make are in the import window.
      if (props.place?.settings) void loadPlugins(true);
      return null;
    case "copy":
      needsClick();
      await navigator.clipboard.writeText(String(m.text));
      return null;
    case "download":
      needsClick();
      saveFile(new Blob([String(m.text)], { type: "text/plain" }), text(m.fileName, 120) || "download.txt");
      return null;
    default:
      throw new Error("Flawtrail doesn't know this request.");
  }
}

// A step in the address for each place in the screen, so Back works there too.
function go(to: string, replace: boolean) {
  if (!props.page) port?.postMessage({ type: "at", at: to });
  else void navigateTo({ query: { ...route.query, at: to || undefined }, hash: route.hash }, { replace });
}
watch(at, (at) => port?.postMessage({ type: "at", at }));

// A sandboxed screen cannot start a download. The host names the source and asks first.
const download = shallowRef<{ name: string; file: Blob }>();
const confirmingDownload = computed({ get: () => !!download.value, set: open => { if (!open) download.value = undefined; } });
function approveDownload() {
  if (!download.value) return;
  const { name, file } = download.value;
  saveFile(new Blob([file], { type: "application/octet-stream" }), name);
  download.value = undefined;
}

// Another site only opens when the person sees where it goes and agrees.
const leaving = ref("");
const leavingOpen = computed({ get: () => !!leaving.value, set: (v) => !v && (leaving.value = "") });
function open(href: string) {
  if (isInternal(href)) return void navigateTo(href);
  if (URL.parse(href)?.protocol !== "https:") throw new Error("Only pages in Flawtrail and https addresses can be opened.");
  leaving.value = new URL(href).href;
}
function leave() {
  openPluginLink(leaving.value);
  leaving.value = "";
}

// Who is on a team decides who can open an engagement, so that is chosen in a
// window of Flawtrail's own. The plugin only hears whether something was saved.
const assigning = ref<{ engagement: string; person: string; saved: boolean; done: (saved: boolean) => void } | null>(null);
const assignOpen = ref(false);
function assign(engagement: string, person: string) {
  if (assigning.value) throw new Error("That window is already open.");
  return new Promise<boolean>((done) => {
    assigning.value = { engagement, person, saved: false, done };
    assignOpen.value = true;
  });
}
watch(assignOpen, (open) => {
  if (open) return;
  assigning.value?.done(assigning.value.saved);
  assigning.value = null;
});

// The same goes for a report that becomes a finding: that happens in the window
// of the inbox, with the rights of whoever looks.
const accepting = ref<{ item: InboxDetail; accepted: boolean; done: (accepted: boolean) => void } | null>(null);
const acceptOpen = ref(false);
async function accept(report: string) {
  if (accepting.value) throw new Error("That window is already open.");
  const item = await api<InboxDetail>(`/api/inbox/${encodeURIComponent(report)}`, { quiet: true });
  if (item.plugin !== props.plugin.id || !item.access.canSort) throw new Error("Only people who triage the inbox can accept this report.");
  if (item.state !== "waiting") throw new Error("Somebody else just triaged this report.");
  if (accepting.value) throw new Error("That window is already open.");
  return new Promise<boolean>((done) => {
    accepting.value = { item, accepted: false, done };
    acceptOpen.value = true;
  });
}
const accepted = () => accepting.value && (accepting.value.accepted = true);
const readAgain = () => toast.warning($t("findings.changes.unread"), { description: $t("findings.changes.readFirst") });
watch(acceptOpen, async (o) => {
  if (o) return;
  // The window closes a moment before it says how it went.
  await nextTick();
  const a = accepting.value;
  accepting.value = null;
  a?.done(a.accepted);
  if (a?.accepted) void loadWaiting();
});

// Flush a pending edit before the router removes the frame. A broken add-on
// cannot hold navigation indefinitely or decide whether the user may leave.
let dirty = false;
async function flushEdits() {
  if (!dirty || !port) return true;
  const { port1, port2 } = new MessageChannel();
  const finished = new Promise<boolean>((resolve) => {
    const timeout = setTimeout(() => resolve(false), 5000);
    port1.onmessage = ({ data }) => {
      clearTimeout(timeout);
      resolve(data === true);
    };
  });
  port.postMessage({ type: "save", reply: port2 }, [port2]);
  const saved = await finished;
  port1.close();
  return saved || window.confirm($t("plugins.documents.leave", { name: props.plugin.name }));
}
onBeforeRouteLeave(flushEdits);
onBeforeRouteUpdate(flushEdits);
useEventListener(import.meta.client ? window : null, "beforeunload", (event: BeforeUnloadEvent) => {
  if (dirty) event.preventDefault();
});

onMounted(() => {
  window.addEventListener("message", connect);
  src.value = `/api/plugins/${props.plugin.id}/views/${props.view.id}`;
});
onBeforeUnmount(() => {
  window.removeEventListener("message", connect);
  port?.close();
});
watch(() => [colorMode.value, look.value, me.value?.display?.contrast], async () => {
  await nextTick();
  port?.postMessage({ type: "theme", theme: theme() });
});
watch(() => look.value.typeface, sendTypeface);
watch(() => props.page, (page) => port?.postMessage({ type: "page", page }));
</script>

<template>
  <div :class="focused ? 'fixed inset-0 z-50 flex flex-col bg-panel' : 'contents'">
    <div v-if="focused" class="flex shrink-0 items-center justify-between gap-4 border-b border-line px-4 py-1 text-xs text-muted">
      <span class="truncate">From {{ pluginOrigin(plugin) }}</span>
      <Button icon="minimize-2" size="sm" variant="ghost" @click="exitFocus">{{ $t("ui.close") }}</Button>
    </div>
    <iframe
      ref="frame"
      :key="`${plugin.id}/${view.id}/${place?.engagementId}/${place?.findingId}`"
      :src="src"
      :title="`${view.title}, from ${pluginOrigin(plugin)}`"
      sandbox="allow-scripts"
      referrerpolicy="no-referrer"
      :class="['block w-full border-0', !fit && 'h-full min-h-0 flex-1']"
      :style="fit ? { height: `${height}px` } : undefined"
    />
  </div>
  <EngAssignDialog v-model:open="assignOpen" :engagement="assigning?.engagement" :person="assigning?.person" @saved="assigning && (assigning.saved = true)" />
  <InboxAcceptDialog v-model:open="acceptOpen" :items="accepting ? [accepting.item] : []" :guess="accepting?.item ?? null" @accepted="accepted" @changed="readAgain" />
  <Dialog v-model:open="confirmingDownload" size="sm" title="Download file?">
    <p class="text-sm text-ink-2">{{ pluginOrigin(plugin) }} wants to save a file. Only open files from publishers you trust.</p>
    <p class="mt-2 rounded-md bg-sunken p-3 font-mono text-xs [overflow-wrap:anywhere]">{{ download?.name }}</p>
    <template #footer>
      <Button variant="ghost" @click="download = undefined">Cancel</Button>
      <Button variant="primary" icon="download" @click="approveDownload">Download</Button>
    </template>
  </Dialog>
  <Dialog v-model:open="leavingOpen" size="sm" title="Open external site?">
    <p class="text-sm text-ink-2">This link from {{ pluginOrigin(plugin) }} opens in a new tab:</p>
    <p class="mt-2 rounded-md bg-sunken px-3 py-2 font-mono text-xs text-ink [overflow-wrap:anywhere]">{{ leaving }}</p>
    <template #footer>
      <Button variant="ghost" @click="leaving = ''">Cancel</Button>
      <Button variant="primary" icon="external-link" @click="leave">Open</Button>
    </template>
  </Dialog>
</template>
