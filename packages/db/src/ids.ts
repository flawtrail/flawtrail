import { randomBytes } from "node:crypto";

// The ids of our rows: `Id` in prisma/schema.prisma. They rise with time, unlike Prisma's own cuid(2), and much
// depends on it: what happened in the same moment is shown in the order in which it was written, and lists are
// read on from the last id.

const letters = (n: number) => Array.from(randomBytes(n), (b) => (b % 36).toString(36)).join("");
/** Which server or worker made it. */
const maker = letters(4);
let last = 0;
let count = 0;

/** "c", the time, a number that counts up, who made it and something random: 25 letters and digits. */
export function newId(now = Date.now()): string {
  // A clock that is put back must not make ids that come before the ones there are.
  if (now > last) [last, count] = [now, 0];
  else if (++count === 36 ** 4) [last, count] = [last + 1, 0];
  return `c${last.toString(36).padStart(8, "0")}${count.toString(36).padStart(4, "0")}${maker}${letters(8)}`;
}

const extension = { kind: "extension", id: "flawtrail", version: "1.0.0", familyId: "sql", targetId: "postgres", create: () => ({ familyId: "sql", targetId: "postgres" }) as const } as const;
/** So that Prisma's client makes them. */
export const idsInClient = { ...extension, codecs: () => [], mutationDefaultGenerators: () => [{ id: "flawtrailId", generate: () => newId(), stability: "field" as const }] } as const;
/** So that the schema can say @onCreate(id()). */
export const idsInSchema = {
  ...extension,
  controlMutationDefaults: { defaultFunctionRegistry: new Map(), generatorDescriptors: [{ id: "flawtrailId" }] },
  generatorFunctions: [
    {
      name: "id",
      signature: { documentation: "An id that rises with time (src/ids.ts)." },
      bindings: [{ codecIds: ["pg/text@1"], generatorIds: ["flawtrailId"], resolve: () => ({ ok: true, generator: { kind: "generator", id: "flawtrailId" } }) as const, printArguments: () => ({ args: {}, text: "" }) }],
    },
  ],
} as const;
