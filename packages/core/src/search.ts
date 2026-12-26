// Small fuzzy matcher for pickers and the command palette: prefers prefix
// and word-start matches, then contiguous runs, then scattered letters.

export function fuzzyScore(query: string, target: string): number {
  const q = query.trim().toLowerCase();
  if (!q) return 1;
  const t = target.toLowerCase();
  if (t === q) return 1000;
  if (t.startsWith(q)) return 800 - t.length;
  const idx = t.indexOf(q);
  if (idx >= 0) {
    const wordStart = idx === 0 || /[\s\-_/.:]/.test(t[idx - 1] ?? "");
    return (wordStart ? 600 : 400) - idx - t.length / 10;
  }
  // scattered subsequence with bonuses for word starts
  let score = 0;
  let ti = 0;
  let prev = -2;
  for (const ch of q) {
    if (ch === " ") continue;
    const found = t.indexOf(ch, ti);
    if (found < 0) return 0;
    const wordStart = found === 0 || /[\s\-_/.:]/.test(t[found - 1] ?? "");
    score += wordStart ? 12 : found === prev + 1 ? 8 : 2;
    prev = found;
    ti = found + 1;
  }
  return score;
}

export function fuzzyFilter<T>(items: T[], query: string, fields: (item: T) => (string | undefined | null)[], limit = 50): T[] {
  const q = query.trim();
  if (!q) return items.slice(0, limit);
  return items
    .map((item) => {
      const scores = fields(item).map((f, i) => (f ? fuzzyScore(q, f) * (i === 0 ? 1 : 0.6) : 0));
      return { item, score: Math.max(0, ...scores) };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((x) => x.item);
}
