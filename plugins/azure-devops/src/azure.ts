import type { FetchResponse, Flawtrail } from "@flawtrail/plugin-kit";
import { paragraph, text, type Node } from "../../jira/src/markdown.ts";
import { ASK } from "../../shared/src/api.ts";
import { line } from "../../shared/src/text.ts";
import { caller, jsonIn, linesIn, listIn, setting, stageOf, TrackerError, valuesFor, type NewTicket, type Ticket, type Tracker } from "../../shared/src/tracker.ts";
import { REST } from "../../shared/src/write-up.ts";
import { toHtml } from "./html.ts";

// Azure DevOps Services and Server: the same API at another address.
// https://learn.microsoft.com/en-us/rest/api/azure/devops/wit/

/** The version that Services and every Server since 2020 know. */
const VERSION = "api-version=6.0";
/** Room for a finding's text in the limit of a million characters for a field. */
const LONGEST = 900_000;
/** The most that can be asked for at once. */
const BATCH = 200;
const FIELDS = ["System.WorkItemType", "System.TeamProject", "System.State", "System.Reason", "System.AssignedTo"];
const PRIORITY = "Microsoft.VSTS.Common.Priority";
const SEVERITY = "Microsoft.VSTS.Common.Severity";
/** Where a bug has its text. Its form doesn't show the description. */
const STEPS = "Microsoft.VSTS.TCM.ReproSteps";
/** Azure DevOps' own groups of states, the same in every process. "Resolved" is fixed, but not checked yet. */
const CATEGORIES: Record<string, "progress" | "done"> = { InProgress: "progress", Resolved: "done", Completed: "done" };

interface RawItem {
  id: number;
  fields?: Record<string, unknown>;
}
interface RawType {
  name: string;
  fields?: { referenceName: string; name: string }[];
}
type Change = { op: "add"; path: string; value: unknown };

export function azure(flawtrail: Flawtrail): Tracker {
  const project = setting(flawtrail, "project");
  const base = baseOf(setting(flawtrail, "site"), project);
  const type = setting(flawtrail, "type");
  const states = { progress: listIn(setting(flawtrail, "progress")), done: listIn(setting(flawtrail, "done")) };
  const call = caller(flawtrail, "Azure DevOps", { basic: ["", "token"] });
  const inProject = (name: string) => `${base}/${encodeURIComponent(name)}`;
  const typeAt = (of: string, name: string) => `${inProject(of)}/_apis/wit/workitemtypes/${encodeURIComponent(name)}`;

  async function request<T>(url: string, o: { method?: "POST" | "PATCH"; body?: unknown; changes?: Change[] } = {}): Promise<T> {
    const answer = await call(`${url}${url.includes("?") ? "&" : "?"}${VERSION}`, {
      method: o.method,
      ...(o.changes ? { body: JSON.stringify(o.changes), headers: { "content-type": "application/json-patch+json" } } : { body: o.body }),
    });
    const json = jsonIn(answer);
    if (!answer.ok || answer.status === 203 || !json || typeof json !== "object") throw explain(answer, json);
    return json as T;
  }

  /** The states of a type, by the group they are in. Another project can have others. */
  const known = new Map<string, Promise<Map<string, string>>>();
  const categories = (of: string, name: string) => {
    const at = typeAt(of, name);
    const asked =
      known.get(at) ??
      request<{ value: { name: string; category: string }[] }>(`${at}/states`).then(
        ({ value }) => new Map(value.map((s) => [s.name, s.category])),
        (e) => {
          // A type that was taken away since. Its items still have a state, only no group.
          if (e instanceof TrackerError && e.status === 404) return new Map<string, string>();
          throw e;
        },
      );
    known.set(at, asked);
    return asked;
  };

  /** Which group the state of this work item is in, when the settings don't say it all. */
  const groupOf = async ({ fields = {} }: RawItem): Promise<string> => {
    if (states.progress.length && states.done.length) return "";
    return (await categories(String(fields["System.TeamProject"] ?? project), String(fields["System.WorkItemType"] ?? type))).get(String(fields["System.State"])) ?? "";
  };
  function show({ id, fields = {} }: RawItem, group: string): Ticket {
    const word = (field: string, longest = 100) => line(fields[field], longest);
    const state = word("System.State");
    const own = CATEGORIES[group];
    // A setting that is filled in takes the place of the groups for its half.
    const stage = stageOf([state], states, own && !states[own].length ? own : "other");
    const reason = word("System.Reason");
    const who = fields["System.AssignedTo"];
    return {
      id: String(id),
      name: `${word("System.WorkItemType") || "Work item"} ${id}`,
      url: `${inProject(word("System.TeamProject", 200) || project)}/_workitems/edit/${id}`,
      // "Closed (Rejected)", but not "Done (Moved to state Done)".
      status: stage === "done" && reason && !reason.includes(state) ? `${state} (${reason})` : state,
      stage,
      assignee: line(who && typeof who === "object" ? (who as { displayName?: unknown }).displayName : String(who ?? "").replace(/\s*<[^<>]*>$/, ""), 100),
    };
  }
  const read = async (raw: RawItem) => show(raw, await groupOf(raw));

  async function get(id: string): Promise<Ticket | null> {
    try {
      return await read(await request<RawItem>(`${base}/_apis/wit/workitems/${id}?fields=${FIELDS.join(",")}`));
    } catch (e) {
      if (e instanceof TrackerError && e.status === 404) return null;
      throw e;
    }
  }

  /** The fields of the settings, for this kind of work item. */
  async function changes({ title, content, severity, mark }: Omit<NewTicket, "mark"> & { mark?: string }): Promise<Change[]> {
    const { name, fields = [] } = await request<RawType>(typeAt(project, type));
    const has = (field: string) => fields.some((f) => f.referenceName === field);
    const values = new Map<string, unknown>();

    const [priority, level] = valuesFor(severity, setting(flawtrail, "severity"));
    if (priority && has(PRIORITY)) values.set(PRIORITY, Number.isInteger(Number(priority)) ? Number(priority) : priority);
    if (level && has(SEVERITY)) values.set(SEVERITY, level);
    for (const [asked, value] of linesIn(setting(flawtrail, "fields"))) {
      const field = fields.find((f) => [f.referenceName, f.name].some((n) => n.toLowerCase() === asked.toLowerCase()));
      if (!field) throw new TrackerError(`${name} has no field “${line(asked, 80)}”. Change “Other fields” in the settings. ${ASK}`, 400);
      values.set(field.referenceName, value);
    }
    const area = setting(flawtrail, "areaPath").replaceAll("/", "\\").replace(/^\\+|\\+$/g, "");
    if (area) values.set("System.AreaPath", area.split("\\")[0]!.toLowerCase() === project.toLowerCase() ? area : `${project}\\${area}`);
    const tags = [...setting(flawtrail, "tags").split(/[,;]/).map((t) => t.trim()).filter(Boolean), ...(mark ? [mark] : [])];
    if (tags.length) values.set("System.Tags", tags.join("; "));
    values.set("System.Title", line(title, 250));
    values.set(has(STEPS) ? STEPS : "System.Description", fit(content));
    return [...values].map(([field, value]) => ({ op: "add", path: `/fields/${field}`, value }));
  }
  const send = (fields: Change[], query = "") => request<RawItem>(`${inProject(project)}/_apis/wit/workitems/$${encodeURIComponent(type)}${query}`, { method: "POST", changes: fields });

  return {
    name: "Azure DevOps",
    place: `the project ${project}`,

    refIn(ticket) {
      const short = /^AB#(\d{1,9})$/i.exec(ticket.trim())?.[1];
      if (short) return short;
      const url = URL.parse(ticket.trim());
      if (!url || !isUnder(url, base)) return null;
      return /\/_workitems\/edit\/(\d{1,9})(?:\/|$)/i.exec(url.pathname)?.[1] ?? /^\d{1,9}$/.exec(url.searchParams.get("workitem") ?? "")?.[0] ?? null;
    },
    linkTo: (id) => `${inProject(project)}/_workitems/edit/${id}`,
    fieldFor: ({ id, url }) => (url.length <= 300 ? url : `AB#${id}`),

    get,

    async many(ids) {
      const found = new Map<string, Ticket>();
      for (let i = 0; i < ids.length; i += BATCH) {
        // "Omit" leaves out what isn't there. Without it, one deleted item fails all of them.
        const { value } = await request<{ value: (RawItem | null)[] }>(`${base}/_apis/wit/workitemsbatch`, { method: "POST", body: { ids: ids.slice(i, i + BATCH).map(Number), fields: FIELDS, errorPolicy: "Omit" } });
        for (const raw of value) if (raw?.fields) found.set(String(raw.id), await read(raw));
      }
      return found;
    },

    async marked(mark) {
      const query = `SELECT [System.Id] FROM WorkItems WHERE [System.Tags] CONTAINS '${mark.replaceAll("'", "''")}' ORDER BY [System.Id]`;
      const { workItems } = await request<{ workItems?: { id: number }[] }>(`${base}/_apis/wit/wiql?$top=1`, { method: "POST", body: { query } });
      return workItems?.[0] ? get(String(workItems[0].id)) : null;
    },

    async create(ticket) {
      const made = await send(await changes(ticket));
      if (!made.id) throw new TrackerError("Azure DevOps didn't say which work item it created.", 200);
      // It is there now. If the states can't be read, the next look does that.
      return { ticket: show(made, await groupOf(made).catch(() => "")), left: "" };
    },

    async comment(id, content) {
      await request(`${base}/_apis/wit/workitems/${id}`, { method: "PATCH", changes: [{ op: "add", path: "/fields/System.History", value: fit(content) }] });
    },

    async check() {
      const fields = await changes({ title: "Flawtrail tries the connection", content: [paragraph(text("Nothing is created."))], severity: "high" });
      await send(fields, "?validateOnly=true");
      const there = [...(await categories(project, type)).keys()];
      const wrong = [...states.progress, ...states.done].filter((s) => !there.some((t) => t.toLowerCase() === s.toLowerCase()));
      if (wrong.length) throw new Error(`${type} has no state ${wrong.map((w) => `“${line(w, 40)}”`).join(" or ")}. It has ${there.join(", ")}. ${ASK}`.slice(0, 600));
      return `Flawtrail can create a ${type} in ${project}.`;
    },

    idIn(message) {
      const { eventType, resource } = (message ?? {}) as { eventType?: unknown; resource?: { id?: unknown; workItemId?: unknown } | null };
      if (typeof eventType !== "string" || !eventType.startsWith("workitem.")) return null;
      // In an update, "id" can be the number of the update.
      const id = Number(resource?.workItemId ?? resource?.id);
      return Number.isInteger(id) && id > 0 ? String(id) : null;
    },
  };
}

/** The address up to the organisation or collection. People paste the address of the page they have open. */
function baseOf(site: string, project: string): string {
  const url = new URL(site);
  const [page, ...rest] = url.pathname.split("/_");
  const parts = page!.split("/").filter(Boolean);
  if (url.hostname === "dev.azure.com") {
    if (!parts[0]) throw new TrackerError(`The address has no organisation in it. It looks like https://dev.azure.com/your-organisation. ${ASK}`, 400);
    return `${url.origin}/${parts[0]}`;
  }
  if (url.hostname.endsWith(".visualstudio.com")) return url.origin;
  if (rest.length && parts.length > 1 && decodeURIComponent(parts.at(-1)!).toLowerCase() === project.toLowerCase()) parts.pop();
  return [url.origin, ...parts].join("/");
}

/** The two addresses of an organisation in the cloud, dev.azure.com/acme and acme.visualstudio.com, are the same one. */
const oneName = (url: URL) => {
  const old = /^([^.]+)\.visualstudio\.com$/.exec(url.hostname)?.[1];
  return `${(old ? `https://dev.azure.com/${old}${url.pathname}` : url.origin + url.pathname).toLowerCase().replace(/\/$/, "")}/`;
};
const isUnder = (url: URL, base: string) => oneName(url).startsWith(oneName(new URL(base)));

/** As much as fits. */
function fit(nodes: Node[]): string {
  let out = "";
  for (const node of nodes) {
    const next = toHtml([node]);
    if (out.length + next.length > LONGEST) return out + toHtml([paragraph(text(REST))]);
    out += next;
  }
  return out;
}

/** What went wrong and what to do about it, with Azure DevOps' own words where they help. */
function explain(answer: FetchResponse, json: unknown): TrackerError {
  const { status, headers } = answer;
  const said = line((json as { message?: unknown } | null)?.message, 2000);
  const says = said && ` Azure DevOps says: ${line(said, 300)}`;
  const to = status >= 300 && status < 400 ? (headers.location ?? "") : "";
  // A token that isn't good gets the sign-in page, often with a status that says all is well.
  if (status === 401 || status === 203 || /_signin|login\.microsoftonline\.com/i.test(to) || (!json && /_signin|<title>[^<]*sign[ -]?in/i.test(answer.text)))
    return new TrackerError(`Azure DevOps doesn't accept the token. It may be wrong, expired, or made for another organisation. ${ASK}`, 401);
  if (to) return new TrackerError(`The address sends requests on to ${line(URL.parse(to)?.origin ?? to, 100)}. Fill in the address you end up at. ${ASK}`, 400);
  if (answer.ok) return new TrackerError(`The address answers, but not like Azure DevOps. ${ASK}`, status);

  const fields = [...said.matchAll(/Rule Error for field (.+?)\. Error code: ([^.]*)/g)].map(([, field, codes]) => ({ field, missing: /InvalidEmpty/.test(codes!) }));
  if (fields.length) {
    const names = fields.map((f) => `“${f.field}”`).join(", ");
    return new TrackerError(fields.every((f) => f.missing) ? `The project wants something in ${names}. Fill it in under “Other fields” in the settings. ${ASK}` : `The project doesn't take the value for ${names}. ${ASK}${says}`, status);
  }
  if (/TF401347|Invalid tree name/i.test(said)) return new TrackerError(`The project has no such area path. Write it as Azure DevOps shows it, such as Security\\Web. ${ASK}`, status);
  if (/VS402323|WorkItemTypeNotFound/i.test(answer.text)) return new TrackerError(`The project has no work item type with that name, or the token may not see it. Write it as Azure DevOps shows it, such as Bug, Issue or Task. ${ASK}`, status);
  if (/TF200016|ProjectDoesNotExist/i.test(answer.text)) return new TrackerError(`Azure DevOps has no project with that name, or the token may not see it. ${ASK}`, status);
  const reasons: Record<number, string> = {
    400: "Azure DevOps refused this.",
    403: "The token or its account may not do this. The token needs “Work Items: Read & write”, and the account has to be able to change work items in the project.",
    404: `Azure DevOps can't find this, or the token may not see it. ${ASK}`,
  };
  return new TrackerError(`${reasons[status] ?? `Azure DevOps answered with status ${status}.`}${says}`, status);
}
