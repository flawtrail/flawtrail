<script setup lang="ts">
import { EVIDENCE_META, type EvidenceKind } from "@flawtrail/core";
import { Button, Dialog, Icon, Menu, Spinner, Tooltip, toast, type MenuEntry } from "@flawtrail/ui";
import type { FindingEvidence } from "~/utils/finding-types";

// One piece of evidence. HTTP and tool output read as code, plain text as text
// (collapsed when long, with a copy button); screenshots open full size. The caption and the
// texts are changed where they stand, and saved when the focus leaves them.

const props = defineProps<{ item: FindingEvidence; canEdit: boolean; first?: boolean; last?: boolean }>();
const emit = defineEmits<{ changed: []; move: [dir: -1 | 1] }>();

const meta = computed(() => EVIDENCE_META[props.item.kind as EvidenceKind] ?? EVIDENCE_META.text);
const zoom = ref(false);

const TEXTS = ["caption", "request", "response", "body"] as const;
type Text = (typeof TEXTS)[number];
const texts = () => Object.fromEntries(TEXTS.map((t) => [t, props.item[t]])) as Record<Text, string>;
const text = reactive(texts());
/** What the server has, as far as we know. */
const stored = texts();
const saving = ref<Text | null>(null);
/** Changed again while it was being saved. */
const again = new Set<Text>();
const saved = ref<Text | null>(null);
watch(
  () => props.item,
  // A colleague's change comes in, but not over something that isn't saved yet.
  (now) => {
    for (const t of TEXTS) {
      if (text[t] === stored[t]) text[t] = now[t];
      stored[t] = now[t];
    }
  },
);

async function patch(change: Partial<FindingEvidence>) {
  await api(`/api/evidence/${props.item.id}`, { method: "PATCH", body: change });
  emit("changed");
}
async function save(t: Text) {
  text[t] = t === "caption" ? text.caption.replace(/\s*\n\s*/g, " ").trim() : text[t].trimEnd();
  if (!props.canEdit) return;
  if (saving.value === t) return void again.add(t);
  if (text[t] === stored[t]) return;
  saving.value = t;
  const sent = text[t];
  try {
    await patch({ [t]: sent });
    stored[t] = sent;
    saved.value = t;
    setTimeout(() => saved.value === t && (saved.value = null), 2500);
  } catch {
    // Said already. What they wrote stays there, to try again.
  } finally {
    saving.value = null;
    if (again.delete(t)) void save(t);
  }
}
function undo(t: Text) {
  text[t] = stored[t];
  (document.activeElement as HTMLElement | null)?.blur();
}
// They went to another page with the caret still in it.
onBeforeUnmount(() => TEXTS.forEach((t) => void save(t)));

async function setInternal(internal: boolean) {
  await patch({ internal });
  toast.success(internal ? "Now internal: kept out of the report." : "Now part of the report.");
}
async function remove() {
  await api(`/api/evidence/${props.item.id}`, { method: "DELETE" });
  toast.success("Evidence removed.");
  emit("changed");
}

const picture = computed(() => props.item.kind === "image" && !!props.item.assetId);
// Until it is there, the picture has the room it is going to take. Without it the page grows while
// somebody reads, and forty pictures without a height all look near enough to fetch.
const shown = useTemplateRef<HTMLImageElement>("shown");
const there = ref(false);
onMounted(() => (there.value = !!shown.value?.complete));
const room = computed(() => {
  const { width, height } = props.item;
  return !there.value && width && height ? { width: `min(${width}px, ${((20 * width) / height).toFixed(3)}rem)`, aspectRatio: `auto ${width} / ${height}` } : undefined;
});
function markUp() {
  zoom.value = false;
  markUpEvidence(props.item, () => emit("changed"));
}

const menu = computed<MenuEntry[]>(() => [
  ...(picture.value ? [{ label: "Black out or mark up…", icon: "eye-off", onSelect: markUp }] : []),
  props.item.internal
    ? { label: "Include in the report", icon: "eye", description: "System owners will see it too", onSelect: () => setInternal(false) }
    : { label: "Make internal", icon: "lock", description: "Team only, never in the report", onSelect: () => setInternal(true) },
  { separator: true },
  { label: "Move up", icon: "arrow-up", disabled: props.first, onSelect: () => emit("move", -1) },
  { label: "Move down", icon: "arrow-down", disabled: props.last, onSelect: () => emit("move", 1) },
  { separator: true },
  { label: "Remove evidence", icon: "trash-2", danger: true, onSelect: remove },
]);

const blocks = computed<{ key: Text; label: string; placeholder: string }[]>(() => {
  if (props.item.kind === "text") return [{ key: "body", label: "Output", placeholder: "Paste the relevant part of the tool output." }];
  if (props.item.kind === "note") return [{ key: "body", label: "Text", placeholder: "Write what it shows." }];
  if (props.item.kind !== "http") return [];
  const both = [
    { key: "request" as const, label: "Request", placeholder: "Paste the request" },
    { key: "response" as const, label: "Response", placeholder: "Paste the response" },
  ];
  return props.canEdit ? both : both.filter((b) => props.item[b.key]);
});
</script>

<template>
  <figure class="group/ev @container min-w-0">
    <figcaption class="flex min-h-7 items-start gap-2">
      <Tooltip :content="meta.label">
        <Icon :name="meta.icon" :size="14" class="mt-[7px] shrink-0 text-faint" />
      </Tooltip>
      <textarea
        v-if="canEdit"
        v-model="text.caption"
        rows="1"
        maxlength="500"
        aria-label="Caption"
        :placeholder="meta.label"
        class="field-sizing-content -mx-1 min-w-0 flex-1 resize-none rounded-sm bg-transparent px-1 py-1 text-sm font-medium leading-5 text-ink-2 outline-none placeholder:font-normal placeholder:text-faint hover:bg-hover/60 focus:bg-transparent pointer-coarse:focus:text-[16px]"
        @blur="save('caption')"
        @keydown.enter.prevent="($event.target as HTMLElement).blur()"
        @keydown.esc.stop="undo('caption')"
      />
      <span v-else :class="['min-w-0 flex-1 py-1 text-sm leading-5 [overflow-wrap:anywhere]', item.caption ? 'font-medium text-ink-2' : 'text-faint']">{{ item.caption || meta.label }}</span>
      <span v-if="item.internal" class="mt-1 inline-flex shrink-0 items-center gap-1 rounded bg-hover px-1.5 text-2xs font-medium leading-5 text-muted" title="Team only. Never in the report or shown to the system owner.">
        <Icon name="lock" :size="11" />Internal
      </span>
      <span v-if="item.from" class="mt-1 inline-flex max-w-40 shrink-0 items-center gap-1 text-2xs leading-5 text-muted" :title="`Added by the agent ${item.from}`">
        <Icon name="bot" :size="11" class="shrink-0" /><span class="truncate">{{ item.from }}</span>
      </span>
      <Menu v-if="canEdit" :items="menu" placement="bottom-end" width="w-60">
        <Button variant="ghost" size="xs" square icon="ellipsis" class="opacity-0 group-hover/ev:opacity-100 pointer-coarse:size-9 pointer-coarse:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100" aria-label="Evidence actions" />
      </Menu>
    </figcaption>

    <div v-if="blocks.length" class="mt-1 grid gap-2">
      <FindingEvidenceText
        v-for="b in blocks"
        :key="b.key"
        v-model="text[b.key]"
        :label="b.label"
        :quiet="item.kind !== 'http'"
        :prose="item.kind === 'note'"
        :http="item.kind === 'http'"
        :editable="canEdit"
        :placeholder="b.placeholder"
        fold
        @done="save(b.key)"
        @undo="undo(b.key)"
      >
        <template #state>
          <span v-if="saving === b.key || saved === b.key" role="status" class="flex items-center gap-1.5"><Spinner v-if="saving === b.key" :size="11" />{{ saving === b.key ? "Saving" : "Saved" }}</span>
        </template>
      </FindingEvidenceText>
    </div>

    <button v-else-if="picture" type="button" class="mt-1 block max-w-full overflow-hidden rounded-md border border-line bg-sunken focus-visible:outline-2" :aria-label="`Enlarge ${item.caption || 'screenshot'}`" @click="zoom = true">
      <img ref="shown" :src="findingAssetUrl(item.assetId!)" :alt="item.caption" :width="item.width ?? undefined" :height="item.height ?? undefined" :style="room" loading="lazy" class="h-auto max-h-80 w-auto max-w-full object-contain" @load="there = true" />
    </button>

    <a v-else-if="item.assetId" :href="findingAssetUrl(item.assetId)" target="_blank" rel="noopener" class="mt-1 inline-flex items-center gap-1.5 rounded-md border border-line px-2.5 py-1.5 text-sm text-ink-2 hover:bg-hover">
      <Icon name="paperclip" :size="14" />
      Open the attached file
      <Icon name="external-link" :size="12" class="text-faint" />
    </a>

    <Dialog v-model:open="zoom" size="xl" :title="item.caption || 'Screenshot'" body-class="p-0">
      <div class="sk-scroll max-h-[78vh] overflow-auto bg-sunken p-3">
        <img v-if="item.assetId" :src="findingAssetUrl(item.assetId)" :alt="item.caption" :width="item.width ?? undefined" :height="item.height ?? undefined" class="mx-auto h-auto max-w-full sm:max-w-none" />
      </div>
      <template v-if="canEdit" #footer>
        <Button icon="eye-off" @click="markUp">Black out or mark up</Button>
      </template>
    </Dialog>
  </figure>
</template>
