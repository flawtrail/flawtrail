import type { StorybookConfig } from "@storybook/vue3-vite";

const config: StorybookConfig = {
  stories: ["../stories/**/*.stories.ts"],
  addons: ["@storybook/addon-docs", "@storybook/addon-a11y"],
  framework: { name: "@storybook/vue3-vite", options: {} },
  // The mark of the app, for the components that show it, and a film for the player.
  staticDirs: ["../../web/public", { from: "../../website/public/film", to: "/film" }],
  core: { disableTelemetry: true },
};
export default config;
