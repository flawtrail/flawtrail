import type { Meta, StoryObj } from "@storybook/vue3-vite";
import { ref } from "vue";
import { Button, PictureEditor } from "@flawtrail/ui";

const meta: Meta = { title: "UI/Picture editor" };
export default meta;

/** A settings page with a password on it. */
function screenshot(): Promise<Blob> {
  const canvas = Object.assign(document.createElement("canvas"), { width: 1200, height: 700 });
  const g = canvas.getContext("2d")!;
  g.fillStyle = "#f6f7f9";
  g.fillRect(0, 0, 1200, 700);
  g.fillStyle = "#1c2a3a";
  g.fillRect(0, 0, 1200, 64);
  g.font = "24px sans-serif";
  for (const [i, [name, value]] of [["Host", "db-1.portal.example"], ["User", "portal_rw"], ["Password", "Winter-2026!correct"], ["Customer", "Kari Eksempel, 0123 Oslo"]].entries()) {
    g.fillText(name!, 160, 180 + i * 90);
    g.fillText(value!, 420, 180 + i * 90);
  }
  return new Promise((resolve) => canvas.toBlob((b) => resolve(b!)));
}

export const BlackOutAndMarkUp: StoryObj = {
  render: () => ({
    components: { Button, PictureEditor },
    setup() {
      const open = ref(true);
      const result = ref("");
      const save = async (file: File | null) => {
        if (file) result.value = URL.createObjectURL(file);
      };
      return { open, result, save, screenshot, notes: [{ text: "Saving deletes the original for good." }] };
    },
    template: `
      <div class="flex flex-col items-start gap-3">
        <Button icon="eye-off" @click="open = true">Black out or mark up</Button>
        <img v-if="result" :src="result" alt="What was saved" class="max-w-xl rounded-md border border-line" />
        <PictureEditor v-if="open" :load="screenshot" name="settings.png" action="Replace the picture" :notes="notes" :save="save" @close="open = false" />
      </div>`,
  }),
};
