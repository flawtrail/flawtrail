// Runs inside the sandbox before the plugin's own code and builds `flawtrail`
// from the few functions the thread provides. There is nothing to protect in
// here: a plugin that breaks its own copy only breaks itself. What it may do
// is decided on the other side, for every call.
(() => {
  "use strict";
  const { __call, __sync, __log, __context } = globalThis;
  for (const k of ["__call", "__sync", "__log", "__context"]) delete globalThis[k];
  const { parse, stringify } = JSON;
  const context = parse(__context);

  class FlawtrailError extends Error {
    constructor(message, code) {
      super(message);
      this.name = "FlawtrailError";
      this.code = code;
    }
  }
  const open = (json) => {
    const r = parse(json);
    if (r.error) throw new FlawtrailError(r.error.message, r.error.code);
    return r.value;
  };
  const call = async (method, ...args) => open(await __call(method, stringify(args)));
  const sync = (name, text) => open(__sync(name, String(text)));
  const group = (name, methods) => Object.freeze(Object.fromEntries(methods.map((m) => [m, (...args) => call(`${name}.${m}`, ...args)])));

  const show = (v) => {
    if (typeof v === "string") return v;
    if (v instanceof Error) return `${v.name}: ${v.message}`;
    try {
      return stringify(v) ?? String(v);
    } catch {
      return String(v);
    }
  };
  const log = (level) => (...parts) => __log(level, parts.map(show).join(" "));

  const flawtrail = Object.freeze({
    api: 1,
    plugin: Object.freeze(context.plugin),
    settings: Object.freeze(context.settings),
    person: context.person && Object.freeze(context.person),
    organisation: context.organisation,
    url: (path) => context.origin + (String(path).startsWith("/") ? path : `/${path}`),
    engagements: group("engagements", ["list", "get", "create"]),
    people: group("people", ["list", "away", "syncAway"]),
    systems: group("systems", ["list", "get"]),
    findings: group("findings", ["list", "get", "update", "requestRetest"]),
    evidence: group("evidence", ["list"]),
    report: group("report", ["get"]),
    comments: group("comments", ["add"]),
    requests: group("requests", ["list"]),
    schedules: group("schedules", ["start"]),
    notes: group("notes", ["add"]),
    triage: group("triage", ["add", "accept"]),
    inbox: group("inbox", ["add", "list"]),
    templates: group("templates", ["add"]),
    storage: group("storage", ["get", "set", "add", "delete", "list"]),
    secrets: group("secrets", ["has", "matches", "sign", "verify"]),
    files: Object.freeze({
      // It comes in parts, so nobody on the way has to hold a large file several times.
      text: async (name) => {
        const parts = [];
        for (let from = 0; from !== null; ) {
          const part = await call("files.part", name, from);
          parts.push(part.text);
          from = part.next;
        }
        return parts.join("");
      },
    }),
    fetch: async (url, options = {}) => {
      const { body, ...rest } = options;
      const json = body !== undefined && body !== null && typeof body !== "string";
      const r = await call("http.fetch", url, { ...rest, body: json ? stringify(body) : (body ?? null), json });
      return Object.freeze({ ...r, ok: r.status >= 200 && r.status < 300, json: () => parse(r.text) });
    },
    xml: (text) => sync("xml", text),
    sha256: (text) => sync("sha256", text),
    sleep: (ms) => call("sleep", ms),
    log: Object.freeze({ info: log("info"), warn: log("warn"), error: log("error") }),
  });

  globalThis.console = Object.freeze({ log: log("info"), info: log("info"), debug: log("info"), warn: log("warn"), error: log("error") });
  globalThis.btoa = (s) => sync("btoa", s);
  globalThis.atob = (s) => sync("atob", s);

  // Enough of URL for building and reading addresses.
  class URLSearchParams {
    #list = [];
    constructor(init = "") {
      if (typeof init === "string") {
        for (const part of init.replace(/^\?/, "").split("&")) {
          if (!part) continue;
          const [k, ...v] = part.split("=");
          this.#list.push([k, v.join("=")].map((x) => decodeURIComponent(x.replace(/\+/g, " "))));
        }
      } else for (const [k, v] of init[Symbol.iterator] ? init : Object.entries(init)) this.append(k, v);
    }
    append(k, v) { this.#list.push([String(k), String(v)]); }
    set(k, v) { this.delete(k); this.append(k, v); }
    delete(k) { this.#list = this.#list.filter(([x]) => x !== k); }
    get(k) { return this.#list.find(([x]) => x === k)?.[1] ?? null; }
    getAll(k) { return this.#list.filter(([x]) => x === k).map(([, v]) => v); }
    has(k) { return this.#list.some(([x]) => x === k); }
    [Symbol.iterator]() { return this.#list[Symbol.iterator](); }
    toString() { return this.#list.map((kv) => kv.map(encodeURIComponent).join("=")).join("&"); }
  }
  class URL {
    /** null instead of an error. */
    static parse(url, base) {
      try {
        return new URL(url, base);
      } catch {
        return null;
      }
    }
    constructor(url, base) {
      Object.assign(this, open(__sync("url", stringify([String(url), base === undefined ? null : String(base)]))));
      this.searchParams = new URLSearchParams(this.search);
    }
    toString() {
      const q = this.searchParams.toString();
      return `${this.protocol}//${this.host}${this.pathname}${q ? `?${q}` : ""}${this.hash}`;
    }
    get href() { return this.toString(); }
    toJSON() { return this.toString(); }
  }
  Object.assign(globalThis, { URL, URLSearchParams });

  const GROUPS = { event: "events", schedule: "schedules", action: "actions", panel: "panels", widget: "widgets", call: "calls", check: "checks", importer: "importers", exporter: "exporters", hook: "hooks", tool: "tools", review: "reviews" };
  globalThis.__run = async (kind, name, input) => {
    const plugin = globalThis.__plugin?.default;
    if (!plugin || typeof plugin !== "object") throw new Error("The plugin has no default export. End it with export default definePlugin({ … }).");
    const handlers = plugin[GROUPS[kind]];
    if (!handlers || !Object.hasOwn(handlers, name) || typeof handlers[name] !== "function") {
      const e = new Error(`The plugin has no ${kind} called "${name}".`);
      e.name = "MissingHandler";
      throw e;
    }
    return stringify((await handlers[name](parse(input), flawtrail)) ?? null);
  };
})();
