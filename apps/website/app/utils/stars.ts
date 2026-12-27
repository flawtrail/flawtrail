// How many gave the repository a star on GitHub, as scripts/stars.ts writes it to stars.json.

export interface Stars {
  /** The day GitHub was asked. */
  read: string;
  stars: number;
}

/** 940, 1.2k, 12k: as GitHub shows it on its own button. `point`: "," in Norwegian. */
export function shortNumber(n: number, point = ".") {
  if (n < 1000) return String(n);
  const thousands = n < 10_000 ? Math.floor(n / 100) / 10 : Math.floor(n / 1000);
  return `${String(thousands).replace(".", point)}k`;
}
