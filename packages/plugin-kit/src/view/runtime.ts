// Put into every plugin screen by Flawtrail, before the plugin's own script.
// Connects the screen to the page around it over a private message channel.
// Text rather than a file, so every bundler carries it along unchanged.
export const VIEW_RUNTIME = /* js */ String.raw`(() => {
  "use strict";
  // The browser's content policy has no say over these, and they reach other machines.
  for (const name of ["RTCPeerConnection", "webkitRTCPeerConnection", "mozRTCPeerConnection", "RTCIceTransport", "WebTransport"])
    Object.defineProperty(globalThis, name, { value: undefined, writable: false, configurable: false });
  let port;
  let next = 1;
  let measure = () => {};
  let save = null;
  let went = () => {};
  let exitFocus;
  const waiting = new Map();
  const ask = async (type, data) => {
    await ready;
    return new Promise((resolve, reject) => {
      const id = next++;
      waiting.set(id, { resolve, reject });
      port.postMessage({ type, id, ...data });
    });
  };
  const theme = ({ dark, colors }) => {
    const root = document.documentElement;
    root.style.colorScheme = dark ? "dark" : "light";
    root.dataset.theme = dark ? "dark" : "light";
    for (const [name, value] of Object.entries(colors)) root.style.setProperty(name, value);
  };
  // A screen that is a page has its content in the same column as other pages, and its scrollbar at the edge.
  const page = (p) => {
    if (!p) return;
    const root = document.documentElement;
    root.dataset.frame = "page";
    for (const name of ["gutter", "width", "top"]) root.style.setProperty("--sk-page-" + name, p[name] + "px");
  };
  // The page hands over its typeface: a screen can't fetch one.
  const typeface = async (data) => {
    const face = await new FontFace("Flawtrail", data, { weight: "100 900" }).load();
    document.fonts.clear();
    document.fonts.add(face);
    measure();
  };

  // A screen between other things is as tall as what is in it. The browser doesn't draw a frame that nobody
  // has scrolled to yet, and a ResizeObserver waits for that: alone, the screen would grow under the pointer.
  const fit = () => {
    const root = document.documentElement;
    let said = 0;
    measure = () => {
      const height = Math.ceil(root.getBoundingClientRect().height);
      if (height !== said) port.postMessage({ type: "height", height: (said = height) });
    };
    new ResizeObserver(measure).observe(root);
    new MutationObserver(measure).observe(root, { subtree: true, childList: true, characterData: true, attributes: true });
    window.addEventListener("load", measure, true);
    measure();
  };

  const ready = new Promise((resolve) => {
    // Bundled apps (including Vue) can declare a module-level addEventListener helper.
    window.addEventListener("message", function first(e) {
      if (e.source !== parent || e.data?.flawtrail !== 1 || !e.ports[0]) return;
      window.removeEventListener("message", first);
      port = e.ports[0];
      port.onmessage = ({ data }) => {
        if (data.type === "save") {
          const done = (ok) => data.reply.postMessage(ok === true);
          return Promise.resolve().then(() => save ? save() : true).then(done, () => done(false));
        }
        if (data.type === "exitFocus") return exitFocus?.();
        if (data.type === "theme") return theme(data.theme);
        if (data.type === "page") return page(data.page);
        if (data.type === "at") return went(data.at);
        if (data.type === "typeface") return void typeface(data.data).catch(() => undefined);
        const w = waiting.get(data.id);
        if (!w) return;
        waiting.delete(data.id);
        if (data.error) w.reject(Object.assign(new Error(data.error), { status: data.status }));
        else w.resolve(data.value);
      };
      theme(e.data.theme);
      page(e.data.page);
      if (!e.data.page) fit();
      resolve(e.data.context);
    });
  });

  Object.defineProperty(globalThis, "flawtrail", {
    value: Object.freeze({
      ready,
      documents: (collection, operation, options = {}) => ask("documents", { collection, operation, options }),
      snapshot: (document, png) => ask("snapshot", { document, png }),
      exportFile: (name, data) => ask("exportFile", { name, data }),
      call: (name, input) => ask("call", { name, input: input === undefined ? null : JSON.parse(JSON.stringify(input)) }),
      toast: (message, tone = "success") => void ask("toast", { message: String(message), tone }).catch(() => undefined),
      open: (href) => void ask("open", { href: String(href) }).catch(() => undefined),
      go: (at, { replace = false } = {}) => void ask("go", { at: String(at), replace: !!replace }).catch(() => undefined),
      unsaved: (callback) => {
        save = callback;
        void ready.then(() => port.postMessage({ type: "dirty", value: !!callback }));
      },
      focusMode: (onExit) => {
        exitFocus = onExit;
        return ask("focusMode", { active: typeof onExit === "function" });
      },
      onGo: (draw) => void (went = draw),
      assign: ({ engagement = "", person = "" } = {}) => ask("assign", { engagement: String(engagement), person: String(person) }),
      timeAway: () => ask("timeAway", {}),
      review: (o) => ask("review", JSON.parse(JSON.stringify(o ?? {}))),
      accept: (report) => ask("accept", { report: String(report) }),
      changed: () => void ask("changed", {}).catch(() => undefined),
      copy: (text) => ask("copy", { text: String(text) }),
      download: (fileName, text) => ask("download", { fileName: String(fileName), text: String(text) }),
    }),
  });
  parent.postMessage({ flawtrail: 1, type: "hello" }, "*");
})();`;
