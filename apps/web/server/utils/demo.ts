import { demoState, type DemoState } from "@flawtrail/db";

// What visitors of a demo can do (middleware/03.demo.ts). They come in without a
// password, so the server says no to everything that isn't in this list.

/** Files in server/api that change something: one engagement, its findings, what people say about them, and the plugins that are there. */
export const DEMO_CAN = [
  "demo/enter.post",
  "auth/logout.post",
  "auth/session.post",
  "collab.post",
  "spelling.post",
  "attack-paths/[id].delete",
  "attack-paths/[id].put",
  "checklist-items/[id].patch",
  "comments/[id]/index.delete",
  "comments/[id]/index.patch",
  "comments/[id]/share.post",
  "engagements/index.post",
  "engagements/[id]/index.patch",
  "engagements/[id]/attack-paths/index.post",
  "engagements/[id]/attack-paths/order.post",
  "engagements/[id]/attack-paths/report.post",
  "engagements/[id]/checklists/index.post",
  "engagements/[id]/deliver.post",
  "engagements/[id]/exports.post",
  "engagements/[id]/findings/index.post",
  "engagements/[id]/inventory/give.post",
  "engagements/[id]/inventory/index.patch",
  "engagements/[id]/inventory/index.post",
  "engagements/[id]/letter.post",
  "engagements/[id]/log/index.post",
  "engagements/[id]/notes/index.post",
  "engagements/[id]/report/file.post",
  "engagements/[id]/scope.put",
  "engagements/[id]/sections/index.post",
  "engagements/[id]/sections/order.post",
  "engagements/[id]/status.post",
  "engagements/[id]/systems.put",
  "engagements/[id]/team.put",
  "engagements/[id]/threads/index.post",
  "evidence/[id].delete",
  "evidence/[id].patch",
  "findings/[id]/index.patch",
  "findings/[id]/assets/index.post",
  "findings/[id]/assets/several.post",
  "findings/[id]/assets/[link].delete",
  "findings/[id]/assets/[link].patch",
  "findings/[id]/evidence/index.post",
  "findings/[id]/false-positive.post",
  "findings/[id]/inventory/index.post",
  "findings/[id]/merge.post",
  "findings/[id]/remediation.post",
  "findings/[id]/retests/index.post",
  "findings/[id]/reuse.post",
  "findings/[id]/risk.delete",
  "findings/[id]/risk.post",
  "findings/[id]/threads/index.post",
  "findings/[id]/transition.post",
  "findings/[id]/versions/[n]/restore.post",
  "inbox/index.post",
  "inbox/[id]/accept.post",
  "inbox/[id]/dismiss.post",
  "inbox/[id]/restore.post",
  "inventory/assets/index.post",
  "inventory/assets/[id]/index.patch",
  "inventory/assets/[id]/facts.post",
  "inventory/assets/[id]/merge/index.post",
  "inventory/assets/[id]/notes.post",
  "inventory/assets/[id]/observations.post",
  "inventory/assets/[id]/relationships.post",
  "inventory/assets/[id]/separate.post",
  "inventory/export/index.post",
  "inventory/merges/[id]/undo.post",
  "inventory/notes/[id].delete",
  "inventory/notes/[id].put",
  "inventory/review/decide.post",
  "inventory/state.post",
  "inventory/tags.post",
  "inventory/views/index.post",
  "inventory/views/[id].delete",
  "inventory/views/[id].patch",
  "log/[id].delete",
  "log/[id].patch",
  "notes/[id].delete",
  "notes/[id].patch",
  "plugins/[id]/run.post",
  "plugins/[id]/views/[view]/file.post",
  "requests/[id]/approve.post",
  "requests/[id]/refuse.post",
  "retests/[id]/index.delete",
  "retests/[id]/result.post",
  "sections/[id].delete",
  "sections/[id].patch",
  "sections/[id]/read.post",
  "sections/[id]/versions/[n]/restore.post",
  "test-requests/index.post",
  "test-requests/[id]/index.delete",
  "test-requests/[id]/index.put",
  "test-requests/[id]/decline.post",
  "test-requests/[id]/message.post",
  "test-requests/[id]/plan.post",
  "test-requests/[id]/withdraw.post",
  "threads/[id]/comments.post",
  "threads/[id]/index.delete",
  "threads/[id]/index.patch",
] as const;

/** These make a file, which takes some seconds. */
const HEAVY: readonly string[] = ["engagements/[id]/deliver.post", "engagements/[id]/exports.post", "engagements/[id]/letter.post", "engagements/[id]/report/file.post"];

const ROUTES = DEMO_CAN.map((file) => {
  const [, path, method] = /^(.+?)(?:\/index)?\.(\w+)$/.exec(file)!;
  return { method: method!.toUpperCase(), path: new RegExp(`^/api/${path!.replace(/\[\w+\]/g, "[^/]+")}/?$`), heavy: HEAVY.includes(file) };
});

/** What a request that changes something may do, or null when a demo doesn't do that. */
export const demoRoute = (method: string, path: string): { heavy: boolean } | null => ROUTES.find((r) => r.method === method && r.path.test(path)) ?? null;

let known: { state: DemoState; at: number } | null = null;

/** Whether visitors can come in. While it is filled again, asked every second. */
export async function demoIs(): Promise<DemoState> {
  if (!known || Date.now() - known.at > (known.state === "ready" ? 5000 : 1000)) known = { state: await demoState(db), at: Date.now() };
  return known.state;
}
