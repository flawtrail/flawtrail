import type { InjectionKey, Ref } from "vue";
import type { CleanUp, LockState, LockedContents, PdfPasswordMode, SeverityCounts } from "@flawtrail/core";
import type { Party } from "~/utils/parties";

// The engagement a workspace page belongs to. The shell (pages/engagements/[id].vue)
// loads it once and provides it; every tab reads it with useEngagement() and
// calls refresh() after changing something the header shows.

export interface EngagementDetail {
  id: string;
  code: string;
  title: string;
  type: string;
  status: string;
  statusLabel: string;
  summary: string;
  subtitle: string;
  versionLabel: string;
  label: string;
  language: string;
  fields: Record<string, unknown>;
  aiExcluded: boolean;
  pluginsExcluded: boolean;
  /** Whether its PDFs have a password, and who decided that. */
  pdf: { mode: PdfPasswordMode; protected: boolean };
  startDate: string | null;
  endDate: string | null;
  deliveredAt: string | null;
  closedAt: string | null;
  createdAt: string;
  updatedAt: string;
  vendor: { id: string; name: string } | null;
  /** Who it is for; null: the organisation itself, or this person works there. */
  customer: { id: string; key: string; name: string } | null;
  theme: { id: string; name: string } | null;
  team: { id: string; name: string; title: string; kind: string; vendor: string | null; role: string }[];
  systems: { id: string; key: string; name: string; criticality: string; owners: Party[] }[];
  scope: { id: string; kind: string; value: string; notes: string; inScope: boolean; system: { id: string; key: string; name: string } | null; order: number }[];
  reports: { id: string; number: number; kind: string; versionLabel: string; note: string; createdAt: string; hasPdf: boolean; author: string }[];
  checklists: { id: string; name: string; total: number; done: number; failed: number }[];
  counts: { notes: number; imports: number; attackPaths: number };
  findings: { severity: SeverityCounts; total: number; triage: number; inReview: number; draft: number; ready: number; noSystem: number; open: number; overdue: number };
  /** Locked away, open for reading or on its way. `away`: nothing in it can be read now. */
  lock: {
    state: LockState;
    away: boolean;
    canLock: boolean;
    canUnlock: boolean;
    at: string | null;
    by: { id: string; name: string } | null;
    reason: string;
    readUntil: string | null;
    error: string;
    contents: LockedContents | null;
    bytes: number;
  };
  /** What is deleted of it after a time. Null when nothing ever was, is or will be. */
  cleanUp: {
    next: { what: CleanUp[]; dueAt: string; announced: boolean; waits: string } | null;
    done: { what: string[]; at: string } | null;
    keepUntil: string | null;
    keepReason: string;
    canKeep: boolean;
  } | null;
  access: { view: "full" | "released"; role: string | null; canWrite: boolean; canReview: boolean; canManage: boolean; canDeliver: boolean; canShare: boolean; canImport: boolean };
}

export interface EngagementContext {
  engagement: Ref<EngagementDetail | null>;
  refresh: () => Promise<void>;
}

export const ENGAGEMENT_KEY: InjectionKey<EngagementContext> = Symbol("engagement");

export function useEngagement() {
  const ctx = inject(ENGAGEMENT_KEY, null);
  if (!ctx) throw new Error("useEngagement() outside an engagement workspace");
  // Pages render inside the shell only once it has loaded.
  const engagement = computed(() => ctx.engagement.value!);
  return { engagement, refresh: ctx.refresh };
}
