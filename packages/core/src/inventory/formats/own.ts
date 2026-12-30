import { ipText, parseIp, parseNetwork } from "../address";
import { INVENTORY_FORMAT, assetSchema, serviceSchema } from "../report";
import { isRow, placeOf, time, words, Together, type Row } from "./build";
import { Lines } from "./json";
import { jsonReader } from "./ports";
import { FILE_LIMITS, FileError, type Found, type Reader } from "./types";

// Our own format, and a list that somebody typed.

/** docs/INVENTORY-FORMAT.md: one object with a list of assets, or a line for each of them after a line about the file. */
export function flawtrailReader(found: Found): Reader {
  const about = (row: Row) => {
    const format = words(row.format);
    if (format && format !== INVENTORY_FORMAT) throw new FileError(format.startsWith("flawtrail.inventory/") ? "newer" : "notThis", { format });
    const run = isRow(row.run) ? row.run : {};
    const [id, tool, finishedAt] = [words(run.id), words(run.tool, 80), time(run.finishedAt)];
    found.about = {
      ...found.about,
      ...((id || tool || finishedAt) && { run: { ...(id && { id }), ...(tool && { tool }), ...(finishedAt && { finishedAt }) } }),
      ...(words(row.customer) && { customer: words(row.customer) }),
      ...(words(row.network, 120) && { network: words(row.network, 120) }),
    };
  };
  // A property with another name than ours comes to nothing, so whoever wrote the file should hear of it.
  const unknown = new Set<string>();
  const look = (row: Row, known: object, at = "") => {
    for (const key of Object.keys(row)) if (!(key in known) && unknown.size < 100) unknown.add(`${at}${key.slice(0, 60)}`);
  };
  const asset = (row: Row) => {
    look(row, assetSchema.shape);
    if (Array.isArray(row.services)) for (const s of row.services) if (isRow(s)) look(s, serviceSchema.shape, "services.");
    return found.add(row);
  };
  return jsonReader(found, ["assets"], (row, list) => (list !== "assets" && row.type === undefined && row.value === undefined && (row.format !== undefined || row.run !== undefined) ? about(row) : asset(row)), {
    object: about,
    end: () => void (unknown.size && found.note("columns", unknown.size, [...unknown].slice(0, 10).join(", "))),
  });
}

/** An address, a network, a range, a name or a URL on each line. */
export function listReader(found: Found): Reader {
  const all = new Together(found);
  const lines = new Lines((line) => {
    const text = line.replace(/^\uFEFF/, "").replace(/(?:^|\s)(?:#|\/\/).*$/, "").trim();
    // Several on one line, as they are written for a scanner.
    for (const part of text.split(/[\s,;]+/).filter(Boolean)) if (!entry(all, part)) found.note("badLines", 1, part);
  });
  return {
    feed: (text) => lines.feed(text),
    end() {
      lines.end();
      all.done();
    },
  };
}
function entry(all: Together, text: string): boolean {
  const network = parseNetwork(text);
  if (network) {
    // A network of one address is that address.
    if (network.first === network.last) all.at("ip", ipText(network.first));
    else all.at("network", network.text);
    return true;
  }
  const range = rangeOf(text);
  if (range) {
    for (let n = range[0]; n <= range[1]; n++) if (!all.at("ip", ipText(`4${n.toString(16).padStart(8, "0")}`))) break;
    return true;
  }
  const place = placeOf(text);
  if (!place) return false;
  const b = all.at(place.type, place.value);
  // 10.42.1.5:8443, as Naabu prints them. What a URL is on isn't seen by anybody yet.
  if (b && place.type === "ip" && place.port !== undefined && place.tls === undefined) all.service(b, place.port, "tcp");
  return true;
}
/** 10.42.1.5-10.42.1.20, or 10.42.1.5-20. */
function rangeOf(text: string): [number, number] | null {
  const [, from, to] = /^(\d+\.\d+\.\d+\.\d+)-(\d+(?:\.\d+\.\d+\.\d+)?)$/.exec(text) ?? [];
  const a = from ? parseIp(from) : null;
  const b = a && to ? parseIp(to.includes(".") ? to : from!.replace(/\d+$/, to)) : null;
  if (!a || !b) return null;
  const [x, y] = [parseInt(a.key.slice(1), 16), parseInt(b.key.slice(1), 16)];
  return y >= x && y - x < FILE_LIMITS.range ? [x, y] : null;
}
