import { namesKnown, type SpellingIssue } from "@flawtrail/core";
import type { SpellingEnv } from "@flawtrail/editor";
import { toast, type MenuEntry } from "@flawtrail/ui";
import { useLocalStorage } from "@vueuse/core";

const MAX_IGNORED = 1000;

/**
 * Spelling and grammar checks in the editors: `env` for provideEditorEnv and
 * the entry that turns them on and off. The switch and the ignored words stay
 * in this browser, separately for each person who signs in here. `names`: those
 * the text is about (the customer, the systems, the team), which aren't mistakes.
 */
export function useSpelling(names: () => string[] = () => []) {
  const { me, user } = useMe();
  const saved = useLocalStorage(`flawtrail-spelling:${user.value?.id ?? ""}`, { on: true, ignored: [] as string[] }, { mergeDefaults: true });
  const languages = computed(() => me.value?.spelling?.languages ?? []);
  const on = computed(() => saved.value.on);

  function ignore(key: string) {
    const before = saved.value.ignored;
    saved.value = { ...saved.value, ignored: [...before, key].slice(-MAX_IGNORED) };
    toast.info("This word is now ignored in this browser.", {
      id: "spelling-ignored",
      duration: Infinity,
      action: { label: "Undo", onClick: () => (saved.value = { ...saved.value, ignored: saved.value.ignored.filter((k) => k !== key) }) },
    });
  }

  const env: SpellingEnv = {
    languages,
    on,
    check: async (text, language, signal) => {
      const { issues } = await $fetch<{ issues: SpellingIssue[] }>("/api/spelling", { method: "POST", body: { text, language }, signal, retry: 0 });
      const known = namesKnown(names());
      return issues.filter((i) => i.kind !== "spelling" || !known(text.slice(i.offset, i.offset + i.length)));
    },
    ignored: computed(() => new Set(saved.value.ignored)),
    ignore,
  };

  /** For the menu of a page with editors. Empty when the server has no checker. */
  function menuEntries(language: string): MenuEntry[] {
    if (!languages.value.length) return [];
    if (!languages.value.includes(language)) return [{ label: "Check spelling", icon: "spell-check", description: "Uses your browser's spell checker", disabled: true }];
    return [{ label: "Check spelling", icon: "spell-check", checked: on.value, onSelect: () => (saved.value = { ...saved.value, on: !on.value }) }];
  }

  return { env, menuEntries };
}
