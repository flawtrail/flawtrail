import type { SelectOption } from "@flawtrail/ui";

/**
 * Customers, as far as this person has to do with them. Most organisations test
 * only what is their own, and then nothing here shows up anywhere.
 */
export function useCustomers() {
  const { me } = useMe();
  const { data: ws } = useWorkspace();
  const mine = computed(() => me.value?.customers ?? { any: false, several: false, manage: false, everyone: true });
  const list = computed(() => ws.value?.customers ?? []);
  const ownName = computed(() => me.value?.org?.name ?? "Your organisation");
  /** Who something can be for. */
  const choices = computed<SelectOption[]>(() => [
    ...(mine.value.everyone ? [{ value: OWN_CUSTOMER, label: ownName.value, description: "Your own organisation", icon: "house" }] : []),
    ...list.value.map((c) => ({ value: c.id, label: c.name, description: c.key, icon: "building-2" })),
  ]);
  return {
    any: computed(() => mine.value.any),
    /** There is something to filter by. */
    several: computed(() => mine.value.several),
    manage: computed(() => mine.value.manage),
    list,
    ownName,
    choices,
    /** What a new thing is for until somebody says otherwise. */
    start: computed(() => (mine.value.everyone ? OWN_CUSTOMER : list.value.length === 1 ? list.value[0]!.id : "")),
  };
}
