// Writing Markdown that says what the text said, whatever is in it.

const longestRun = (text: string) => (text.match(/`+/g) ?? []).reduce((n, run) => Math.max(n, run.length), 0);

/** Plain text on one line, with everything that would start formatting (or end a table cell) escaped. */
export const plain = (text: string) =>
  text
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[\\`*_[\]<>~|]/g, "\\$&")
    .replace(/&(?=#?\w+;)/g, "\\&")
    .toWellFormed();

/** Plain text of several lines, as paragraphs. */
export const paragraphs = (text: string) =>
  text
    .split(/\r?\n/)
    .map((line) => plain(line).replace(/^([#+-]+|=+|\d+(?=[.)]))/, (start) => (/\d/.test(start) ? `${start}\\` : `\\${start}`)))
    .join("\n")
    .trim();

/** As code within a line. */
export function code(text: string): string {
  const t = text.replace(/\s+/g, " ").trim().toWellFormed();
  const ticks = "`".repeat(longestRun(t) + 1);
  const space = /^`|`$/.test(t) ? " " : "";
  return t && ticks + space + t + space + ticks;
}

/** A block of code. Control characters are shown as symbols, so no editor or terminal acts on them. */
export function block(text: string, language = "text"): string {
  const fence = "`".repeat(Math.max(3, longestRun(text) + 1));
  const visible = text.replace(/\r\n?/g, "\n").replace(/[\x00-\x08\x0b-\x1f\x7f]/g, (c) => String.fromCharCode(c === "\x7f" ? 0x2421 : 0x2400 + c.charCodeAt(0)));
  return `${fence}${language}\n${visible.replace(/\n$/, "").toWellFormed()}\n${fence}`;
}

export const heading = (level: number, text: string) => `${"#".repeat(Math.min(level, 6))} ${plain(text).replace(/#+$/, "\\$&")}`;

/** Moves the headings within a text down, so that they start at `level`. */
export function demote(markdown: string, level: number): string {
  let fence = "";
  const lines = markdown.split("\n").map((text) => {
    // Also within a quote or a list.
    const marker = /^(?:[\s>]|[-*+] |\d+[.)] )*(`{3,})[^`]*$/.exec(text)?.[1] ?? "";
    const inside = !!fence;
    if (!fence) fence = marker;
    else if (marker.length >= fence.length) fence = "";
    return { text, level: inside || marker ? 0 : (/^(#{1,6}) /.exec(text)?.[1]!.length ?? 0) };
  });
  const down = level - lines.reduce((least, l) => (l.level ? Math.min(least, l.level) : least), level);
  return lines.map((l) => (l.level ? "#".repeat(Math.min(l.level + down, 6)) + l.text.slice(l.level) : l.text)).join("\n");
}

export const table = (head: string[], rows: string[][]) => [head, head.map(() => "---"), ...rows].map((cells) => `| ${cells.join(" | ")} |`).join("\n");

/** Parts with an empty line between them. Empty parts are left out. */
export const join = (...parts: (string | false | null | undefined)[]) => `${parts.filter(Boolean).join("\n\n")}\n`;

/** A string in double quotes, which is the same in YAML as in JSON but for a few characters. */
const quoted = (text: string) => JSON.stringify(text.toWellFormed()).replace(/[\x7f-\x9f\u2028\u2029\ufeff\ufffe\uffff]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);

/** YAML front matter. Dates come as Date values; what is null or empty is left out. */
export function frontMatter(values: Record<string, string | number | Date | string[] | null>): string {
  const lines = Object.entries(values).flatMap(([key, v]) => {
    if (v === null || v === "") return [];
    if (Array.isArray(v)) return v.length ? [`${key}:`, ...v.map((item) => `  - ${quoted(item)}`)] : [`${key}: []`];
    return [`${key}: ${typeof v === "string" ? quoted(v) : typeof v === "number" ? v : v.toISOString().slice(0, 10)}`];
  });
  return ["---", ...lines, "---"].join("\n");
}
