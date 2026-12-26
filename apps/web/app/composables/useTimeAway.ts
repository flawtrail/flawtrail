/**
 * When people are on holiday, at a conference or in training: who can add their
 * own, and the window for it (TimeAwayDialog.vue). The menu, the search, one's
 * own profile and plugins open that.
 */
export function useTimeAway() {
  const { me, can } = useMe();
  const on = computed(() => !!me.value?.timeAway);
  // Nobody books a system owner for a test, and everybody shares a demo. While
  // it is off, only whoever can turn it on has something to do there.
  const offered = computed(() => can("findings.write") && !me.value?.demo && (on.value || can("settings.manage")));
  const open = useState("time-away-open", () => false);
  /** Goes up with every change, for what shows it elsewhere on the page. */
  const changes = useState("time-away-changes", () => 0);

  /** Opens the window. Resolves when it closes, with whether something changed. */
  async function show(): Promise<boolean> {
    const before = changes.value;
    open.value = true;
    await new Promise<void>((closed) => watch(open, () => closed(), { once: true }));
    return changes.value !== before;
  }
  return { on, offered, open, changes, show };
}
