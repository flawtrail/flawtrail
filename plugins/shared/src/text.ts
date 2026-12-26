/** One line of someone else's text, not longer than this. Without the characters that turn text around. */
export const line = (value: unknown, longest: number) => {
  const s = String(value ?? "").toWellFormed().replace(/[\s\p{Cc}\u202a-\u202e\u2066-\u2069]+/gu, " ").trim();
  return s.length > longest ? `${s.slice(0, longest - 1).toWellFormed()}…` : s;
};
