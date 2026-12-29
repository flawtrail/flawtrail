/**
 * Whether a letter alone does something, such as J for the next in a list. Somebody who
 * speaks to their computer, or hits keys by accident, turns it off on that device.
 */
export function useSingleKeys() {
  // Only there when somebody turned it off.
  const kept = useCookie<"off" | null>("sk-single-keys", { sameSite: "lax", maxAge: 400 * 24 * 3600 });
  const on = useState("single-keys", () => kept.value !== "off");
  return computed({ get: () => on.value, set: (v: boolean) => { on.value = v; kept.value = v ? null : "off"; } });
}
