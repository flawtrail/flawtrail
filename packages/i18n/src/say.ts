import { localeOf, SOURCE, text, type TextKey, type Values } from "./index.ts";

// For packages that several apps use, such as the kit of controls. They ask here for
// their texts, and an app says in which language: the website and Storybook say
// nothing, and get English.

interface App {
  say: (key: TextKey, values?: Values) => string;
  /** How dates and numbers are written: "nb-NO". */
  locale: () => string;
}
let app: App = { say: (key, values) => text(SOURCE, key, values), locale: () => localeOf(SOURCE) };

export function sayWith(from: App): void {
  app = from;
}
export const $t: App["say"] = (key, values) => app.say(key, values);
export const locale = (): string => app.locale();
