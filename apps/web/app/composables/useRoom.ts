import { toast } from "@flawtrail/ui";
import { useEventListener } from "@vueuse/core";
import { onBeforeUnmount, onMounted, shallowRef, watch, type Ref } from "vue";

/**
 * A live editing room for the page's lifetime (client only): finding:<id> or
 * report:<engagementId>. Editors bind to `provider.doc` with a field name.
 * `onChanged` runs when someone else changed what the document doesn't hold.
 * Leaving asks first when the last changes are only on this page.
 */
export function useRoom(room: Ref<string | null>, onChanged?: () => void) {
  const provider = shallowRef<CollabProvider | null>(null);
  const { user } = useMe();

  let turn = 0;
  async function open(name: string | null) {
    const mine = ++turn;
    provider.value?.destroy();
    provider.value = null;
    if (!name || !user.value) return;
    const part = await loadPart(() => import("~/live/room"));
    // Somebody may have left, or gone to another one, in the meantime.
    if (!part || mine !== turn || !user.value) return;
    const p = new part.CollabProvider(name, { id: user.value.id, name: user.value.name, color: colorFor(user.value.id) });
    p.onChanged = onChanged ?? null;
    p.connect();
    provider.value = p;
  }
  onMounted(() => open(room.value));
  watch(room, (r, old) => r !== old && open(r));
  onBeforeUnmount(() => open(null));

  let anyway = false;
  function mayLeave(to: { fullPath: string; path: string }, from: { path: string }) {
    if (anyway || to.path === from.path || !provider.value?.unsaved.value) return true;
    toast.warning("Your latest changes aren't saved", {
      id: "unsaved-text",
      description: "They will be lost if you leave this page.",
      action: { label: "Leave without saving", onClick: () => ((anyway = true), void navigateTo(to.fullPath)) },
    });
    return false;
  }
  onBeforeRouteLeave(mayLeave);
  onBeforeRouteUpdate(mayLeave);
  useEventListener(import.meta.client ? window : null, "beforeunload", (e: BeforeUnloadEvent) => {
    if (provider.value?.unsaved.value) e.preventDefault();
  });
  return provider;
}
