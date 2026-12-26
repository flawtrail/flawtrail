/** A piece of a guide, under its own heading. */
export interface Section {
  /** The address, with the heading in it. */
  to: string;
  title: string;
  /** The guide it is in. */
  guide: string;
  text: string;
}
/** /docs/search.json */
export interface SearchIndex {
  plugins: { to: string; name: string; says: string; icon: string }[];
  sections: Section[];
}
export interface Found extends Section {
  /** The words around the first hit. */
  around: string;
}

const AROUND = 110;

/** The sections with every word in them, best first. A hit in a heading counts for most. */
export function search(sections: Section[], query: string, most = 8): Found[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const hits = sections.flatMap((s) => {
    const title = s.title.toLowerCase(), guide = s.guide.toLowerCase(), text = s.text.toLowerCase();
    let score = 0;
    for (const w of words) {
      const here = (title.startsWith(w) ? 9 : title.includes(w) ? 6 : 0) + (guide.includes(w) ? 3 : 0) + (text.includes(w) ? 1 : 0);
      if (!here) return [];
      score += here;
    }
    const at = Math.max(0, text.indexOf(words[0]!) - AROUND / 3);
    const start = at ? s.text.indexOf(" ", at) + 1 : 0;
    const around = s.text.slice(start, start + AROUND).trim();
    return [{ score, found: { ...s, around: `${start ? "\u2026" : ""}${around}${start + AROUND < s.text.length ? "\u2026" : ""}` } }];
  });
  return hits.sort((a, b) => b.score - a.score).slice(0, most).map((h) => h.found);
}
