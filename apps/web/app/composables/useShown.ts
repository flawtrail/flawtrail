const FIRST = 50;
const STEP = 100;
/** What the server gives at most. */
const MOST = 1000;

/**
 * How much of a long list is on the page: the first 50, then 100 more each time.
 * `query` belongs in the page's address, so coming back shows as much as before.
 */
export function useShown() {
  const n = Number(useRoute().query.show);
  const shown = ref(Number.isInteger(n) && n > FIRST ? Math.min(n, MOST) : FIRST);
  return {
    shown,
    more: () => (shown.value = shown.value === FIRST ? STEP : Math.min(MOST, shown.value + STEP)),
    reset: () => (shown.value = FIRST),
    query: computed((): Record<string, string> => (shown.value > FIRST ? { show: String(shown.value) } : {})),
  };
}
