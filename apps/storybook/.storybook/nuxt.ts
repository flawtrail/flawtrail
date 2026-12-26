import { computed, defineComponent, h, nextTick, onBeforeUnmount, onMounted, onUnmounted, reactive, ref, shallowRef, toRaw, useId, useTemplateRef, watch, watchEffect, type Ref } from "vue";
import { toast } from "@flawtrail/ui";

// The components of the web app don't import everything they use: Nuxt adds the
// rest while it builds. Storybook has no Nuxt, so here the same names are
// global. This file has those of Vue and Nuxt, web-app.ts the app's own.
//
// What Nuxt does itself is replaced by the little that the look of a component
// needs. One that wants more, such as $fetch, belongs to a page and gets no story.

/** Also what "#components" is here. A link that looks like one and goes nowhere. */
export const NuxtLink = defineComponent({
  props: { to: { type: [String, Object], default: "" } },
  setup: (props, { slots }) => () => h("a", { href: typeof props.to === "string" ? props.to : "#", onClick: (e: Event) => e.preventDefault() }, slots.default?.()),
});

declare global {
  /** For the plugin with the typefaces, which preview.ts takes from the app. */
  const defineNuxtPlugin: (plugin: unknown) => unknown;
}

const states = new Map<string, Ref>();
function useState<T>(key: string, init?: () => T): Ref<T> {
  if (!states.has(key)) states.set(key, ref(init?.()));
  return states.get(key)!;
}

Object.assign(globalThis, {
  // Of Vue, as far as the app uses it without an import.
  computed, defineComponent, h, nextTick, onBeforeUnmount, onMounted, onUnmounted, reactive, ref, shallowRef, toRaw, useId, useTemplateRef, watch, watchEffect,
  // Of Nuxt, and what nuxt.config.ts adds.
  toast,
  useState,
  defineNuxtPlugin: (plugin: unknown) => plugin,
  tryUseNuxtApp: () => null,
  useRuntimeConfig: () => ({ public: { appName: "Flawtrail", origin: "https://flawtrail.nordlys-energi.example", version: "1.0.0", sourceUrl: "" } }),
});
