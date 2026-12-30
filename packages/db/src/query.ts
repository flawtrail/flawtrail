import { and, or, type CodecField, type CodecListField, type Condition as ConditionOf, type Filtered, type ModelAccessor } from "@prisma/orm-postgres/orm-client";
import { param } from "@prisma/orm-postgres/runtime";
import postgresStatic from "@prisma/orm-postgres/static";
import { db, type Db, type ModelName, type New } from "./client";
import { contract, type Contract } from "./contract";
import type { CodecTypes } from "./generated/contract";
import { idsInClient } from "./ids";
import { asIs, Rule, sql, type Sql } from "./sql";

// What queries say often, and the few things Prisma has no words for.

const raw = postgresStatic({ contract, extensions: [idsInClient] }).raw.sql;

/** Yes or no about one row. Several go together with and(), or() and not(). */
export type Condition = ConditionOf<Contract>;
/** A row of a table, as a filter sees it. */
export type On<M extends ModelName> = ModelAccessor<Contract, M, "public">;
/** Which rows. Goes into where(), and into some() and none() of whatever points at them. */
export type Where<M extends ModelName> = (row: On<M>) => Condition;

/** No limit. Where this is all there is, Prisma refuses to change or delete: say all() where every row is meant. */
export const everything = (): Condition => and();
/** Never. */
export const nothing = (): Condition => or();
/** Several rules as one, for a place that takes one. Otherwise write where() twice. */
export const allOf =
  <R>(...rules: ((row: R) => Condition)[]) =>
  (row: R): Condition =>
    and(...rules.map((rule) => rule(row)));
export const anyOf =
  <R>(...rules: ((row: R) => Condition)[]) =>
  (row: R): Condition =>
    or(...rules.map((rule) => rule(row)));

/**
 * All rows but these. Where a column is empty, "customerId = 'x'" is neither yes nor no in SQL, and its own NOT leaves such a
 * row out as well: whoever has no customer would be missing among those who aren't at this one.
 */
export const not = (these: Condition): Condition => raw`(${inSql(these)}) IS NOT TRUE`.returns("pg/bool@1");
/** Prisma's SQL only takes what says its type, and and() with a relation in it doesn't. */
const inSql = (these: Condition) => ("buildAst" in these ? these : { buildAst: () => these, returnType: { codecId: "pg/bool@1", nullable: true } as const });

/**
 * The rows of a table that fit a rule, for SQL of our own: sql`SELECT count(*)::int AS n FROM ${only("Finding", scope)}`. It is
 * read like the table itself and goes by its name, so say FROM or JOIN before it, and give it no other name.
 */
export function only<M extends ModelName>(table: M, rule: Where<M>): Sql {
  let fits: Condition | undefined;
  (db[table] as unknown as { where(rule: Where<M>): unknown }).where((row) => (fits = rule(row)));
  return sql`(SELECT * FROM ${asIs(`"${table}"`)} WHERE ${new Rule(inSql(fits!))}) AS ${asIs(`"${table}"`)}`;
}

/**
 * What a row can't be without: include("engagement", (e) => always(e.select("code"))), as each finding has one. Prisma's type
 * says null as soon as there is something between the brackets, because that could leave the row out. So never for a relation that
 * can be empty, and never with where() (that doesn't compile).
 */
export const always = <C>(row: C extends Filtered<unknown> ? never : C): C & { readonly kind: "includeScalar" } => row as never;

// ── Texts ──

type Text = CodecField<Contract, "pg/text@1"> | CodecField<Contract, "pg/text@1", true>;
/** What somebody typed, without a meaning of its own: % and _ stand for anything in a search. */
const typed = (text: string) => text.replace(/[\\%_]/g, "\\$&");

/** Has this text in it, in capitals or not. */
export const contains = (column: Text, text: string): Condition => column.ilike(`%${typed(text)}%`);
/** Is this text, in capitals or not. */
export const same = (column: Text, text: string): Condition => column.ilike(typed(text));
/** Begins with exactly this; with `anyCase`, in capitals or not. */
export const startsWith = (column: Text, text: string, { anyCase = false } = {}): Condition => (anyCase ? column.ilike(`${typed(text)}%`) : column.like(`${typed(text)}%`));

/** A * in it stands for anything: "prod*". Without one it is the whole text, or with `part` any part of it. In capitals or not. */
export const matches = (column: Text, text: string, { part = false } = {}): Condition => column.ilike(pattern(text, part));
const pattern = (text: string, part: boolean) => (text.includes("*") ? typed(text).replaceAll("*", "%") : part ? `%${typed(text)}%` : typed(text));
/** Two columns that together are one of these, however many there are: a product and its version. */
export const pairIn = (first: Text, second: Text, pairs: readonly Pair[]): Condition =>
  // The first alone is asked for as well: PostgreSQL knows how many rows that will be, which it doesn't of the two together. Without
  // IS TRUE it would make a join of the second part, expect next to nothing from it, and look the many it finds up one by one.
  raw`(${first} = ANY(${listOf([...new Set(pairs.map((p) => p[0]))])}::text[]) AND ((${first}, ${second}) IN (SELECT * FROM unnest(${listOf(pairs.map((p) => p[0]))}::text[], ${listOf(pairs.map((p) => p[1]))}::text[]))) IS TRUE)`.returns("pg/bool@1");
type Pair = readonly [string, string];

/** From one text to another, both of them in it. Several of these don't overlap, and are in order. */
export interface Range {
  first: string;
  last: string;
}
/** Lies in one of these ranges, however many there are. Compared a character at a time, as in "C": for keys of our own, not for words. */
export const inRanges = (first: Text, last: Text, ranges: readonly Range[]): Condition =>
  raw`COALESCE(${last} COLLATE "C" <= (${listOf(ranges.map((r) => r.last))}::text[])[width_bucket(${first} COLLATE "C", ${listOf(ranges.map((r) => r.first))}::text[])], false)`.returns("pg/bool@1");

// ── Order ──

type YesNo = CodecField<Contract, "pg/bool@1">;
/** PostgreSQL can order by yes and no, and Prisma has no words for it: orderBy([yesFirst((t) => t.isDefault), (t) => t.name.asc()]). */
export const yesFirst =
  <R>(of: (row: R) => YesNo) =>
  (row: R, { fns }: { fns: { raw: RawFunction } }) =>
    fns.raw`${of(row)}`.returns("pg/int4@1").desc();
type RawFunction = (strings: TemplateStringsArray, column: YesNo) => { returns(codec: "pg/int4@1"): { desc(): OrderByItem } };
type OrderByItem = ReturnType<Text["desc"]>;
/** One thing to order by, for a function that is told how: (f) => f.dueAt.asc(). */
export type Order<M extends ModelName> = (row: On<M>) => OrderByItem;

// ── Lists of texts ──

type Texts = CodecListField<Contract, "pg/text@1">;
const listOf = (values: readonly string[]) => param([...values], { codecId: "pg/text@1" });

export const hasAll = (list: Texts, values: readonly string[]): Condition => raw`${list} @> ${listOf(values)}::text[]`.returns("pg/bool@1");
export const hasSome = (list: Texts, values: readonly string[]): Condition => raw`${list} && ${listOf(values)}::text[]`.returns("pg/bool@1");
export const has = (list: Texts, value: string): Condition => hasAll(list, [value]);
export const isEmpty = (list: Texts): Condition => raw`cardinality(${list}) = 0`.returns("pg/bool@1");

// ── Json ──

type Json = CodecField<Contract, "pg/jsonb@1"> | CodecField<Contract, "pg/jsonb@1", true>;

/** Something of ours to keep as Json. TypeScript only takes an object there when its type is written out on the spot. */
export const json = <T extends object | null | undefined>(value: T): JsonValue | Exclude<T, object> => value as JsonValue | Exclude<T, object>;
/** What a Json column takes. */
export type JsonValue = CodecTypes["pg/jsonb@1"]["input"];

/** Has these keys with these values: holds(job.payload, { engagementId }). Of a list: has these members. */
export const holds = (json: Json, part: object): Condition => raw`${json} @> ${JSON.stringify(part, known)}::jsonb`.returns("pg/bool@1");
/** Json leaves out what is undefined, and without it every row would fit. */
const known = (key: string, value: unknown): unknown => {
  if (value === undefined) throw new TypeError(`holds() needs a value for "${key}".`);
  return value;
};
/** Without this key: lacks(event.metadata, "import"). */
export const lacks = (json: Json, key: string): Condition => raw`(${json} -> ${key}::text) IS NULL`.returns("pg/bool@1");

/** What is under this key is this text, or has it among others. As matches(). */
export const saysMatch = (json: Json, key: string, text: string): Condition => {
  const one = pattern(text, false);
  return raw`((${json} ->> ${key}::text) ILIKE ${one}::text OR (jsonb_typeof(${json} -> ${key}::text) = 'array' AND (${json} ->> ${key}::text) ILIKE ${`%"${one}"%`}::text)) IS TRUE`.returns("pg/bool@1");
};

/** The list under this key has one of these pairs in it: { "software": [{ "product": "PHP", "version": "8.4.1" }] }. */
export const listsPair = (json: Json, key: string, [first, second]: Pair, pairs: readonly Pair[]): Condition =>
  raw`EXISTS (SELECT 1 FROM jsonb_array_elements(${json} -> ${key}::text) one WHERE (COALESCE(one ->> ${first}::text, ''), COALESCE(one ->> ${second}::text, '')) IN (SELECT * FROM unnest(${listOf(pairs.map((p) => p[0]))}::text[], ${listOf(pairs.map((p) => p[1]))}::text[])))`.returns("pg/bool@1");

// ── Numbers ──

type Int = CodecField<Contract, "pg/int4@1">;

/** For a change that counts on: updateAll((job) => ({ attempts: plus(job.attempts, 1) })). */
export const plus = (column: Int, n: number) => raw`${column} + ${n}::int`.returns("pg/int4@1");

// ── Dates without a time ──

/** The columns of type Date hold "2027-03-01". The rest of the code works with dates that begin at midnight UTC. */
export const dayOf = (date: Date): string => date.toISOString().slice(0, 10);

// ── Answers ──

/** How many: count(db.Finding.where(…)). */
export async function count(rows: { aggregate(of: never): PromiseLike<unknown> }): Promise<number> {
  const counted = rows.aggregate(((all: { count(): unknown }) => ({ n: all.count() })) as never) as PromiseLike<{ n: number }>;
  return (await counted).n;
}

/** A row that has to be there. Changing or deleting one that isn't gives null in Prisma, not an error. */
export function there<T>(row: T | null | undefined): T {
  if (row === null || row === undefined) throw new Error("This row isn't in the database (any more).");
  return row;
}

/** Whether something can't be saved because its name, key or number is taken. */
export const isTaken = (e: unknown): boolean => (e as { sqlState?: unknown } | null)?.sqlState === "23505";

// ── Many rows ──

/** What PostgreSQL takes in one statement is 65,535 values, and no table has 65 columns that lists of rows go into. */
const AT_ONCE = 1000;

/** Adds rows, however many: none is fine too. Says how many it added; with `skip`, those that were there already are left out. */
export async function addAll<M extends ModelName>(to: Db, table: M, rows: readonly New<M>[], options: { skip?: boolean } = {}): Promise<number> {
  const add = async (db: Db) => {
    const into = db[table] as unknown as { createAndCount(rows: readonly New<M>[], options?: { onConflict: "skip" }): PromiseLike<number> };
    let added = 0;
    for (let i = 0; i < rows.length; i += AT_ONCE) added += await into.createAndCount(rows.slice(i, i + AT_ONCE), options.skip ? { onConflict: "skip" } : undefined);
    return added;
  };
  return rows.length > AT_ONCE ? to.transaction(add, { timeout: 60_000 }) : add(to);
}

/** Rows that come with another one: create({ …, evidence: each(rows) }). Prisma refuses an empty list there. */
export const each = <T, R>(rows: readonly T[]): ((relation: { create(rows: readonly T[]): R }) => R) | undefined => (rows.length ? (relation) => relation.create(rows) : undefined);
