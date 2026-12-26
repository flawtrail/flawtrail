/**
 * False until the page is there and has nothing else to do. For windows that
 * people open later: their code then never holds up the page, and has usually
 * arrived when someone asks for it.
 */
export function useAfterLoad() {
  const loaded = ref(false);
  onNuxtReady(() => (loaded.value = true));
  return loaded;
}
