import type { Preview } from "@storybook/vue3-vite";
// In this order: what comes after "./nuxt" uses the names it makes global.
import "./nuxt";
import "./web-app";
import "../../web/app/plugins/fonts";
import "./storybook.css";

const preview: Preview = {
  globalTypes: {
    scheme: {
      description: "Colour scheme",
      toolbar: { title: "Scheme", icon: "mirror", items: ["light", "dark"], dynamicTitle: true },
    },
  },
  initialGlobals: { scheme: "light" },
  decorators: [
    (story, context) => {
      const dark = context.globals.scheme === "dark";
      document.documentElement.classList.toggle("dark", dark);
      document.body.style.background = "var(--sk-bg)";
      return { components: { story }, template: "<story />" };
    },
  ],
  parameters: {
    layout: "padded",
    controls: { expanded: true },
    a11y: { test: "todo" },
  },
};
export default preview;
