/**
 * Whether a letter alone does something, such as J for the next in a list. Somebody who
 * speaks to their computer, or hits keys by accident, turns it off on that device.
 */
export function useSingleKeys() {
  const kept = useCookie<"on" | "off">("sk-single-keys", { default: () => "on", sameSite: "lax", maxAge: 400 * 24 * 3600 });
  const on = useState("single-keys", () => kept.value !== "off");
  return computed({ get: () => on.value, set: (v: boolean) => { on.value = v; kept.value = v ? "on" : "off"; } });
}
