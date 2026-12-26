import type { InjectionKey } from "vue";

/** Provided by whatever shows a part of the app (components/NuxtLink.vue). */
export const EXHIBIT: InjectionKey<boolean> = Symbol("exhibit");
