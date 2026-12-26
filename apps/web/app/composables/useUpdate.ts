import type { UpdateChannel } from "@flawtrail/core";

export interface UpdateStatus {
  version: string;
  possible: boolean;
  enabled: boolean;
  channel: UpdateChannel;
  checkedAt: string | null;
  error: string;
  newer: { version: string; url: string; published: string | null; security: boolean; trial: "" | "beta" | "alpha" } | null;
}

/** Whether a newer version is out, for administrators. Never holds up the page: the server may have to ask first. */
export function useUpdate() {
  const { can } = useMe();
  return useFetch<UpdateStatus>("/api/settings/update", { key: "update", lazy: true, server: false, immediate: can("settings.manage") });
}
