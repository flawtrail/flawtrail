import { createHash } from "node:crypto";
import * as Y from "yjs";
import { documentHash, fragmentToJson, normalizeDocument, writeJsonToFragment } from "@flawtrail/editor/collab";
import { NARRATIVE_KEYS, isAway, type DocNode } from "@flawtrail/core";
import { todoWordsNow, type Prisma } from "@flawtrail/db";
import type { ActivityInput } from "./activity";

// Where the live texts (utils/collab.ts) are kept: the JSON of each field or section,
// which is what everything else reads, and the Yjs state, which knows how it came about.
//
// Several servers can have the same text open and save it at the same moment. So whoever
// saves locks the row first, and puts what is there together with what they have.

/** An automatic finding version is kept when the newest one is older than this. */
const AUTO_VERSION_MS = 60 * 60_000;
/** One "edited" audit entry per person and room per this window. */
const EDIT_ACTIVITY_MS = 15 * 60_000;

export type RoomKind = "finding" | "report";

export function parseRoom(room: string): { kind: RoomKind; id: string } | null {
  const m = /^(finding|report):([a-z0-9]{8,64})$/.exec(room);
  return m ? { kind: m[1] as RoomKind, id: m[2]! } : null;
}

export type Fragments = Record<string, DocNode>;

export interface Stored {
  state: Uint8Array | null;
  fragments: Fragments;
}

export interface Change {
  state: Uint8Array<ArrayBuffer>;
  /** The fragments whose JSON has to be written, and all of them. */
  changed: Fragments;
  all: Fragments;
  /** Who edited which fragments. The last one was last. */
  editors: [userId: string, fragments: string[]][];
  /** Somebody else says who it was, and keeps the versions (Edit). */
  byEdit?: boolean;
}

/** A row that nobody else can write until the transaction ends. */
export interface Row {
  readonly tx: Prisma.TransactionClient;
  /** Differs as soon as anything in it does. Knowing it takes no fetching of the text. */
  print: string;
  read(): Promise<Stored>;
  /** Returns the print it has now. */
  write(c: Change): Promise<string>;
}

/**
 * A change from outside the editors, made while nobody else can write or decide about the
 * row. What throws in here leaves everything as it was, and nobody has seen any of it.
 */
export interface Edit<T> {
  /** Everything that was written until now, saved. Returns the fragments that become something else. */
  change(tx: Prisma.TransactionClient, now: Fragments): Promise<Fragments>;
  /** When that is saved too. */
  done(tx: Prisma.TransactionClient): Promise<T>;
}

export interface Store {
  /** Null: it was deleted, or locked away. */
  locked<T>(work: (row: Row | null) => Promise<T>): Promise<T>;
}

/** The same for two documents exactly when they hold the same edits. */
export const digestOf = (doc: Y.Doc): string => createHash("sha256").update(Y.encodeSnapshot(Y.snapshot(doc))).digest("base64");

export const textIn = (doc: Y.Doc, names: Iterable<string>): Fragments => Object.fromEntries([...names].map((n) => [n, fragmentToJson(doc.getXmlFragment(n))]));

export interface Together {
  doc: Y.Doc;
  all: Fragments;
  changed: Fragments;
  /** Whether the database has less than this. */
  grew: boolean;
  /** Whether some of it was taken from the JSON, and is in no document yet but this one. */
  seeded: boolean;
}

/**
 * What the database has and what an open room has, as one document. Where the JSON isn't
 * what the state in the database says, it was changed behind the rooms' back (an API
 * write, a new section, or there never was a state): it wins, except over fragments
 * that somebody is writing in.
 */
export function together(stored: Stored, room: Uint8Array, touched: ReadonlySet<string>): Together {
  const doc = new Y.Doc();
  if (stored.state?.length) Y.applyUpdate(doc, stored.state);
  const before = digestOf(doc);
  const hashes = new Map(Object.entries(stored.fragments).map(([name, json]) => [name, documentHash(json)]));
  const differs = (name: string) => documentHash(fragmentToJson(doc.getXmlFragment(name))) !== hashes.get(name);
  const behind = [...hashes.keys()].filter((name) => (!stored.state?.length || differs(name)) && !touched.has(name));
  Y.applyUpdate(doc, room);
  const seeds = behind.filter(differs);
  for (const name of seeds) writeJsonToFragment(doc.getXmlFragment(name), stored.fragments[name]!, "seed");
  const all = textIn(doc, hashes.keys());
  const changed = Object.fromEntries(Object.entries(all).filter(([name, json]) => documentHash(json) !== hashes.get(name)));
  return { doc, all, changed, grew: !stored.state?.length || digestOf(doc) !== before, seeded: seeds.length > 0 };
}

/** The rest of the work happens in one transaction, and what it did is recorded after. */
async function inTransaction<T>(work: (tx: Prisma.TransactionClient, record: (a: ActivityInput) => void) => Promise<T>): Promise<T> {
  const done: ActivityInput[] = [];
  const result = await prisma.$transaction((tx) => work(tx, (a) => done.push(a)), { maxWait: 10_000, timeout: 60_000 });
  for (const a of done) await recordActivity(null, a);
  return result;
}

function findingStore(id: string): Store {
  return {
    locked: (work) =>
      inTransaction(async (tx, record) => {
        const print = async () => {
          const [row] = await tx.$queryRaw<{ print: string }[]>`
            SELECT encode(sha256(coalesce("yjsState", '') || convert_to(concat("description", '|', "impact", '|', "steps", '|', "recommendation"), 'UTF8')), 'hex') AS "print"
            FROM "Finding" WHERE "id" = ${id} FOR NO KEY UPDATE`;
          return row?.print;
        };
        const first = await print();
        if (first === undefined) return work(null);
        return work({
          tx,
          print: first,
          async read() {
            const f = await tx.finding.findUniqueOrThrow({ where: { id }, select: { yjsState: true, description: true, impact: true, steps: true, recommendation: true } });
            return { state: f.yjsState, fragments: Object.fromEntries(NARRATIVE_KEYS.map((k) => [k, normalizeDocument(f[k])])) };
          },
          async write({ state, changed, all, editors, byEdit }) {
            const written = Object.keys(changed).length > 0;
            const last = editors.at(-1)?.[0];
            const versions = (written || !!last) && !byEdit;
            if (versions) await keepFirst(tx, id);
            const f = await tx.finding.update({
              where: { id },
              data: {
                yjsState: state,
                ...(written && { ...(changed as object), ...narrativeFacts(all, await todoWordsNow(tx)) }),
                ...((written || last) && { lastEditedAt: new Date() }),
                ...(last && { lastEditedById: last }),
              },
              select: { engagementId: true, systemId: true, number: true, title: true, versions: { orderBy: { number: "desc" }, take: 1, select: { createdAt: true } } },
            });
            for (const [actor, fields] of editors) {
              if (!(await onceIn(tx, `edited:finding:${id}:${actor}`, EDIT_ACTIVITY_MS))) continue;
              record({ actor, action: "edited_finding", entityType: "finding", entityId: id, engagementId: f.engagementId, findingId: id, systemId: f.systemId, metadata: { number: f.number, title: f.title, fields } });
            }
            const newest = f.versions[0];
            if (versions && (!newest || Date.now() - newest.createdAt.getTime() > AUTO_VERSION_MS)) await createFindingVersion(id, "auto", last ?? null, tx);
            return (await print())!;
          },
        });
      }),
  };
}

function reportStore(engagementId: string): Store {
  return {
    locked: (work) =>
      inTransaction(async (tx, record) => {
        const print = async () => {
          const [row] = await tx.$queryRaw<[{ print: string }]>`
            SELECT encode(sha256(coalesce("reportYjs", '') || coalesce((SELECT string_agg(sha256(convert_to("id" || "content"::text, 'UTF8')), '' ORDER BY "id") FROM "ReportSection" WHERE "engagementId" = ${engagementId}), '')), 'hex') AS "print"
            FROM "Engagement" WHERE "id" = ${engagementId}`;
          return row.print;
        };
        // By itself, so that the next one sees what was written while this one waited.
        const [there] = await tx.$queryRaw<{ lock: string }[]>`SELECT "lock" FROM "Engagement" WHERE "id" = ${engagementId} FOR NO KEY UPDATE`;
        if (!there || isAway(there.lock)) return work(null);
        return work({
          tx,
          print: await print(),
          async read() {
            const e = await tx.engagement.findUniqueOrThrow({ where: { id: engagementId }, select: { reportYjs: true, sections: { select: { id: true, content: true } } } });
            return { state: e.reportYjs, fragments: Object.fromEntries(e.sections.map((s) => [s.id, normalizeDocument(s.content)])) };
          },
          async write({ state, changed, editors }) {
            for (const [id, json] of Object.entries(changed)) await tx.reportSection.updateMany({ where: { id, engagementId }, data: { content: json as object } });
            await tx.engagement.update({ where: { id: engagementId }, data: { reportYjs: state } });
            for (const [actor, sections] of editors) {
              if (!(await onceIn(tx, `edited:report:${engagementId}:${actor}`, EDIT_ACTIVITY_MS))) continue;
              record({ actor, action: "edited_report", entityType: "engagement", entityId: engagementId, engagementId, metadata: { sections: sections.length } });
            }
            return print();
          },
        });
      }),
  };
}

/** `room`: one that parseRoom knows. */
export function storeOf(room: string): Store {
  const { kind, id } = parseRoom(room)!;
  return kind === "finding" ? findingStore(id) : reportStore(id);
}
