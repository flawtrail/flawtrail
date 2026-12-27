import { AI_ACTIONS, type AiAction } from "@flawtrail/core";
import { languageInEnglish } from "@flawtrail/i18n";

export const aiLabel = (action: AiAction, to?: string): string => (action === "translate" && to ? `Translate to ${languageInEnglish(to)}` : AI_ACTIONS[action].label);

/** What a menu offers for an action. Translating is there once for every other language a report can be in. */
export function aiChoices(action: AiAction, language = "en", languages: string[] = []): { action: AiAction; to?: string; label: string; icon: string; hint: string }[] {
  const { icon, hint } = AI_ACTIONS[action];
  const into = action === "translate" ? languages.filter((l) => l !== language) : [undefined];
  return into.map((to) => ({ action, to, label: aiLabel(action, to), icon, hint }));
}
