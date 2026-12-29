import { inject, provide, type InjectionKey } from "vue";
import type { Request, Source } from "../../src/inspection";

/** What the parts of the inspector can do. It differs between the kit's own page and an editor. */
export interface Actions {
  ask: (r: Request) => void;
  /** Goes to a line in an editor. A browser can't. */
  open?: (source: Source) => void;
}
const ACTIONS: InjectionKey<Actions> = Symbol("actions");
export const provideActions = (actions: Actions): void => provide(ACTIONS, actions);
export const useActions = (): Actions => inject(ACTIONS)!;

export const TABS = [
  { label: "Layout", value: "layout" },
  { label: "Styles", value: "styles" },
  { label: "Data", value: "data" },
] as const;
export type Tab = (typeof TABS)[number]["value"];
