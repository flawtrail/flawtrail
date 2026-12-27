import type { TokenRight } from "@flawtrail/core";

/** What a token may do, in a sentence: "read, hand in findings and import scans". */
export const rightsInWords = (rights: readonly string[]): string => formatList(["read" as const, ...(rights as TokenRight[])].map((r) => $t(`settings.tokens.can.${r}`)));
