import type { About } from "./issues.ts";
import { withoutSecretColumns } from "./secrets.ts";

// One problem on one host, from any of the formats of Qualys.

export interface QualysResult {
  qid: string;
  /** 1 to 5. */
  level: number;
  /** Settled: fixed, or ignored by somebody in Qualys. */
  kind: "confirmed" | "potential" | "information" | "settled";
  where: string;
  caption?: string;
  /** Short lines above what the scanner saw. */
  notes: (string | false | undefined)[];
  seen: string;
  request?: string;
  response?: string;
  about: () => About;
}

/** Vuln, Practice and Ig, in reports and CSV. */
export const kindOf = (type: string): QualysResult["kind"] => (/^(?:ig|info)/i.test(type) ? "information" : /^(?:practice|potential)/i.test(type) ? "potential" : "confirmed");

/** What the scanner saw, often a table with tabs. */
export const seen = (result: string): string => withoutSecretColumns(result.replace(/\r\n?/g, "\n"));
