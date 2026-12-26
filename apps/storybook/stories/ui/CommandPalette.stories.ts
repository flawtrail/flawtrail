import type { Meta, StoryObj } from "@storybook/vue3-vite";
import { ref } from "vue";
import { Button, CommandPalette, type CommandItem } from "@flawtrail/ui";

const meta: Meta = { title: "UI/Command palette" };
export default meta;

export const Palette: StoryObj = {
  render: () => ({
    components: { CommandPalette, Button },
    setup() {
      const open = ref(true);
      const commands: CommandItem[] = [
        { id: "new", label: "New finding", group: "Actions", icon: "plus", shortcut: "C" },
        { id: "theme", label: "Switch theme", group: "Actions", icon: "palette", children: () => ["Nordic", "Corporate", "Editorial"].map((t) => ({ id: t, label: t, group: "Themes", icon: "swatch-book" })) },
        { id: "focus", label: "Toggle focus mode", group: "View", icon: "maximize-2", shortcut: "Mod+Shift+F" },
        { id: "dark", label: "Toggle dark mode", group: "View", icon: "moon" },
        { id: "d1", label: "PT-26-014 Payments API", group: "Engagements", icon: "crosshair", hint: "Reporting" },
        { id: "d2", label: "Any merchant can refund another merchant's payments", group: "Findings", icon: "bug", hint: "PT-26-014-F01" },
        { id: "s", label: "Settings", group: "Go to", icon: "settings" },
      ];
      return { open, commands };
    },
    template: `<div><Button @click="open = true" shortcut="Mod+K">Open palette</Button><CommandPalette v-model:open="open" :commands="commands" :group-order="['Actions', 'Engagements', 'Findings', 'View', 'Go to']" /></div>`,
  }),
};
