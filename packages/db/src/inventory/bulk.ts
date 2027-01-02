// Changing a great many assets at once. The worker leads and the web app does it, a part at a time: only the web app
// knows what somebody sees, and what the filters of a list mean.

export const BULK_JOB = "inventory-bulk";
/** So many are changed at once, while somebody waits. More are for the worker, and it takes as many at a time. */
export const BULK_AT_ONCE = 2000;

export type BulkChange = { add: string[]; remove: string[] } | { state: "active" | "retired" | "archived" };
/** What stands in the job. */
export interface BulkJob {
  customerId: string | null;
  /** The filters of the list, as they came. */
  filters: object;
  change: BulkChange;
  /** How many there were to change when somebody asked. */
  total: number;
}
/** How far it is, in Job.result. */
export interface BulkProgress {
  done: number;
  /** The last one that was changed. They go in the order of their ids. */
  last: string;
  /** Somebody stopped it, or they may not change this inventory any more. */
  ended?: "stopped" | "refused";
}
