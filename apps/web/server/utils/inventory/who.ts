import type { Who } from "@flawtrail/core/inventory";
import type { OwnerOf } from "./list";

/** Finds the people and groups in values of fields, so that a page says their names. */
export async function whoIn(values: readonly unknown[]): Promise<(w: Who) => OwnerOf> {
  const all = values.flatMap((v) => (Array.isArray(v) ? v : [v])).filter((v): v is Record<string, string> => !!v && typeof v === "object");
  const ids = (key: "user" | "group") => [...new Set(all.flatMap((w) => (typeof w[key] === "string" ? [w[key]] : [])))];
  const [users, groups] = await Promise.all([db.User.where((u) => u.id.in(ids("user"))).select("id", "name").all(), db.Group.where((g) => g.id.in(ids("group"))).select("id", "name").all()]);
  return (w) => {
    if ("user" in w) return { id: w.user, name: users.find((u) => u.id === w.user)?.name ?? "", kind: "human" };
    if ("group" in w) return { id: w.group, name: groups.find((g) => g.id === w.group)?.name ?? "", kind: "group" };
    return { id: "", name: w.name, kind: "" };
  };
}
