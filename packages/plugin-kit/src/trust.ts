// How far one exact version of a plugin is trusted. Apart from catalog.ts, so
// pages in the browser can use the words without its signature code.

export const TRUST_LEVELS = {
  official: { label: "Official", description: "Made by the Flawtrail project." },
  reviewed: { label: "Reviewed", description: "A maintainer read this exact version." },
  unreviewed: { label: "Unreviewed", description: "Passed the automatic checks only." },
} as const;
export type Trust = keyof typeof TRUST_LEVELS;
/** For versions that aren't on a list. */
const ELSEWHERE = {
  private: { label: "From a file", description: "Installed from a file. Nobody checked it for you." },
  untrusted: { label: "Untrusted", description: "From a git repository someone added. Nobody checked it: not Flawtrail, not a maintainer." },
} as const;
export type InstalledTrust = Trust | keyof typeof ELSEWHERE;

export const trustInfo = (trust: string): { label: string; description: string } => TRUST_LEVELS[trust as Trust] ?? ELSEWHERE[trust as keyof typeof ELSEWHERE] ?? ELSEWHERE.private;
