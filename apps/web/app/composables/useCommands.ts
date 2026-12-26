import type { CommandItem } from "@flawtrail/ui";

// Contextual commands for the palette (Ctrl+K). A page registers its own
// while mounted; the global set lives in the layout.
const registry = new Map<symbol, () => CommandItem[]>();
const version = ref(0);

export function useCommandSource(source: () => CommandItem[]) {
  const key = Symbol("commands");
  onMounted(() => {
    registry.set(key, source);
    version.value++;
  });
  onBeforeUnmount(() => {
    registry.delete(key);
    version.value++;
  });
}

export function allCommands(): CommandItem[] {
  void version.value;
  return [...registry.values()].flatMap((f) => f());
}

export function usePalette() {
  const open = useState("palette-open", () => false);
  return { open, show: () => (open.value = true) };
}
