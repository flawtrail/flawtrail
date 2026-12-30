import type { Meta } from "@storybook/vue3-vite";
import { ref } from "vue";
import { show } from "../show";

const meta: Meta = { title: "UI/Overlays" };
export default meta;
const LOGO = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="15" fill="#0b6aa8"/><path d="M18 33l9 9 19-20" fill="none" stroke="#fff" stroke-width="6"/></svg>')}`;

export const Menu = show(
  `<div class="flex items-center gap-3"><Menu :items="items"><Button icon="ellipsis" square aria-label="More" /></Menu><Menu :items="sort"><Button icon-right="chevron-down">Sorted by severity</Button></Menu></div>`,
  () => ({
    items: [
      { group: "Finding" },
      { label: "Rename", icon: "pencil-line", shortcut: "F2" },
      { label: "Duplicate", icon: "copy", shortcut: "Mod+D" },
      { label: "Translate", icon: "languages", children: [{ label: "To Norwegian" }, { label: "To English" }] },
      // A logo in place of the icon, for something that a plugin does.
      { label: "Create an issue", image: LOGO },
      { label: "Merge", icon: "git-merge", description: "Needs another finding on the same system", disabled: true },
      { separator: true },
      { label: "Archive", icon: "archive" },
      { label: "Delete", icon: "trash-2", danger: true },
    ],
    sort: [{ label: "Severity", checked: true }, { label: "Last changed", checked: false }, { label: "System", checked: false }],
  }),
);

export const Popover = show(`
  <Popover>
    <Button icon="link">Insert link</Button>
    <template #content><TextField label="Address" placeholder="https://" autofocus /></template>
  </Popover>`);

export const PaneDivider = show(
  `<div class="grid gap-6 text-sm text-muted">
    <div class="flex h-48 max-w-xl overflow-hidden rounded-lg border border-line bg-panel">
      <p class="min-w-0 flex-1 p-3">The report</p>
      <PaneDivider v-model="width" label="Resize page preview" :min="120" :max="420" :room="576" controls="pages" @reset="width = 220" />
      <p id="pages" class="shrink-0 p-3" :style="{ width: width + 'px' }">Its pages</p>
    </div>
    <div class="flex h-72 max-w-xl flex-col overflow-hidden rounded-lg border border-line bg-panel">
      <p class="min-h-0 flex-1 p-3">The pages</p>
      <PaneDivider v-model="height" below label="Resize inspector" :min="80" :max="200" :room="288" controls="inspector" @reset="height = 120" />
      <p id="inspector" class="shrink-0 p-3" :style="{ height: height + 'px' }">What is selected</p>
    </div>
  </div>`,
  () => ({ width: ref(220), height: ref(120) }),
);

export const Tooltip = show(`
  <div class="flex items-center gap-3">
    <Tooltip content="Focus mode" shortcut="Mod+Shift+F"><Button icon="maximize-2" square variant="ghost" aria-label="Focus mode" /></Tooltip>
    <Tooltip content="CVSS:4.0/AV:N/AC:L/AT:N/PR:L/UI:N/VC:H/VI:H/VA:N/SC:N/SI:N/SA:N"><Button variant="ghost">8.6</Button></Tooltip>
  </div>`);

export const Dialog = show(
  `<Button @click="open = true">Open dialog</Button>
  <Dialog v-model:open="open" title="Save version" description="A named version can be compared and restored later.">
    <TextField label="Name" model-value="Sent to the board" />
    <template #footer><Button variant="ghost" @click="open = false">Cancel</Button><Button variant="primary" @click="open = false">Save version</Button></template>
  </Dialog>`,
  () => ({ open: ref(false) }),
);

export const Sheet = show(
  `<div class="flex gap-2"><Button @click="open = true">From the right</Button><Button @click="bottom = true">From the bottom</Button></div>
  <Sheet v-model:open="open" title="Comments"><p class="p-4 text-sm text-muted">Sheets hold panels on small screens.</p></Sheet>
  <Sheet v-model:open="bottom" side="bottom" title="Properties"><p class="p-4 text-sm text-muted">Nothing is selected.</p></Sheet>`,
  () => ({ open: ref(false), bottom: ref(false) }),
);
