<script setup lang="ts">
import { VIEW_COLORS } from "@flawtrail/plugin-kit/view/document";
import type { ViewContext } from "@flawtrail/plugin-kit/view";
import { Button, Dialog, toast } from "@flawtrail/ui";

// A plugin's own screen, in a frame with an origin of its own: no cookies,
// nothing loaded or fetched, no way into this page. It asks for things over a message channel,
// and this decides (the frame's side is packages/plugin-kit/src/view/runtime.ts).
const props = defineProps<{
  plugin: { id: string; name: string; repository: string };
  view: { id: string; title: string };
  place?: PluginPlace;
  /** As tall as its content, for a spot between other things. Otherwise it fills the space it is in, and scrolls. */
  fit?: boolean;
  /** The column its content is in, when it is a page. */
  page?: PluginFrame;
}>();

const { me, user } = useMe();
const { offered: offersAway, show: showAway } = useTimeAway();
const colorMode = useColorMode();
const { look } = useBrand();
const { load: loadCounts } = usePluginCounts();
const { load: loadPlugins } = usePlugins();
const frame = ref<HTMLIFrameElement | null>(null);
const height = ref(80);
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
  const channel = new MessageChannel();
  port = channel.port1;
  port.onmessage = ({ data }) => void receive(channel.port1, data);
  const context: ViewContext = { engagementId: props.place?.engagementId ?? null, findingId: props.place?.findingId ?? null, person: { name: user.value?.name ?? "", timeAway: offersAway.value }, language: navigator.language };
  // "*": the frame has no origin to name. The check above made sure it is ours.
  frame.value.contentWindow.postMessage({ flawtrail: 1, theme: theme(), page: props.page, context }, "*", [channel.port2]);
  void sendTypeface();
}

const text = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");
/** Clicking in the frame counts as a click here too, for a few seconds. */
function needsClick() {
  if (navigator.userActivation && !navigator.userActivation.isActive) throw new Error("This only works right after a click.");
}

async function receive(from: MessagePort, m: Record<string, unknown>) {
  if (m?.type === "height") {
    if (props.fit) height.value = Math.min(2000, Math.max(40, Number(m.height) || 0));
    return;
  }
  try {
    from.postMessage({ id: m.id, value: await answer(m) });
  } catch (e) {
    from.postMessage({ id: m.id, error: (e as { data?: unknown }).data ? errorMessage(e) : (e as Error).message || "Something went wrong." });
  }
}

async function answer(m: Record<string, unknown>): Promise<unknown> {
  switch (m.type) {
    case "call":
      return (await runPlugin<{ value: unknown }>(props.plugin.id, "call", text(m.name, 40), props.place ?? {}, m.input ?? null)).value;
    case "toast":
      toast[m.tone === "error" ? "error" : "success"](text(m.message, 300), { description: props.plugin.name });
      return null;
    case "open":
      return open(text(m.href, 2000));
    case "assign":
      needsClick();
      return assign(text(m.engagement, 64), text(m.person, 64));
    case "timeAway":
      needsClick();
      if (!offersAway.value) throw new Error("You can't add when you are away here.");
      return showAway();
    case "review":
      needsClick();
      return readFirst(m.request ? { request: text(m.request, 64) } : { plugin: props.plugin.id, tool: text(m.tool, 40), input: (m.input ?? {}) as Record<string, unknown> });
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
  if (assigning.value) throw new Error("That window is open already.");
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
  <EngAssignDialog v-model:open="assignOpen" :engagement="assigning?.engagement" :person="assigning?.person" @saved="assigning && (assigning.saved = true)" />
  <Dialog v-model:open="leavingOpen" size="sm" title="Open another site?">
    <p class="text-sm text-ink-2">This address, from {{ pluginOrigin(plugin) }}, will open in a new tab:</p>
    <p class="mt-2 rounded-md bg-sunken px-3 py-2 font-mono text-xs text-ink [overflow-wrap:anywhere]">{{ leaving }}</p>
    <template #footer>
      <Button variant="ghost" @click="leaving = ''">Stay here</Button>
      <Button variant="primary" icon="external-link" @click="leave">Open it</Button>
    </template>
  </Dialog>
</template>
