<script setup lang="ts">
import { SECTION_ROLES, type DocNode, type SectionRole } from "@flawtrail/core";
import { DocumentRoot } from "@flawtrail/renderer";
import { FlawtrailEditor, useEditorEnv } from "@flawtrail/editor";
import { Button, Icon, Menu, Tooltip, type MenuEntry } from "@flawtrail/ui";
import type { Editor } from "@tiptap/core";
import type * as Y from "yjs";
import type { Awareness } from "y-protocols/awareness";
import type { AgentChange } from "~/utils/finding-types";

// One section of the report on its own sheet: its title (the level-1
// heading it becomes in the report) and its text, edited live in the
// report room's fragment for this section.

const props = defineProps<{
  section: { id: string; title: string; role: SectionRole | ""; content: DocNode | null; changedByAgent?: AgentChange | null };
  index: number;
  numbered: boolean;
  /** The live document of the report room; null = local, read-only rendering of `section.content`. */
  ydoc: Y.Doc | null;
  awareness: Awareness | null;
  user: { name: string; color: string } | null;
  editable: boolean;
  canWrite: boolean;
  lang: string;
  active: boolean;
  openThreads: number;
}>();
const emit = defineEmits<{
  ready: [editor: Editor];
  update: [doc: DocNode];
  focus: [];
  rename: [title: string];
  role: [role: SectionRole | ""];
  add: [];
  remove: [];
  comments: [];
  /** Look at what an agent changed. */
  changes: [];
  read: [];
}>();

const env = useEditorEnv();
const titleEl = ref<HTMLTextAreaElement | null>(null);
const title = ref(props.section.title);
watch(
  () => props.section.title,
  (t) => {
    if (document.activeElement !== titleEl.value) title.value = t;
  },
);
function commitTitle() {
  const t = title.value.replace(/[\r\n]+/g, " ").trim();
  title.value = t;
  if (!t) title.value = props.section.title;
  else if (t !== props.section.title) emit("rename", t);
}

let editor: Editor | null = null;
function onReady(e: Editor) {
  editor = e;
  e.on("focus", () => emit("focus"));
  emit("ready", e);
}
function focusTitle() {
  titleEl.value?.focus();
  titleEl.value?.select();
}
function focusText() {
  editor?.chain().focus("start").run();
}
defineExpose({ focusTitle, focusText });

const roleItem = (role: SectionRole | ""): MenuEntry => ({
  label: $t(`writing.sectionType.${role === "executive-summary" ? "executiveSummary" : role || "none"}`),
  value: role || "none",
  checked: props.section.role === role,
  onSelect: () => emit("role", role),
});
const menu = computed<MenuEntry[]>(() => [
  { label: "Rename", icon: "pencil-line", onSelect: focusTitle },
  { label: $t("writing.sectionType.title"), icon: "tag", children: [{ group: $t("writing.sectionType.about") }, ...SECTION_ROLES.map(roleItem), { separator: true }, roleItem("")] },
  { label: "Add section below", icon: "plus", onSelect: () => emit("add") },
  { separator: true },
  { label: "Delete section", icon: "trash-2", danger: true, onSelect: () => emit("remove") },
]);
</script>

<template>
  <section class="sk-rep-sec group/sec" :data-section="section.id" :data-active="active || undefined" :aria-label="section.title">
    <ChangedNote v-if="section.changedByAgent" class="sk-rep-note" :change="section.changedByAgent" :added="!section.changedByAgent.since" @view="emit('changes')">
      <Button v-if="canWrite" size="xs" variant="secondary" icon="check" @click="emit('read')">{{ $t("findings.changes.markRead") }}</Button>
    </ChangedNote>
    <DocumentRoot :ctx="env.renderCtx.value" class="sk-rep-sheet">
      <div class="sk-rep-head sk-prose">
        <!-- A report heading (h1 styles), under the page's own h1 for assistive tech. -->
        <h1 aria-level="2">
          <span v-if="numbered" class="sk-hnum">{{ index + 1 }}</span>
          <textarea
            v-if="canWrite"
            rows="1"
            ref="titleEl"
            v-model="title"
            class="sk-rep-title"
            :aria-label="`Title of section ${index + 1}`"
            maxlength="200"
            @blur="commitTitle"
            @keydown.enter.prevent="($event.target as HTMLTextAreaElement).blur()"
            @keydown.esc="((title = section.title), ($event.target as HTMLTextAreaElement).blur())"
          />
          <span v-else>{{ section.title }}</span>
        </h1>
        <div class="sk-rep-tools">
          <Tooltip v-if="openThreads" :content="plural(openThreads, 'open comment')">
            <button type="button" class="inline-flex h-6 items-center gap-1 rounded-full bg-[var(--sk-attention-soft)] px-2 text-xs font-semibold tabular-nums text-warning" :aria-label="plural(openThreads, 'open comment')" @click="emit('comments')">
              <Icon name="message-square" :size="12" />{{ openThreads }}
            </button>
          </Tooltip>
          <Menu v-if="canWrite" :items="menu" placement="bottom-end" width="w-52">
            <button type="button" class="grid size-7 place-items-center rounded-md text-muted opacity-0 hover:bg-hover hover:text-ink focus-visible:opacity-100 group-hover/sec:opacity-100 data-[state=open]:opacity-100" :aria-label="`Actions for ${section.title}`">
              <Icon name="ellipsis" :size="16" />
            </button>
          </Menu>
        </div>
      </div>
      <FlawtrailEditor
        :key="ydoc ? 'live' : 'local'"
        :content="ydoc ? null : section.content"
        :ydoc="ydoc"
        :field="section.id"
        :awareness="awareness"
        :user="user"
        :editable="editable"
        :numbered="false"
        :trailing-node="false"
        :lang="lang"
        label="Section text"
        compact
        placeholder="Write this section, or type / for blocks and {{ for components"
        @ready="onReady"
        @update="emit('update', $event)"
      />
    </DocumentRoot>
    <div v-if="canWrite" class="sk-rep-gap">
      <button type="button" class="inline-flex items-center gap-1 rounded-full border border-line bg-panel px-2.5 py-0.5 text-xs text-muted shadow-sm hover:border-line-strong hover:text-ink" @click="emit('add')">
        <Icon name="plus" :size="12" /> Add section
      </button>
    </div>
    <div v-else class="h-5" />
  </section>
</template>

<style>
/* The sheet is the report's, so it doesn't follow the app's corners or text size. */
.sk-rep-sheet {
  position: relative;
  width: var(--d-page-w);
  max-width: 100%;
  margin: 0 auto;
  background: var(--d-bg);
  border-radius: 9px;
  box-shadow:
    0 1px 2px rgb(16 24 28 / 0.06),
    0 2px 10px -4px rgb(16 24 28 / 0.1);
  transition: box-shadow 120ms ease;
}
.sk-rep-note {
  width: var(--d-page-w, 210mm);
  max-width: 100%;
  margin: 0 auto 0.5rem;
}
.dark .sk-rep-sheet {
  box-shadow: 0 0 0 1px rgb(255 255 255 / 0.05);
}
.sk-rep-sec[data-active] .sk-rep-sheet {
  box-shadow:
    0 0 0 1px color-mix(in oklab, var(--sk-accent) 35%, transparent),
    0 2px 10px -4px rgb(16 24 28 / 0.12);
}
.sk-rep-head {
  position: relative;
  width: var(--d-content-w);
  max-width: calc(100% - 40px);
  margin: 0 auto;
  padding-top: 36px;
}
.sk-rep-head > h1 {
  display: flex;
  align-items: flex-start;
  margin: 0;
}
.sk-rep-head .sk-hnum {
  flex: none;
}
.sk-rep-title {
  field-sizing: content;
  resize: none;
  /* As tall as its text. Without this, a typeface with tall letters gets a scroll bar. */
  overflow: hidden;
  overflow-wrap: anywhere;
  flex: 1;
  min-width: 0;
  padding: 0;
  border: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  letter-spacing: inherit;
  text-transform: inherit;
  outline: none;
  border-radius: 2px;
}
.sk-rep-title:focus-visible {
  box-shadow: 0 0 0 2px var(--sk-accent-soft);
}
.sk-rep-tools {
  position: absolute;
  top: 0.75rem;
  right: -0.5rem;
  display: flex;
  align-items: center;
  gap: 0.25rem;
  font-family: var(--font-sans);
}
@media (max-width: 720px) {
  .sk-rep-tools {
    right: 0;
  }
}
.sk-rep-sheet .sk-ed {
  box-shadow: none;
  border-radius: 0 0 9px 9px;
}
.sk-rep-sec { container: section / inline-size; }
/* A split editor can be much narrower than the printed page. Reserve
   space for badges and scores before allocating the narrative column. */
@container section (max-width: 660px) {
  .sk-rep-sheet .sk-prose :is(.sk-c-findings, .sk-c-scale) table:not(.sk-c-table) {
    table-layout: auto;
  }
  .sk-rep-sheet .sk-prose :is(.sk-c-findings, .sk-c-scale) :is(th, td) {
    padding-inline: 0.4em;
  }
}
@container section (max-width: 510px) {
  .sk-rep-head.sk-prose h1 {
    font-size: clamp(19px, 6cqi, 25px);
  }
  .sk-rep-sheet .sk-c-sevsum-figs {
    grid-template-columns: repeat(3, minmax(0, 1fr));
    row-gap: 14px;
  }
}
@container section (max-width: 370px) {
  /* Stack each record in a narrow editor. Printed tables keep their columns. */
  .sk-rep-sheet .sk-prose :is(.sk-c-findings, .sk-c-scale) {
    colgroup { display: none; }
    thead { position: absolute; clip-path: inset(100%); width: 1px; height: 1px; overflow: hidden; }
    table:not(.sk-c-table), tbody { display: block; }
    tbody tr {
      display: flex;
      flex-wrap: wrap;
      align-items: baseline;
      gap: 0.45em 1em;
      padding-block: 0.85em;
      border-bottom: 1px solid var(--d-table-border);
    }
    table:not(.sk-c-table) td {
      display: block;
      min-width: 0;
      padding: 0;
      border: 0;
      text-align: left;
      white-space: normal;
      font-size: 13px;
    }
    td[data-label]::before {
      content: attr(data-label);
      margin-right: 0.4em;
      color: var(--d-muted);
      font: 500 0.9em var(--d-font-heading);
    }
  }
  .sk-rep-sheet .sk-c-findings td:nth-child(2),
  .sk-rep-sheet .sk-c-scale td:nth-child(3) {
    flex-basis: 100%;
    overflow-wrap: anywhere;
  }
}
.sk-rep-sheet .sk-ed[data-compact] .sk-ed-content {
  padding-top: 0.5rem;
  padding-bottom: 2.25rem;
  min-height: 6rem;
}
.sk-rep-gap {
  display: flex;
  justify-content: center;
  height: 1.75rem;
  align-items: center;
  opacity: 0;
  transition: opacity 120ms ease;
}
.sk-rep-sec:hover .sk-rep-gap,
.sk-rep-gap:focus-within {
  opacity: 1;
}
@media (pointer: coarse) {
  .sk-rep-tools button, .sk-rep-gap { opacity: 1; }
  .sk-rep-gap { height: 2.5rem; }
}
</style>
