import { INVENTORY_FORMAT } from "../report";
import { parseNetwork } from "../address";
import { placeOf, withoutRemark } from "./build";
import { isZmapTable, tableIn } from "./csv";
import { FileError, type InventoryFormat } from "./types";

// Which kind of file it is, from how it begins. Its name is only what somebody called it.

const ROOTS: Record<string, InventoryFormat> = { NessusClientData_v2: "nessus", issues: "burp", OWASPZAPReport: "zap" };

/** Throws what is wrong, as exactly as can be told, when nobody could read it. */
export function detectFormat(head: string): InventoryFormat {
  const text = head.replace(/^\uFEFF/, "").trimStart();
  if (!text) throw new FileError("empty");
  if (/^(?:PK\x03\x04|\x1f.?|%PDF|7z\W)/.test(text)) throw new FileError("packed");
  if (text.includes("\0")) throw new FileError("unknown");
  if (text[0] === "<") return fromXml(text);
  if (text[0] === "{" || text[0] === "[") return fromJson(text);
  if (/^(?:# Nmap |Starting Nmap |Nmap scan report )/.test(text)) throw new FileError("nmapText");
  const table = tableIn(text);
  const first = text.split(/\r?\n/, 1)[0]!;
  if (isZmapTable(first.split(/[,;\t|]/))) return "zmap";
  if (table) return "csv";
  // Most of the lines have to lead somewhere: a letter can have an address in it as well.
  const lines = text.split(/\r?\n/).slice(0, -1).concat(text.length < 60_000 ? (text.split(/\r?\n/).at(-1) ?? "") : []).map((l) => withoutRemark(l)).filter(Boolean).slice(0, 200);
  const good = lines.filter((l) => l.split(/[\s,;]+/).every((p) => parseNetwork(p) || /^[\d.]+-[\d.]+$/.test(p) || isPlace(p))).length;
  if (lines.length && good >= lines.length * 0.8) return "list";
  if (isTable(lines)) throw new FileError("noColumns");
  throw new FileError("unknown");
}
/** Every line has as many commas as the first: a letter doesn't. */
const isTable = (lines: string[]) => [",", ";", "\t"].some((c) => lines.length > 1 && lines[0]!.includes(c) && lines.slice(0, 5).every((l) => l.split(c).length === lines[0]!.split(c).length));
/** One word alone is a name for a machine, but a sentence isn't a list of machines. */
const isPlace = (text: string) => {
  const place = placeOf(text);
  return !!place && (place.type !== "host" || /\d|-/.test(text));
};

function fromXml(text: string): InventoryFormat {
  const { root, attrs } = rootOf(text);
  if (root === "nmaprun") return /scanner\s*=\s*["']masscan["']/.test(attrs) ? "masscan" : "nmap";
  const format = ROOTS[root];
  if (!format) throw new FileError("otherXml", { root: root.slice(0, 60) });
  return format;
}

/** Right after what ends something. */
function after(text: string, end: string, from: number): number {
  const at = text.indexOf(end, from);
  if (at < 0) throw new FileError("broken");
  return at + end.length;
}
/** The first element. It only goes forward, so nobody can make a file that takes forever to look at. */
function rootOf(text: string): { root: string; attrs: string } {
  for (let at = 0; ; ) {
    at = after(text, "<", at) - 1;
    if (text.startsWith("<!--", at)) at = after(text, "-->", at + 4);
    else if (text[at + 1] === "?") at = after(text, "?>", at);
    else {
      const end = after(text, ">", at);
      const tag = text.slice(at + 1, end - 1);
      if (tag[0] !== "!") {
        const [, root, attrs = ""] = /^([A-Za-z_][^\s/]*)([\s\S]*)$/.exec(tag) ?? [];
        if (!root) throw new FileError("broken");
        return { root, attrs };
      }
      // <!DOCTYPE … [ … ]>
      at = tag.includes("[") ? after(text, ">", after(text, "]", at)) : end;
    }
  }
}

function fromJson(text: string): InventoryFormat {
  const { keys, format } = begins(text);
  const has = (...names: string[]) => names.every((n) => keys.has(n));
  if (format !== undefined) {
    if (format === INVENTORY_FORMAT) return "flawtrail";
    if (format.startsWith("flawtrail.inventory/")) throw new FileError("newer", { format });
  }
  if (has("template-id") || has("templateID")) return "nuclei";
  if (has("saddr")) return "zmap";
  if (has("@generated") || has("@programName") || (has("site") && has("@version"))) return "zap";
  if (has("runs") && (has("version") || has("$schema"))) return "sarif";
  if (has("ip") && (has("ports") || has("rec_type"))) return "masscan";
  if (has("url") && (has("status_code") || has("input") || has("webserver") || has("scheme"))) return "httpx";
  if (has("port") && has("protocol") && (has("ip") || has("host"))) return "naabu";
  if (has("assets") || has("type", "value")) return "flawtrail";
  // A run that found nothing.
  if (/^\[\s*\]/.test(text)) throw new FileError("empty");
  throw new FileError("unknown");
}

/** The names in the outermost object, or in the first one of a list, as far as the beginning of the file goes. */
function begins(text: string): { keys: Set<string>; format?: string } {
  const keys = new Set<string>();
  let format: string | undefined;
  let depth = 0;
  const level = text[0] === "[" ? 2 : 1;
  let last: string | undefined;
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (c === '"') {
      const from = i++;
      while (i < text.length && text[i] !== '"') i += text[i] === "\\" ? 2 : 1;
      if (i >= text.length) break;
      if (depth !== level) continue;
      const word = text.slice(from + 1, i);
      if (/^\s*:/.test(text.slice(i + 1, i + 40))) keys.add((last = word));
      else if (last === "format") format ??= word;
    } else if (c === "{" || c === "[") depth++;
    else if (c === "}" || c === "]") {
      if (--depth < level) break;
    }
  }
  return { keys, ...(format !== undefined && { format }) };
}
