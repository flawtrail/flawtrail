/**
 * The line where a value is in a JSON text that can be read, from its path. For
 * what isn't there it is the line of what it would be in: that is where
 * somebody has to add it.
 */
export function jsonLine(text: string, path: readonly PropertyKey[]): number {
  let at = 0;
  const space = () => {
    while (/\s/.test(text[at] ?? "")) at++;
  };
  const string = (): string => {
    const start = at++;
    while (at < text.length && text[at] !== '"') at += text[at] === "\\" ? 2 : 1;
    return JSON.parse(text.slice(start, ++at)) as string;
  };
  /** Steps over what is inside an object or a list, until `visit` wants no more. */
  const inside = (visit: (key: string, from: number) => boolean) => {
    const names = text[at++] === "{";
    for (let i = 0; ; i++) {
      space();
      if (at >= text.length || text[at] === "}" || text[at] === "]") break;
      const from = at;
      const key = names ? string() : String(i);
      if (names) {
        space();
        at++; // :
      }
      space();
      if (visit(key, from)) return;
      skip();
      space();
      if (text[at] === ",") at++;
    }
    at++;
  };
  const skip = () => {
    if (text[at] === '"') string();
    else if (text[at] === "{" || text[at] === "[") inside(() => false);
    else while (at < text.length && !/[\s,\]}]/.test(text[at]!)) at++;
  };

  space();
  let found = at;
  for (const part of path) {
    if (text[at] !== "{" && text[at] !== "[") break;
    let there = false;
    inside((key, from) => {
      if (key !== String(part)) return false;
      found = from;
      return (there = true);
    });
    if (!there) break;
  }
  return text.slice(0, found).split("\n").length;
}
