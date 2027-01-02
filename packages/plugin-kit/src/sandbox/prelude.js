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

  // Bytes stay with Flawtrail. In here is only what to call them by.
  const held = new WeakSet();
  const hold = ({ bytes, size, sha256 }) => {
    const b = Object.freeze({ bytes, size, sha256 });
    held.add(b);
    return b;
  };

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
    engagements: group("engagements", ["list", "get", "create", "syncScope", "leaveScope"]),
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
    inbox: group("inbox", ["add", "list", "attach", "dismiss"]),
    inventory: group("inventory", ["source", "targets", "report", "serviceStates", "observe"]),
    templates: group("templates", ["add"]),
    documents: group("documents", ["list"]),
    storage: group("storage", ["get", "set", "add", "delete", "list"]),
    secrets: group("secrets", ["has", "matches", "sign", "verify"]),
    keys: Object.freeze({
      ...group("keys", ["public", "sign", "verify"]),
      encrypt: async (recipient, content) => hold(await call("keys.encrypt", recipient, content)),
      decrypt: async (key, bytes) => {
        const { content, recipient } = await call("keys.decrypt", key, bytes);
        return Object.freeze({ content: hold(content), recipient });
      },
    }),
    bytes: Object.freeze({
      ...group("bytes", ["read", "drop"]),
      ...Object.fromEntries(["from", "join", "slice"].map((m) => [m, async (...args) => hold(await call(`bytes.${m}`, ...args))])),
    }),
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
      const bytes = held.has(body);
      const json = !bytes && body !== undefined && body !== null && typeof body !== "string";
      const r = await call("http.fetch", url, { ...rest, body: json ? stringify(body) : (body ?? null), json });
      return Object.freeze({ ...r, ok: r.status >= 200 && r.status < 300, bytes: r.bytes ? hold(r.bytes) : null, json: () => parse(r.text) });
    },
    xml: (text) => sync("xml", text),
    sha256: (text) => sync("sha256", text),
    uuid: () => sync("uuid", ""),
    cvss: (vector) => sync("cvss", vector),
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
