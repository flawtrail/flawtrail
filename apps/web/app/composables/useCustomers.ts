import type { SelectOption } from "@flawtrail/ui";
import type { RouteLocationNormalized } from "vue-router";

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

// The pages about customers are seen in two places: from the main menu by everybody who works
// for some, and in Settings, with its menu beside them, by those who manage them. They are the
// same files (nuxt.config.ts), and whoever came in on one side stays there.
const IN_SETTINGS = "/settings/customers";

/** Where the list is, on the side somebody is on. */
export const useCustomersAt = () => (useRoute().path.startsWith(IN_SETTINGS) ? IN_SETTINGS : "/customers");

/** Before those pages: nobody who works at a customer sees them, and who doesn't manage customers has nothing to look for in Settings. */
export function customersGate(to: RouteLocationNormalized) {
  const { user, me } = useMe();
  if (user.value?.outside) return navigateTo("/");
  if (to.path.startsWith(IN_SETTINGS) && !me.value?.customers?.manage) return navigateTo(to.fullPath.slice("/settings".length), { replace: true });
}
