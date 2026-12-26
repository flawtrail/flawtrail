import { describe, expect, it } from "vitest";
import { COMMON_SYNONYMS, searchVariants, synonymTermsSchema } from "../src";

describe("search synonyms", () => {
  const groups = [["xss", "cross-site scripting"], ["dos", "denial of service"], ["sql", "database"], ["sqli", "sql injection"]];

  it("keeps the search first and swaps whole words only", () => {
    expect(searchVariants("Stored  XSS", groups)).toEqual(["stored xss", "stored cross-site scripting"]);
    expect(searchVariants("cross-site scripting", groups)).toEqual(["cross-site scripting", "xss"]);
    expect(searchVariants("windows", groups)).toEqual(["windows"]);
    expect(searchVariants("  ", groups)).toEqual([]);
  });

  it("combines groups without growing out of hand", () => {
    expect(searchVariants("xss dos", groups)).toHaveLength(4);
    const big = Array.from({ length: 5 }, (_, i) => Array.from({ length: 20 }, (_, j) => `t${i}x${j}`));
    expect(searchVariants("t0x0 t1x0 t2x0 t3x0 t4x0", big)).toHaveLength(12);
  });

  it("cleans terms and wants at least two", () => {
    expect(synonymTermsSchema.parse([" XSS ", "xss", "Cross-site   Scripting"])).toEqual(["xss", "cross-site scripting"]);
    expect(synonymTermsSchema.safeParse(["xss", "XSS"]).success).toBe(false);
    expect(synonymTermsSchema.safeParse(["x", "xss"]).success).toBe(false);
  });

  it("starts with groups that are valid and don't share a term", () => {
    for (const g of COMMON_SYNONYMS) expect(synonymTermsSchema.parse(g)).toEqual(g);
    const all = COMMON_SYNONYMS.flat();
    expect(new Set(all).size).toBe(all.length);
  });
});
