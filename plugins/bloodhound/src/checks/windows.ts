// When Microsoft stopped making free security updates for a version of
// Windows: https://learn.microsoft.com/en-us/lifecycle/products/. Versions
// that aren't in here are supported, or can't be told apart by their name.

const ENDED: [RegExp, string][] = [
  [/\bNT\b/, "2004-12-31"],
  [/\b2000\b/, "2010-07-13"],
  [/\bXP\b/, "2014-04-08"],
  [/\bSERVER 2003\b/, "2015-07-14"],
  [/\bVISTA\b/, "2017-04-11"],
  [/\bWINDOWS 7\b/, "2020-01-14"],
  [/\bSERVER 2008\b/, "2020-01-14"],
  [/\bWINDOWS 8\.1\b/, "2023-01-10"],
  [/\bWINDOWS 8\b/, "2016-01-12"],
  [/\bSERVER 2012\b/, "2023-10-10"],
  // The long-term versions of Windows 10 have dates of their own, and their name doesn't say which one it is.
  [/\bWINDOWS 10\b(?!.*\b(?:LTSC|LTSB|IOT)\b)/, "2025-10-14"],
  [/\bSERVER 2016\b/, "2027-01-12"],
  [/\bSERVER 2019\b/, "2029-01-09"],
];

/** The day support ended, or "" for a version that has it or isn't known. */
export function supportEnded(system: string, now: number): string {
  const name = system.toUpperCase().replace(/[®™]|\(R\)|\(TM\)/g, "").replace(/\s+/g, " ");
  if (!name.includes("WINDOWS")) return "";
  const end = ENDED.find(([version]) => version.test(name))?.[1] ?? "";
  return end && Date.parse(end) / 1000 < now ? end : "";
}
