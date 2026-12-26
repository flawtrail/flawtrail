/**
 * What a plugin has to show. It is asked for in the browser, once the page is
 * there, so a slow plugin holds nothing up. Only the last answer counts.
 */
export function usePluginAnswer<T>(ask: () => Promise<T>, answer: Ref<T | undefined>) {
  const error = ref("");
  const loading = ref(false);
  let asked = 0;
  async function load() {
    const mine = ++asked;
    loading.value = true;
    try {
      const shown = await ask();
      if (mine !== asked) return;
      answer.value = shown;
      error.value = "";
    } catch (e) {
      if (mine === asked) error.value = errorMessage(e);
    } finally {
      if (mine === asked) loading.value = false;
    }
  }
  return { error, loading, load };
}
