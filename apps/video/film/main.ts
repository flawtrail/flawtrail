import "@fontsource-variable/inter";
import "@fontsource-variable/jetbrains-mono";
import "@fontsource-variable/manrope";
import "./film.css";
import { computed, createApp, h, nextTick, ref, shallowRef, useId } from "vue";
import Film from "./Film.vue";
import type { PictureName } from "./pictures";
import Social from "./Social.vue";

/** The film, or one of the pictures. */
export type Show = "film" | PictureName;

// The land is a component of the app, where Nuxt adds these names.
Object.assign(globalThis, { computed, useId, useBrand: () => ({ brand: ref({ accent: "" }) }) });

/** Puts it in an element. `draw` shows one frame, and is done when it can be photographed. */
export async function mount(el: HTMLElement, show: Show) {
  const frame = shallowRef(0);
  const film = shallowRef<InstanceType<typeof Film> | null>(null);
  const app = createApp({ render: () => (show === "film" ? h(Film, { ref: film, frame: frame.value }) : h(Social, { name: show })) });
  app.config.errorHandler = (e) => { throw e; };
  app.mount(el);
  await film.value?.prepare();
  await document.fonts.ready;
  const draw = async (n: number) => {
    frame.value = n;
    await nextTick();
    await film.value?.paint();
  };
  return { draw, unmount: () => app.unmount() };
}
