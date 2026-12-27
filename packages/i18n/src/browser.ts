import { addTexts, hasTexts, SOURCE, type Texts } from "./index.ts";

// What a browser has of the texts: those of one language, and only the areas that
// what is on the screen uses. vite.ts adds a call of needTexts to every file with
// texts in it, so an area is fetched together with the code that shows it.

export type Load = (language: string, area: string) => Promise<Texts>;

let language = SOURCE;
let load: Load | null = null;
let arrived = () => {};
const needed = new Set<string>();
const waiting = new Map<string, Promise<void>>();

function fetchArea(area: string): void {
  if (!load || waiting.has(area) || hasTexts(language, area)) return;
  waiting.set(
    area,
    load(language, area)
      .then((texts) => {
        // English comes filled in where a translation is missing, so one file is enough.
        addTexts(language, area, texts);
        arrived();
      })
      .finally(() => waiting.delete(area)),
  );
}

export function needTexts(...areas: string[]): void {
  for (const area of areas) {
    needed.add(area);
    fetchArea(area);
  }
}

/** Which language it is, and where the texts come from. `then` hears of every area that arrives. */
export function startTexts(given: string, from: Load, then: () => void): void {
  language = given;
  load = from;
  arrived = then;
  needTexts(...needed);
}

/** Waits for everything that was asked for. */
export async function textsReady(): Promise<void> {
  while (waiting.size) await Promise.all(waiting.values());
}
