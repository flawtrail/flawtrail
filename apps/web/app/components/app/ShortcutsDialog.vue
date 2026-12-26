<script setup lang="ts">
import { Dialog, Kbd } from "@flawtrail/ui";

const open = useState("shortcuts-open", () => false);
const groups = [
  {
    title: "Everywhere",
    items: [
      ["Mod+K", "Search and commands"],
      ["Mod+\\", "Show or hide the sidebar"],
      ["G then H", "Go home"],
      ["G then E", "Go to engagements"],
      ["G then F", "Go to findings"],
      ["G then N", "Go to the inbox"],
      ["G then R", "Go to retests"],
      ["G then S", "Go to systems"],
      ["G then I", "Go to insights"],
      ["G then L", "Go to the library"],
      ["?", "This list"],
    ],
  },
  {
    title: "Findings",
    items: [
      ["J", "Next in the list"],
      ["K", "Previous in the list"],
      ["Enter", "Open the finding"],
      ["C", "New finding"],
      ["A", "Accept (in triage and the inbox)"],
      ["D", "Dismiss (in triage and the inbox)"],
      ["M", "Merge into another (in triage)"],
      ["[", "Previous finding"],
      ["]", "Next finding"],
      ["E", "Edit the title"],
      ["Mod+Enter", "Send to QA"],
    ],
  },
  {
    title: "Writing",
    items: [
      ["/", "Insert a block or component"],
      ["{{", "Insert a component"],
      ["Mod+B", "Bold"],
      ["Mod+I", "Italic"],
      ["Mod+K", "Link (with text selected)"],
      ["Mod+Alt+1", "Heading 1 (2, 3 for others)"],
      ["Mod+Alt+M", "Comment on the selection"],
      ["Mod+J", "Ask AI about the selection"],
      ["F7", "Next spelling mistake"],
      ["Mod+Z", "Undo"],
      ["Mod+Shift+Z", "Redo"],
    ],
  },
  {
    title: "Marking up a picture",
    items: [
      ["B", "Black out"],
      ["L", "Blur"],
      ["R", "Box"],
      ["A", "Arrow"],
      ["C", "Crop"],
      ["V", "Select"],
      ["Enter", "Add a mark in the middle"],
      ["Shift+ArrowDown", "Make the mark larger"],
      ["0", "See all of the picture"],
      ["1", "Actual size"],
      ["Mod+Enter", "Save"],
    ],
  },
];
</script>

<template>
  <Dialog v-model:open="open" title="Keyboard shortcuts" size="xl">
    <div class="grid gap-8 sm:grid-cols-3">
      <section v-for="g in groups" :key="g.title">
        <h3 class="mb-2 text-xs font-semibold text-muted">{{ g.title }}</h3>
        <dl class="flex flex-col gap-2">
          <div v-for="[k, label] in g.items" :key="k" class="flex items-center justify-between gap-3 text-sm">
            <dt class="text-ink-2">{{ label }}</dt>
            <dd><Kbd :shortcut="k!" /></dd>
          </div>
        </dl>
      </section>
    </div>
  </Dialog>
</template>
