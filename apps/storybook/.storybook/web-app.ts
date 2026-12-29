/// <reference types="vite/client" />
import { setup } from "@storybook/vue3-vite";
import * as kit from "@flawtrail/ui";
import { defineAsyncComponent, type Component } from "vue";
import { NuxtLink } from "./nuxt";

// What Nuxt finds by itself in the web app: its functions, its components and
// those of the kit, by the same names as there (see nuxt.config.ts).

const functions = Object.assign({}, ...Object.values(import.meta.glob<Record<string, unknown>>("../../web/app/{utils,composables}/*.ts", { eager: true })));
Object.assign(globalThis, functions);
// A template asks the app for a name it doesn't know, not the page.
setup((app) => void Object.assign(app.config.globalProperties, functions));

/**
 * The components, for a story and for each other. Not registered on the app:
 * the kit's Button draws a <component is="button">, and Vue would take that for
 * a Button again.
 */
export const components: Record<string, Component> = { NuxtLink };
for (const [name, component] of Object.entries(kit)) if (/^[A-Z][a-z]/.test(name)) components[name] = component as Component;
for (const [path, load] of Object.entries(import.meta.glob<Component>("../../web/app/components/**/*.{vue,ts}", { import: "default" }))) {
  const name = path.split("/").pop()!.replace(/\.\w+$/, "");
  components[name] = components[`Lazy${name}`] = defineAsyncComponent(async () => Object.assign(await load(), { components }));
}
