import { parseIp, parseNetwork } from "../address";
import { domainKey, isDomain } from "../names";
import { type AssetReport } from "../report";
import { isAssetType, type AssetType } from "../words";
import { placeOf, port, texts, time, transport, whole, words, Together, type Building, type Service } from "./build";
import { zmapRow } from "./ports";
import { FILE_LIMITS, FileError, type Found, type ReadOptions, type Reader } from "./types";

// Tables: ours (docs/INVENTORY-FORMAT.md), those people keep in Excel, and what ZMap and Naabu write as CSV. The
// first row says what is in the columns. What is in a cell is text, also when it begins with =.

const SEPARATORS = [",", ";", "\t", "|"] as const;
const MOST_COLUMNS = 500;

/** Rows as they come, with quotes, and line breaks inside them. */
class Rows implements Reader {
  private rest = "";
  private cells: string[] = [];
  constructor(
    private readonly separator: string,
    private readonly on: (cells: string[]) => void,
    private readonly cut: () => void,
  ) {}
  feed(piece: string): void {
    this.rest += piece;
    this.read(false);
    if (this.rest.length > FILE_LIMITS.tag) throw new FileError("broken");
  }
  end(): void {
    if (this.rest || this.cells.length) this.read(true);
  }
  private read(last: boolean) {
    const text = this.rest;
    const between = this.separator.charCodeAt(0);
    let at = 0;
    while (at < text.length || (last && this.cells.length)) {
      let cell = "";
      let i = at;
      if (text[i] === '"') {
        for (i++; ; ) {
          const quote = text.indexOf('"', i);
          if (quote < 0 || (quote + 1 >= text.length && !last)) {
            // The end of it isn't here yet. This cell is read again then.
            if (!last) return void (this.rest = text.slice(at));
            if (quote < 0) this.cut();
            cell += text.slice(i, quote < 0 ? undefined : quote);
            i = text.length;
            break;
          }
          cell += text.slice(i, quote);
          i = quote + 1;
          if (text[i] !== '"') break;
          cell += '"';
          i++;
        }
      }
      let end = i;
      for (; end < text.length; end++) {
        const c = text.charCodeAt(end);
        if (c === between || c === 10 || c === 13) break;
      }
      // \r may have its \n in the next piece.
      if (!last && (end >= text.length || (text[end] === "\r" && end + 1 >= text.length))) return void (this.rest = text.slice(at));
      if (this.cells.length < MOST_COLUMNS) this.cells.push(cell + text.slice(i, end));
      at = end + 1;
      if (text.charCodeAt(end) === between && end < text.length) continue;
      if (text[end] === "\r" && text[at] === "\n") at++;
      const row = this.cells;
      this.cells = [];
      if (row.some((c) => c.trim())) this.on(row);
    }
    this.rest = "";
  }
}

/** Our names for the columns, and what others call them. */
const COLUMNS = {
  type: ["type", "asset type", "kind"],
  value: ["value", "asset", "target"],
  ip: ["ip", "ip address", "ip addr", "address", "ipv4", "ipv6", "ip adresse", "ipadresse", "adresse"],
  host: ["host"],
  hostname: ["hostname", "host name", "computer name", "server", "vertsnavn", "maskinnavn"],
  domain: ["domain", "domain name", "fqdn", "dns name", "dns", "domene"],
  subnet: ["subnet", "cidr", "range", "delnett"],
  url: ["url"],
  name: ["name", "navn", "title"],
  id: ["id", "external id", "externalid"],
  network: ["network", "nettverk"],
  port: ["port", "ports", "porter"],
  transport: ["transport", "protocol", "proto", "protokoll"],
  state: ["state", "port state"],
  service: ["service", "service name", "tjeneste"],
  product: ["product", "software", "produkt"],
  version: ["version", "versjon"],
  tls: ["tls", "ssl"],
  system: ["system"],
  environment: ["environment", "env", "miljø"],
  owner: ["owner", "asset owner", "eier"],
  team: ["team", "support team", "support", "group"],
  os: ["os", "operating system", "operativsystem"],
  tags: ["tags", "tag", "labels", "tagger"],
  provider: ["provider", "cloud", "cloud provider", "hosting"],
  region: ["region"],
  asn: ["asn", "as number"],
  country: ["country", "land"],
  exposure: ["exposure", "exposed", "internet exposed"],
  seen: ["seen", "last seen", "observed at", "observedat", "timestamp", "date", "sist sett"],
} as const;
type Column = keyof typeof COLUMNS;
const NAMED = new Map<string, Column>(Object.entries(COLUMNS).flatMap(([column, names]) => names.map((n) => [n, column as Column] as const)));
const plain = (cell: string) => cell.replace(/^\uFEFF/, "").trim().replace(/[\s_-]+/g, " ").toLowerCase();
const LEADS: Column[] = ["value", "ip", "host", "hostname", "domain", "subnet", "url"];

/** Whether this row says what is in the columns: one of them has to lead to an asset. */
const isHeader = (cells: string[]) => cells.some((c) => LEADS.includes(NAMED.get(plain(c))!)) && !cells.some((c) => parseIp(c) || parseNetwork(c));
const cellsOf = (line: string, separator: string): string[] => {
  let row: string[] = [];
  const rows = new Rows(separator, (cells) => void (row = row.length ? row : cells), () => {});
  rows.feed(line);
  rows.end();
  return row;
};
/** Where the names of the columns are, and what stands between them. Undefined: this isn't a table. */
export function tableIn(head: string): { separator: string; cells: string[]; line: number } | undefined {
  const lines = head.split(/\r?\n/).slice(0, 20);
  for (const [line, text] of lines.entries()) {
    // The one that gives most columns: a comma can also be in a name.
    const best = SEPARATORS.map((separator) => ({ separator, cells: cellsOf(text, separator), line })).filter((x) => isHeader(x.cells)).sort((a, b) => b.cells.length - a.cells.length)[0];
    if (best) return best;
  }
  return undefined;
}
export const isZmapTable = (cells: string[]): boolean => cells.some((c) => plain(c) === "saddr");

const EXPOSURE: Record<string, "exposed" | "restricted" | "internal"> = { exposed: "exposed", public: "exposed", internet: "exposed", external: "exposed", yes: "exposed", true: "exposed", ja: "exposed", restricted: "restricted", vpn: "restricted", internal: "internal", private: "internal" };

export function csvReader(found: Found, o: ReadOptions, zmap = false): Reader {
  const all = new Together(found, zmap ? o : {});
  const own = new Map((o.fields ?? []).flatMap((f) => [[plain(f.label), f.key], [plain(f.key), f.key]]));
  let head = "";
  let rows: Rows | undefined;
  const begin = () => {
    const table = zmap ? { separator: SEPARATORS.find((s) => (head.split("\n")[0] ?? "").includes(s)) ?? ",", line: 0 } : tableIn(head);
    if (!table) throw new FileError("noColumns");
    let columns: ({ column: Column } | { field: string } | string | null)[] | undefined;
    // Lines before the names, such as the title of the table, are left out.
    const from = head.split("\n").slice(0, table.line).reduce((n, l) => n + l.length + 1, 0);
    rows = new Rows(
      table.separator,
      (cells) => {
        if (!columns) {
          if (zmap) return void (columns = cells.map((c) => c.replace(/^\uFEFF/, "").trim()));
          columns = cells.map((c) => {
            const name = plain(c);
            // A field somebody made comes first: it may be called Region too.
            const field = own.get(name);
            return field ? { field } : NAMED.has(name) ? { column: NAMED.get(name)! } : name ? null : "";
          });
          const others = cells.filter((_, i) => columns![i] === null).map((c) => c.trim().slice(0, 60));
          if (others.length) found.note("columns", others.length, others.slice(0, 10).join(", "));
          return;
        }
        if (zmap) return zmapRow(found, all, Object.fromEntries(columns.map((c, i) => [String(c), cells[i]])));
        const row: Partial<Record<Column, string>> = {};
        const fields: Record<string, string> = {};
        for (const [i, c] of columns.entries()) {
          const v = cells[i]?.trim();
          if (!v || !c || typeof c === "string") continue;
          if ("field" in c) fields[c.field] = v;
          else row[c.column] ??= v;
        }
        one(found, all, row, fields);
      },
      () => found.note("cutOff"),
    );
    rows.feed(head.slice(from));
    head = "";
  };
  return {
    feed(text) {
      if (rows) return rows.feed(text);
      head += text;
      // Enough to see the names of the columns.
      if (head.length > 64 * 1024) begin();
    },
    end() {
      if (!rows) begin();
      rows!.end();
      all.done();
    },
  };
}

/** 10.42.1.5/32 is one address, and so is 10.42.1.6/24: how a machine's own address is written, with the size of its network. */
function withMask(value: string): string | null {
  const network = parseNetwork(value);
  const ip = network && parseIp(value.replace(/\s*\/.*$/, ""));
  return ip && (network.first === network.last || ip.key !== network.first) ? ip.text : null;
}
/** 04.06.2026, and with a time: the day comes first when there are dots between. 04/06/2026 can be two dates, so it is none. */
const dateOf = (said: string | undefined): string | undefined => time(said?.replace(/^(\d{1,2})\.(\d{1,2})\.(\d{4})(?=$|[ T,])[ T,]*/, (_, d: string, m: string, y: string) => `${y}-${m.padStart(2, "0")}-${d.padStart(2, "0")} `).trim());

function subject(row: Partial<Record<Column, string>>): { type: AssetType; value: string; place?: ReturnType<typeof placeOf> } | null {
  const said = row.type?.toLowerCase();
  const type = isAssetType(said) ? said : undefined;
  const value = row.value ?? row.ip ?? row.host ?? row.url ?? row.subnet ?? row.domain ?? row.hostname;
  const ip = value && value !== row.subnet ? withMask(value) : null;
  if (type) return value || row.name ? { type, value: ((type === "ip" && ip) || (value ?? row.name)!).slice(0, 300), place: value ? placeOf(value) : null } : null;
  if (!value) return null;
  if (ip) return { type: "ip", value: ip };
  const network = parseNetwork(value);
  if (network) return { type: "network", value: network.text };
  const place = placeOf(value);
  return place && { type: place.type, value: place.value, place };
}

function one(found: Found, all: Together, row: Partial<Record<Column, string>>, fields: Record<string, string>): void {
  const about = subject(row);
  if (!about) return found.note("badLines", 1, row.value ?? row.ip ?? row.host ?? row.name);
  const seen = dateOf(row.seen);
  if (row.seen && !seen) found.note("dates", 1, row.seen);
  const b = all.at(about.type, about.type === "ip" ? (parseIp(about.value)?.text ?? about.value) : about.value, seen, row.network?.trim().toLowerCase());
  if (!b) return;
  const { asset } = b;
  const set = <K extends keyof AssetReport>(key: K, v: AssetReport[K] | undefined) => {
    if (v !== undefined) asset[key] = v;
  };
  set("name", words(row.name, 300));
  set("externalId", words(row.id, 300));
  set("network", words(row.network, 120));
  set("system", words(row.system));
  set("environment", words(row.environment, 80));
  set("owner", words(row.owner));
  set("team", words(row.team));
  set("os", words(row.os));
  // Which of them stands for the asset, the others are its names.
  const names = [row.hostname, row.domain, row.host].filter((n): n is string => !!n && !!domainKey(n) && domainKey(n) !== b.asset.value);
  if (names.length && about.type !== "network") {
    asset.hostname = words(row.hostname ?? names[0], 253);
    for (const n of names) if (isDomain(n)) b.names.add(domainKey(n)!);
  }
  const tags = texts(row.tags?.split(/[;,|]/), 50, 60);
  if (tags.length) asset.tags = [...new Set([...(asset.tags ?? []), ...tags])].slice(0, 50);
  const asn = whole(row.asn?.replace(/^as/i, ""), 4_294_967_295);
  const hosting = { ...(words(row.provider) && { provider: words(row.provider) }), ...(words(row.region, 100) && { region: words(row.region, 100) }), ...(asn !== undefined && { asn }), ...(words(row.country, 60) && { country: words(row.country, 60) }) };
  if (Object.keys(hosting).length) asset.hosting = { ...asset.hosting, ...hosting };
  const level = EXPOSURE[row.exposure?.toLowerCase() ?? ""];
  if (level) asset.exposure = [{ level }];
  if (Object.keys(fields).length) asset.fields = { ...asset.fields, ...fields };
  ports(all, b, row, about.place, seen);
}

/** "443", "22, 80" or "443/tcp", and the port of a URL. */
function ports(all: Together, b: Building, row: Partial<Record<Column, string>>, place: ReturnType<typeof placeOf> | undefined, seen: string | undefined): void {
  const listed = (row.port ?? "").split(/[\s,;]+/).flatMap((p) => {
    const [, number, kind] = /^(\d{1,5})(?:\/(tcp|udp|sctp))?$/i.exec(p) ?? [];
    const n = port(number);
    return n === undefined ? [] : [{ n, kind: transport(kind) }];
  });
  const those = listed.length ? listed : place?.port !== undefined ? [{ n: place.port, kind: undefined }] : [];
  const state = row.state?.toLowerCase();
  const tls = /^(?:yes|true|1|ja)$/i.test(row.tls ?? "") || (place?.tls && those[0]?.n === place.port) || undefined;
  for (const { n, kind } of those) {
    const about: Partial<Service> = those.length === 1 ? { name: words(row.service, 100), product: words(row.product), version: words(row.version, 100), tls } : {};
    all.service(b, n, kind ?? transport(row.transport) ?? "tcp", { state: state === "closed" || state === "filtered" ? state : "open", observedAt: seen, ...about });
  }
}
