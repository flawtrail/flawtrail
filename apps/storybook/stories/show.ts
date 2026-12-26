import type { StoryObj } from "@storybook/vue3-vite";
import { components } from "../.storybook/web-app";

/** A story from a template, with the components of the kit and of the web app by name, as in the app itself. */
export const show = (template: string, setup?: () => Record<string, unknown>): StoryObj => ({ render: () => ({ components, setup, template }) });
