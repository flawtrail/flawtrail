<script setup lang="ts">
import { FINDING_STATE_META, type FindingState } from "@flawtrail/core";
import { Icon, Menu, Tooltip, type MenuEntry } from "@flawtrail/ui";

// The report's outline: its sections in order (drag to reorder), and the
// findings the report writes out in full, which come from the records and
// are edited on their own pages.

export interface OutlineSection {
  id: string;
  title: string;
  openThreads: number;
  todos: number;
  /** An agent changed it, and nobody has read that yet. */
  changed: boolean;
}
export interface OutlineFinding {
  id: string;
  ref: string | null;
  title: string;
  severity: string;
  state: string | null;
  todos: number | null;
}

const props = defineProps<{
  sections: OutlineSection[];
  active: string | null;
  numbered: boolean;
  canWrite: boolean;
  findings: OutlineFinding[] | null;
  /** The section that holds the findings written out in full, if any. */
  findingsAt: string | null;
  engagementId: string;
  words: number;
  pages: number | null;
}>();
const emit = defineEmits<{
  jump: [id: string];
  /** To the first TODO of a section. */
  todo: [id: string];
  reorder: [ids: string[]];
  add: [after: string | null];
  rename: [id: string];
  remove: [id: string];
}>();

const BRACES = "{{";
const findingsOpen = ref(true);
const pendingQa = computed(() => props.findings?.filter((f) => f.state !== "ready").length ?? 0);

// ── Drag to reorder ─────────────────────────────────────────────────
const dragId = ref<string | null>(null);
const dropAt = ref<{ id: string; after: boolean } | null>(null);
function onDragStart(e: DragEvent, id: string) {
  if (!props.canWrite) return;
  dragId.value = id;
  e.dataTransfer?.setData("text/plain", id);
  if (e.dataTransfer) e.dataTransfer.effectAllowed = "move";
}
function onDragOver(e: DragEvent, id: string) {
  if (!dragId.value) return;
  e.preventDefault();
  const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
  dropAt.value = { id, after: e.clientY > r.top + r.height / 2 };
}
function onDrop() {
  const from = dragId.value;
  const at = dropAt.value;
  dragId.value = null;
  dropAt.value = null;
  if (!from || !at || from === at.id) return;
  const ids = props.sections.map((s) => s.id).filter((x) => x !== from);
  const i = ids.indexOf(at.id);
  ids.splice(at.after ? i + 1 : i, 0, from);
  if (ids.join() !== props.sections.map((s) => s.id).join()) emit("reorder", ids);
}
function onDragEnd() {
  dragId.value = null;
  dropAt.value = null;
}
function move(id: string, by: number) {
  const ids = props.sections.map((s) => s.id);
  const i = ids.indexOf(id);
  const j = i + by;
  if (i < 0 || j < 0 || j >= ids.length) return;
  [ids[i], ids[j]] = [ids[j]!, ids[i]!];
  emit("reorder", ids);
}

function menu(s: OutlineSection, i: number): MenuEntry[] {
  return [
    { label: "Rename", icon: "pencil-line", onSelect: () => emit("rename", s.id) },
    { label: "Add section below", icon: "plus", onSelect: () => emit("add", s.id) },
    { separator: true },
    { label: "Move up", icon: "arrow-up", disabled: i === 0, onSelect: () => move(s.id, -1) },
    { label: "Move down", icon: "arrow-down", disabled: i === props.sections.length - 1, onSelect: () => move(s.id, 1) },
    { separator: true },
    { label: "Delete section", icon: "trash-2", danger: true, onSelect: () => emit("remove", s.id) },
  ];
}
</script>

<template>
  <nav class="flex h-full flex-col" aria-label="Report outline">
    <div class="flex h-14 shrink-0 items-center gap-2 px-5 text-2xs font-semibold tracking-widest text-muted uppercase">
      Sections
      <Tooltip v-if="canWrite" content="Add a section at the end">
        <button type="button" class="ml-auto grid size-6 place-items-center rounded text-muted hover:bg-hover hover:text-ink" aria-label="Add section" @click="emit('add', null)">
          <Icon name="plus" :size="15" />
        </button>
      </Tooltip>
    </div>

    <div class="sk-scroll min-h-0 flex-1 overflow-y-auto px-2 pb-4">
      <ol class="flex flex-col" @dragleave.self="dropAt = null">
        <li
          v-for="(s, i) in sections"
          :key="s.id"
          class="group relative"
          :draggable="canWrite"
          @dragstart="onDragStart($event, s.id)"
          @dragover="onDragOver($event, s.id)"
          @drop.prevent="onDrop"
          @dragend="onDragEnd"
        >
          <span v-if="dropAt?.id === s.id && dragId !== s.id" class="pointer-events-none absolute inset-x-2 h-0.5 rounded-full bg-accent" :class="dropAt.after ? '-bottom-px' : '-top-px'" />
          <div
            class="mb-1 flex min-h-9 items-center max-lg:min-h-11 gap-1.5 rounded-md pr-1 text-sm transition-colors"
            :class="[active === s.id ? 'bg-active font-semibold text-accent' : 'text-ink-2 hover:bg-hover hover:text-ink', dragId === s.id && 'opacity-40']"
          >
            <span v-if="canWrite" class="grid w-4 shrink-0 cursor-grab place-items-center text-faint opacity-0 group-hover:opacity-100 max-lg:hidden" aria-hidden="true">
              <Icon name="grip-vertical" :size="13" />
            </span>
            <span v-else class="w-1 shrink-0" />
            <button type="button" class="flex min-w-0 flex-1 items-center gap-2 text-left max-lg:min-h-11" :aria-current="active === s.id ? 'true' : undefined" @click="emit('jump', s.id)">
              <span v-if="numbered" class="w-4 shrink-0 text-right text-xs tabular-nums" :class="active === s.id ? 'text-accent' : 'text-muted'">{{ i + 1 }}</span>
              <span class="py-1 [overflow-wrap:anywhere]">{{ s.title || "Untitled section" }}</span>
            </button>
            <TodoBadge v-if="s.todos" :count="s.todos" @click="emit('todo', s.id)" />
            <Tooltip v-if="s.changed" :content="$t('findings.changes.waits')">
              <span class="grid size-5 shrink-0 place-items-center text-muted" role="img" :aria-label="$t('findings.changes.waits')"><Icon name="bot" :size="13" /></span>
            </Tooltip>
            <Tooltip v-if="s.openThreads" :content="`${plural(s.openThreads, 'open comment')}`">
              <span class="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-[var(--sk-attention-soft)] px-1.5 text-2xs font-semibold leading-4 tabular-nums text-warning" role="img" :aria-label="plural(s.openThreads, 'open comment')">
                <Icon name="message-square" :size="10" />{{ s.openThreads }}
              </span>
            </Tooltip>
            <Menu v-if="canWrite" :items="menu(s, i)" placement="bottom-end" width="w-52">
              <button type="button" class="grid size-6 shrink-0 place-items-center rounded text-muted opacity-0 max-lg:size-10 max-lg:opacity-100 pointer-coarse:opacity-100 hover:bg-hover hover:text-ink focus-visible:opacity-100 group-hover:opacity-100 data-[state=open]:opacity-100" :aria-label="`Actions for ${s.title}`">
                <Icon name="ellipsis" :size="14" />
              </button>
            </Menu>
          </div>

          <!-- The findings written out in full, under the section that holds them. -->
          <div v-if="s.id === findingsAt && findings" class="mb-1 ml-5">
            <button type="button" class="flex h-7 w-full items-center max-lg:h-10 gap-1.5 rounded-md px-1.5 text-xs text-muted hover:bg-hover hover:text-ink" :aria-expanded="findingsOpen" @click="findingsOpen = !findingsOpen">
              <Icon :name="findingsOpen ? 'chevron-down' : 'chevron-right'" :size="12" />
              <Icon name="bug" :size="13" />
              {{ plural(findings.length, "finding") }}
              <span v-if="pendingQa" class="ml-auto text-faint">{{ pendingQa }} in QA</span>
            </button>
            <ul v-if="findingsOpen" class="flex flex-col">
              <li v-for="f in findings" :key="f.id" class="flex items-center gap-1 pr-1">
                <NuxtLink
                  :to="`/engagements/${engagementId}/findings/${f.id}`"
                  class="flex min-h-7 min-w-0 flex-1 items-center gap-2 max-lg:min-h-11 py-1.5 rounded-md px-1.5 text-xs hover:bg-hover"
                  :class="f.state === 'ready' ? 'text-ink-2 hover:text-ink' : 'text-muted'"
                  :title="f.state && f.state !== 'ready' ? `${f.title} (${FINDING_STATE_META[f.state as FindingState].label}: not in the delivered report until it passes QA)` : f.title"
                >
                  <span :class="['size-2 shrink-0 rounded-full', SEV_BG[(f.severity in SEV_BG ? f.severity : 'info') as keyof typeof SEV_BG]]" aria-hidden="true" />
                  <RefTag :value="f.ref" muted />
                  <span class="[overflow-wrap:anywhere] lg:line-clamp-2">{{ f.title }}</span>
                  <Icon v-if="f.state && f.state !== 'ready'" name="file-clock" :size="12" class="ml-auto shrink-0 text-faint" />
                </NuxtLink>
                <TodoBadge v-if="f.todos" :count="f.todos" :to="`/engagements/${engagementId}/findings/${f.id}?todo=1`" />
              </li>
            </ul>
          </div>
        </li>
      </ol>

      <div v-if="findings && !findingsAt" class="mx-2 mt-4 rounded-md border border-dashed border-line px-3 py-2.5 text-xs leading-relaxed text-muted">
        No section includes the finding details. Insert the <span class="font-medium text-ink-2">Finding details</span> component (type <kbd class="sk-kbd">{{ BRACES }}</kbd>) where you want them.
      </div>
    </div>

    <div class="flex h-12 shrink-0 items-center justify-between gap-3 border-t border-line px-5 text-xs font-medium tabular-nums text-muted">
      <span>{{ formatNumber(words) }} words</span>
      <span v-if="pages">{{ plural(pages, "page") }}</span>
    </div>
  </nav>
</template>
