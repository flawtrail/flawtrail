// Tables as spreadsheets and databases write them: cells in quotes can have
// line breaks and the separator in them, and a quote is written twice.

const SEPARATORS = [",", ";", "\t"];

/** The rows of a CSV file. `max` is how many are read; one more says that there are more. */
export function readCsv(text: string, max: number): string[][] {
  const source = text.replace(/^\uFEFF/, "");
  // Excel uses a semicolon where the comma is in numbers. The first line says which.
  const [first = ""] = /^(?:[^"\r\n]|"[^"]*")*/.exec(source.slice(0, 20_000)) ?? [];
  const names = first.replace(/"[^"]*"/g, "");
  const separator = SEPARATORS.toSorted((a, b) => names.split(b).length - names.split(a).length)[0]!;

  const rows: string[][] = [];
  let row: string[] = [];
  let at = 0;
  const endRow = () => {
    if (row.some((c) => c.trim())) rows.push(row);
    row = [];
  };
  while (at < source.length && rows.length <= max) {
    let cell = "";
    if (source[at] === '"') {
      for (at++; ; ) {
        const quote = source.indexOf('"', at);
        // One that never closes takes the rest.
        cell += source.slice(at, quote < 0 ? source.length : quote);
        at = quote < 0 ? source.length : quote + 1;
        if (source[at] !== '"' || quote < 0) break;
        cell += '"';
        at++;
      }
    }
    // Up to the next separator. After a quoted cell there is nothing left, unless the file is odd.
    const from = at;
    while (at < source.length && source[at] !== separator && source[at] !== "\n" && source[at] !== "\r") at++;
    row.push(cell + source.slice(from, at));
    if (source[at] === separator) {
      at++;
      // The last cell of the file is empty.
      if (at === source.length) row.push("");
      continue;
    }
    if (source[at] === "\r" && source[at + 1] === "\n") at++;
    at++;
    endRow();
  }
  endRow();
  return rows;
}
