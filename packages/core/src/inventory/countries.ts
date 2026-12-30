// Countries are kept as the two letters that sources send: NO. People read and write what they are called.

const names = new Map<string, Intl.DisplayNames>();
const namesIn = (locale: string): Intl.DisplayNames => {
  let known = names.get(locale);
  if (!known) names.set(locale, (known = new Intl.DisplayNames([locale], { type: "region", fallback: "none" })));
  return known;
};
/** Norway for NO. What isn't a code stays as it is. */
export const countryName = (said: string, locale: string): string => (/^[a-z]{2}$/i.test(said) ? (namesIn(locale).of(said.toUpperCase()) ?? said) : said);

const LETTERS = [..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"];
const CODES = LETTERS.flatMap((a) => LETTERS.map((b) => a + b));
/** Every country: its code, and its name in lower case, to put a list in order by. */
export function countryNames(locale: string): { codes: string[]; names: string[] } {
  const all = CODES.flatMap((code) => { const name = namesIn(locale).of(code); return name ? [{ code, name: name.toLowerCase() }] : []; });
  return { codes: all.map((c) => c.code), names: all.map((c) => c.name) };
}
/** The codes of the countries whose name begins with this, in any of these languages. The whole name first: Niger isn't Nigeria as well. */
export function countriesCalled(said: string, locales: readonly string[]): string[] {
  const want = said.trim().toLowerCase();
  if (want.length < 3) return [];
  const found = CODES.map((code) => ({ code, called: locales.flatMap((l) => namesIn(l).of(code)?.toLowerCase() ?? []) })).filter((c) => c.called.some((n) => n.startsWith(want)));
  const whole = found.filter((c) => c.called.includes(want));
  return (whole.length ? whole : found).map((c) => c.code);
}
