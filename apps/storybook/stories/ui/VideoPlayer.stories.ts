import type { Meta } from "@storybook/vue3-vite";
import { show } from "../show";

const meta: Meta = { title: "UI/Video player" };
export default meta;

const film = {
  src: "/film/film.mp4",
  poster: "/film/film.webp",
  chapters: [
    { at: 3.4, title: "Agents and people, side by side", text: "The agent tests the API while Aisha goes through triage." },
    { at: 15.6, title: "Then they write it up together", text: "Aisha and Lars type at once, and the agent adds its proof." },
    { at: 31.2, title: "Plugins connect what you already use", text: "You see what each one may do before you allow it." },
    { at: 47, title: "A tester tries it again", text: "The dot turns green when the fix holds." },
  ],
  dot: (s: number) => (s < 40 ? "var(--sk-mark-found)" : s < 51 ? "var(--sk-mark-fixing)" : "var(--sk-mark-fixed)"),
};

/**
 * Space or K plays, the arrows go five seconds and change the volume, M turns the sound
 * off and F fills the screen. The line is cut into the chapters, and the dot on it can
 * change its colour along the way.
 */
export const VideoPlayer = show(`<VideoPlayer class="max-w-4xl" :src="src" :poster="poster" label="The product film" :duration="59" :chapters="chapters" :dot="dot" />`, () => film);

/** In little room, the chapter is written below. */
export const OnAPhone = show(`<VideoPlayer class="w-88" :src="src" :poster="poster" label="The product film" :duration="59" :chapters="chapters" :dot="dot" />`, () => film);

/** What is written on it comes from the page, when that is in another language. */
export const InNorwegian = show(`<VideoPlayer class="max-w-2xl" :src="src" :poster="poster" label="Produktfilmen" :duration="59" :words="words" />`, () => ({
  ...film,
  words: { play: "Spill av", pause: "Pause", again: "Spill av på nytt", time: "Tid", of: "av", soundOff: "Slå av lyden", soundOn: "Slå på lyden", volume: "Lydstyrke", full: "Fullskjerm", leaveFull: "Avslutt fullskjerm", broken: "Denne nettleseren kan ikke spille av filmen.", file: "Åpne filen" },
}));

/** Without chapters, and with a file that isn't there. */
export const Broken = show(`<VideoPlayer class="max-w-2xl" src="/film/nothing.mp4" label="A film that is missing" :duration="12" />`);
