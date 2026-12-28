import type { FetchResponse, Flawtrail } from "@flawtrail/plugin-kit";
import { ASK } from "../../shared/src/api.ts";
import { line } from "../../shared/src/text.ts";
import { caller, jsonIn, linesIn, listIn, setting, stageOf, TrackerError, valuesFor, type Ticket, type Tracker } from "../../shared/src/tracker.ts";
import { REST } from "../../shared/src/write-up.ts";
import { plain, toText } from "./plain.ts";

// The Table API, for a record in any table.
// https://www.servicenow.com/docs/r/api-reference/rest-apis/c_TableAPI.html
//
// ServiceNow is quiet about what it doesn't know: it leaves out a field that a
// table doesn't have, and the part of a query that has one, which can then find
// any record. So every answer is compared with what was asked for.

/** Asked for in the address, which has room for 4,000 characters. */
const BATCH = 80;
/** The length of a short description. */
const TITLE = 160;
const NAME = /^[a-z][a-z0-9_]*$/;
const ID = /^[0-9a-f]{32}$/;
/** INC0010023. Every table has letters of its own. */
const NUMBER = /^[A-Z][A-Z_]{1,11}\d{4,}$/;

/** A field as it is stored, and as people see it. */
interface Value {
  value: string;
  shown: string;
}
type RawRecord = Record<string, unknown>;

export function serviceNow(flawtrail: Flawtrail): Tracker {
  const site = new URL(setting(flawtrail, "site")).origin;
  const user = setting(flawtrail, "user");
  const withKey = setting(flawtrail, "signIn") === "key";
  if (!withKey && !user) throw new TrackerError(`Signing in with a password needs a user name. ${ASK}`, 400);
  const field = (key: string) => {
    const name = setting(flawtrail, key).toLowerCase();
    if (!NAME.test(name)) throw new TrackerError(`“${line(name, 60)}” in the settings isn't the name of a table or field. Use the name and not the label, such as incident or work_notes. ${ASK}`, 400);
    return name;
  };
  const table = field("table");
  const [state, mark, notes] = [field("state"), field("mark"), field("notes")];
  const states = { progress: listIn(setting(flawtrail, "progress")), done: listIn(setting(flawtrail, "done")) };
  const NEEDED = ["sys_id", "number", state, "assigned_to", mark];
  const call = caller(flawtrail, "ServiceNow", withKey ? { header: ["x-sn-apikey", "secret"] } : { basic: [user, "secret"] });

  async function request<T>(path: string, query: Record<string, string | number>, o: { method?: "POST" | "PATCH"; body?: unknown } = {}): Promise<T> {
    const asked = Object.entries(query).map(([k, v]) => `${k}=${encodeURIComponent(v)}`);
    const answer = await call(`${site}/api/now/table/${path}?${asked.join("&")}`, o);
    const json = jsonIn(answer) as { result?: unknown } | null;
    if (!answer.ok || !json || typeof json.result !== "object" || !json.result) throw explain(answer, json, table);
    return json.result as T;
  }
  const VIEW = { sysparm_display_value: "all", sysparm_exclude_reference_link: "true" };
  const search = (query: string, limit: number) => request<RawRecord[]>(table, { sysparm_query: query, sysparm_fields: NEEDED.join(","), sysparm_limit: limit, ...VIEW });

  const linkTo = (ref: string) => `${site}/nav_to.do?uri=${encodeURIComponent(`${table}.do?${ID.test(ref) ? `sys_id=${ref}` : `sysparm_query=number=${ref}`}`)}`;
  function read(raw: RawRecord): Ticket {
    const id = valueOf(raw.sys_id).value;
    const at = valueOf(raw[state]);
    return {
      id,
      name: line(valueOf(raw.number).value, 60) || `${table} ${id.slice(0, 8)}`,
      url: linkTo(id),
      status: line(at.shown || at.value, 100) || "Unknown",
      stage: stageOf([at.value, at.shown], states),
      assignee: line(valueOf(raw.assigned_to).shown, 100),
    };
  }

  async function get(ref: string): Promise<Ticket | null> {
    if (!ID.test(ref)) {
      const [raw] = await search(`number=${ref}`, 1);
      return raw && valueOf(raw.number).value === ref ? read(raw) : null;
    }
    try {
      return read(await request<RawRecord>(`${table}/${ref}`, { sysparm_fields: NEEDED.join(","), ...VIEW }));
    } catch (e) {
      if (e instanceof TrackerError && e.status === 404) return null;
      throw e;
    }
  }

  /** A group by its name, or by its sys_id. */
  async function groupId(): Promise<string> {
    const group = setting(flawtrail, "group");
    if (!group || ID.test(group)) return group;
    const found = group.includes("^") ? [] : await request<RawRecord[]>("sys_user_group", { sysparm_query: `name=${group}^active=true`, sysparm_fields: "sys_id,name", sysparm_limit: 5, ...VIEW });
    const same = found.find((g) => valueOf(g.name).value.toLowerCase() === group.toLowerCase());
    if (!same) throw new TrackerError(`ServiceNow has no active group “${line(group, 80)}”, or the account may not see it. ${ASK}`, 400);
    return valueOf(same.sys_id).value;
  }

  const noField = (name: string) => new TrackerError(`The table ${table} has no field ${name}, or the account may not read it. ${ASK}`, 400);

  return {
    name: "ServiceNow",
    place: `the table ${table}`,

    refIn(ticket) {
      const typed = ticket.trim();
      const number = typed.toUpperCase();
      if (NUMBER.test(number)) return number;
      const url = URL.parse(typed);
      if (url?.origin !== site) return null;
      // In the newer screens one address is packed into the other, sometimes twice.
      let rest = url.pathname + url.search;
      for (let i = 0; i < 3 && rest.includes("%"); i++) {
        try {
          rest = decodeURIComponent(rest);
        } catch {
          return null;
        }
      }
      const [, of, id] = /(?:^|[/=])([a-z][a-z0-9_]*)(?:\.do\?(?:[^/?]*&)?sys_id=|\/)([0-9a-f]{32})(?![0-9a-f])/.exec(rest) ?? [];
      return of === table && id ? id : null;
    },
    linkTo,
    fieldFor: ({ name, url }) => (NUMBER.test(name) ? name : url.slice(0, 300)),

    get,

    async many(refs) {
      const found = new Map<string, Ticket>();
      for (let i = 0; i < refs.length; i += BATCH) {
        const some = refs.slice(i, i + BATCH);
        const [ids, numbers] = [some.filter((r) => ID.test(r)), some.filter((r) => !ID.test(r))];
        const query = [ids.length && `sys_idIN${ids.join(",")}`, numbers.length && `numberIN${numbers.join(",")}`].filter(Boolean).join("^OR");
        for (const raw of await search(query, some.length)) {
          const ticket = read(raw);
          for (const name of [ticket.id, valueOf(raw.number).value]) if (some.includes(name)) found.set(name, ticket);
        }
      }
      return found;
    },

    async marked(wanted) {
      const [raw] = await search(`${mark}=${wanted}^ORDERBYsys_created_on`, 1);
      // Without the field there would be a second ticket after an answer that got lost.
      if (raw && !(mark in raw)) throw noField(mark);
      return raw && valueOf(raw[mark]).value === wanted ? read(raw) : null;
    },

    async create(ticket) {
      const [impact, urgency] = valuesFor(ticket.severity, setting(flawtrail, "severity"));
      const group = await groupId();
      const body: Record<string, string> = {
        ...(impact && { impact }),
        ...(urgency && { urgency }),
        ...(group && { assignment_group: group }),
      };
      for (const [name, value] of linesIn(setting(flawtrail, "fields"))) {
        if (!NAME.test(name)) throw new TrackerError(`“${line(name, 60)}” under “Other fields” in the settings isn't the name of a field. Use the name and not the label, such as contact_type. ${ASK}`, 400);
        body[name] = value;
      }
      Object.assign(body, { short_description: plain(line(ticket.title, TITLE)).slice(0, TITLE), description: fit(toText(ticket.content), Number(flawtrail.settings.longest) || 4000), [mark]: ticket.mark });
      const raw = await request<RawRecord>(table, { sysparm_fields: [...new Set([...NEEDED, ...Object.keys(body)])].join(","), ...VIEW }, { method: "POST", body });
      if (!ID.test(valueOf(raw.sys_id).value)) throw new TrackerError("ServiceNow didn't say which record it created.", 200);
      const left = Object.keys(body).filter((name) => body[name] && !valueOf(raw[name]).value);
      return { ticket: read(raw), left: left.length ? `ServiceNow left out ${left.join(", ")}: ${table} doesn't have that, or the account may not fill it in.` : "" };
    },

    async comment(id, content) {
      const raw = await request<RawRecord>(`${table}/${id}`, { sysparm_fields: `sys_id,${notes}` }, { method: "PATCH", body: { [notes]: toText(content) } });
      if (!(notes in raw)) throw noField(notes);
    },

    async check() {
      await groupId();
      valuesFor("high", setting(flawtrail, "severity"));
      linesIn(setting(flawtrail, "fields"));
      const [raw] = await request<RawRecord[]>(table, { sysparm_fields: [...NEEDED, notes].join(","), sysparm_limit: 1, ...VIEW });
      const missing = raw && [state, mark, notes].find((name) => !(name in raw));
      if (missing) throw noField(missing);
      return `Flawtrail can read ${table} in ServiceNow.${raw ? "" : " It shows no records, so check that the account may see them."} Whether it can create a ticket shows with the first one.`;
    },

    idIn(message) {
      const { sys_id: id } = (message ?? {}) as { sys_id?: unknown };
      return typeof id === "string" && ID.test(id) ? id : null;
    },
  };
}

/** With both values asked for, a field is an object. An older instance can still send only the text. */
function valueOf(raw: unknown): Value {
  const { value, display_value: shown } = (raw && typeof raw === "object" ? raw : { value: raw, display_value: raw }) as { value?: unknown; display_value?: unknown };
  return { value: String(value ?? ""), shown: String(shown ?? value ?? "") };
}

function fit(text: string, longest: number): string {
  if (text.length <= longest) return text;
  const end = `…\n\n${REST}`;
  return text.slice(0, longest - end.length).toWellFormed() + end;
}

/** What went wrong and what to do about it, with ServiceNow's own words where they help. */
function explain(answer: FetchResponse, json: unknown, table: string): TrackerError {
  const { status, headers } = answer;
  const { message, detail } = ((json as { error?: unknown } | null)?.error ?? {}) as { message?: unknown; detail?: unknown };
  const said = line([message, detail].filter(Boolean).join(": "), 300);
  const says = said && ` ServiceNow says: ${said}`;
  const to = status >= 300 && status < 400 ? (headers.location ?? "") : "";
  if (to) return new TrackerError(`The address sends requests on to ${line(URL.parse(to)?.origin ?? to, 100)}. Fill in the address of the instance itself, such as https://your-instance.service-now.com. ${ASK}`, 400);
  if (answer.ok && said) return new TrackerError(`ServiceNow couldn't finish this.${says}`, status);
  if (answer.ok) return new TrackerError(`The address answers with a page instead of data. The instance may be asleep, or the address isn't the instance itself, such as https://your-instance.service-now.com. ${ASK}`, status);

  const wanted = /mandatory:? *(.+)$/i.exec(said)?.[1];
  if (wanted) return new TrackerError(`ServiceNow wants something in ${line(wanted, 200)}. Fill it in under “Other fields” in the settings. ${ASK}`, status);
  if (/invalid table/i.test(said)) return new TrackerError(`ServiceNow has no table ${table}. Use its name and not its label, such as incident. ${ASK}`, status);
  const reasons: Record<number, string> = {
    400: "ServiceNow refused this.",
    401: `ServiceNow doesn't accept the user and password, or the API key. ${ASK}`,
    403: `The ServiceNow account may not do this in ${table}. Somebody who manages ServiceNow can give it the right role.`,
    404: "ServiceNow can't find this, or the account may not see it.",
  };
  return new TrackerError(`${reasons[status] ?? `ServiceNow answered with status ${status}.`}${says}`, status);
}
