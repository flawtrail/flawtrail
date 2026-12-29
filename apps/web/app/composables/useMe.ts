import { hasPermission, type Display, type Permission } from "@flawtrail/core";
import type { SessionLeft } from "~/utils/session-end";

export interface Me {
  user: { id: string; email: string; name: string; title: string; kind: "human" | "agent"; vendorId: string | null; roleKey: string; roleName: string; permissions: string[]; /** They work at a customer. */ outside?: boolean } | null;
  /** How long they stay signed in, from when this was asked. */
  session?: SessionLeft | null;
  /** Signed in with a one-time password: they choose their own before anything else. `first`: the first administrator, who also gives a name and address. */
  newPassword?: { email: string; first: boolean };
  /** They gave the right password. Left to do: give a code, or set up the second step their organisation asks for. */
  secondStep?: "code" | "setup";
  /** What Flawtrail is in for them. */
  language?: string;
  /** This is a demo: everybody shares it, files can't be uploaded, and it resets at that time. */
  demo?: { resets: string } | null;
  org?: { name: string; defaultLanguage: string };
  /** Customers: whether there are any they work for, whether this person has more than one to choose between, whether they may add and move, and whether they work for all. */
  customers?: { any: boolean; several: boolean; manage: boolean; everyone: boolean } | null;
  /** How this person wants to see it: text size, spacing and contrast. */
  display?: Display;
  /** People here can add when they are away. */
  timeAway?: boolean;
  /** Whether they can ask for a test, and whether they decide about those others ask for. */
  asking?: { may: boolean; decides: boolean };
  ai?: { enabled: boolean; notice: string; blockedLabels: string[] };
  /** What a report can be written in. */
  reportLanguages?: string[];
  /** Languages the server can check spelling in; empty when that isn't set up or not for this person. */
  spelling?: { languages: string[] };
}

export function useMe() {
  const me = useState<Me | null>("me", () => null);
  const user = computed(() => me.value?.user ?? null);
  const can = (p: Permission) => hasPermission(user.value?.permissions, p);
  /** Testers, leads and consultants: people who write findings. */
  const isTester = computed(() => can("findings.write"));
  /** System owners: people who fix what was found. */
  const isOwner = computed(() => can("remediation.manage") && !can("findings.write"));
  async function refresh() {
    const headers = import.meta.server ? useRequestHeaders(["cookie"]) : undefined;
    me.value = await $fetch<Me>("/api/auth/me", { headers }).catch(() => (me.value?.user ? me.value : { user: null }));
    return me.value;
  }
  /** On to where somebody was going, once they are signed in. The sign-in page is in the language of the browser: when theirs is another, the page is loaded again. */
  async function goOn(path: string) {
    const { language } = (await refresh()) ?? {};
    await navigateTo(path, { external: !!language && language !== appLanguage() });
  }
  async function signOut() {
    await $fetch("/api/auth/logout", { method: "POST" }).catch(() => {});
    me.value = null;
    await navigateTo("/login");
  }
  /** They work at a customer: what they see is what was delivered to it. */
  const atCustomer = computed(() => !!user.value?.outside);
  return { me, user, can, isTester, isOwner, atCustomer, refresh, goOn, signOut };
}
