import type { Meta, StoryObj } from "@storybook/vue3-vite";
import { Button } from "@flawtrail/ui";
import { show } from "../show";

const meta: Meta<typeof Button> = {
  title: "UI/Button",
  component: Button,
  args: { variant: "secondary", size: "sm", loading: false, disabled: false },
  argTypes: {
    variant: { control: "inline-radio", options: ["primary", "secondary", "ghost", "subtle", "accent", "danger"] },
    size: { control: "inline-radio", options: ["xs", "sm", "md"] },
  },
  render: (args) => ({ components: { Button }, setup: () => ({ args }), template: '<Button v-bind="args">Publish</Button>' }),
};
export default meta;
type Story = StoryObj<typeof Button>;

export const Playground: Story = {};

export const Variants: Story = {
  render: () => ({
    components: { Button },
    template: `
      <div class="flex flex-wrap items-center gap-2">
        <Button variant="primary" icon="send">Send for review</Button>
        <Button variant="accent" icon="badge-check">Publish</Button>
        <Button variant="secondary" icon="file-down" shortcut="Mod+P">Export PDF</Button>
        <Button variant="ghost" icon="history">History</Button>
        <Button variant="subtle">Cancel</Button>
        <Button variant="danger" icon="trash-2">Delete</Button>
        <Button variant="secondary" loading>Saving</Button>
        <Button variant="secondary" disabled>Not now</Button>
        <Button variant="ghost" icon="sparkles" square aria-label="Ask AI" />
      </div>`,
  }),
};

export const Sizes: Story = {
  render: () => ({
    components: { Button },
    template: `
      <div class="flex items-center gap-2">
        <Button size="xs" icon="plus">Extra small</Button>
        <Button size="sm" icon="plus">Small</Button>
        <Button size="md" icon="plus">Medium</Button>
      </div>`,
  }),
};

/** In or under a text, where a Button would be too much. */
export const TextButton = show(`<p class="text-sm text-ink-2">Four of the nine systems are shown. <TextButton>Show 5 more</TextButton></p>`);
