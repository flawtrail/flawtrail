import { looksLikeResults, readExample, sampleOf, valuesOf } from "../../src/formats/example.ts";
import { type Field, type Format, type LeaveOut, type Outcome, plain, SEVERITIES } from "../../src/formats/format.ts";
import { alwaysNeeded, type Draft, readSeverities, severityValues, toFormat, undecided } from "./draft.ts";
import { button, busy, make, type Option, select, tick } from "./dom.ts";
import { drawPreview, outcome, SEVERITY, summary } from "./preview.ts";

// The form for one format, with what comes out of the example beside it. A
// change redraws only what depends on it, so nobody loses their place.

const FIELDS: { field: Field; label: string; about?: string; long?: boolean; more?: boolean }[] = [
  { field: "title", label: "Title" },
  { field: "severity", label: "Severity" },
  { field: "target", label: "Target", about: "Where it is: a host, an address, a person" },
  { field: "description", label: "Description", long: true },
  { field: "recommendation", label: "Recommendation", long: true },
  { field: "impact", label: "Impact", long: true, more: true },
  { field: "evidence", label: "Evidence", about: "What the tool saw", long: true, more: true },
  { field: "references", label: "Links to read more", long: true, more: true },
  { field: "cve", label: "CVE", more: true },
  { field: "cwe", label: "CWE", more: true },
  { field: "cvss", label: "CVSS vector", more: true },
  { field: "identifier", label: "Identifier", about: "A code the tool has for each kind of problem", more: true },
];
const OUTCOMES: Option[] = [...SEVERITIES.map((s): Option => [s, SEVERITY[s]]), ["leave", "Leave the row out"]];
const EMPTY = "(empty)";

/** Files that this plugin already reads without a format. */
const known = (names: string[]) => {
  const has = (...wanted: string[]) => wanted.every((w) => names.some((n) => plain(n) === w));
  return has("qid", "title") ? "Qualys" : has("check_id", "check_title") ? "Prowler" : "";
};

export interface Doing {
  save(format: Format, id: string | null): Promise<void>;
  /** Asks for another example. */
  example(): void;
  back(): void;
  /** Said once above the form. */
  note?: string;
}

export function editor(at: HTMLElement, d: Draft, o: Doing) {
  let changed = !d.id;
  const section = (title: string, about = "") => {
    const body = make("div", { className: "stack" });
    const all = make("section", { className: "card" }, make("h2", { textContent: title }), ...(about ? [make("p", { className: "muted", textContent: about })] : []), body);
    return { all, body };
  };

  const example = make("div", { className: "stack" });
  const columns = section("What is in the columns?", "Choose the column for each part of a finding. What the file doesn't have can be the same text for all of them.");
  const severities = section("Severities");
  const together = section("Which rows are the same finding?");
  const leave = section("Rows to leave out");
  const recognise = section("How files are recognised", "A file is one of these when it has all the ticked columns. Untick those that aren't always there.");
  const preview = make("aside", { className: "card preview", ariaLabel: "What comes out" });
  const status = make("p", { role: "status" });
  const save = button("Save the format", () => {
    if (undecided(d).length) return result(true);
    return busy(save, () => o.save(toFormat(d), d.id));
  }, { className: "primary" });

  // ── What it is ──

  const name = make("input", { id: "name", value: d.label, maxLength: 60, placeholder: "Our phishing tool", autocomplete: "off" });
  name.addEventListener("input", () => {
    d.label = name.value;
    touch();
  });
  function drawExample() {
    const e = d.example;
    if (!e) return example.replaceChildren(make("p", { className: "muted", textContent: "Examples aren't kept. Choose one to see what comes out while you change the format. It stays in your browser." }), make("div", { className: "row" }, button("Choose an example", o.example)));
    const reads = known(e.table.names);
    const notes = [
      ...(looksLikeResults(e.table) ? ["This line looks like results and not like names of columns. If the names are in another line, choose it. A file without names can't be recognised."] : []),
      ...(reads ? [`More scanners already reads files from ${reads}. With a format of your own, people have to choose between the two at every import.`] : []),
    ];
    const line = select("Line with the names of the columns", String(e.table.line), e.table.lines.map((l, i): Option => [String(i), `Line ${i + 1}: ${l}`]), (v) => {
      try {
        const table = readExample(e.text, Number(v));
        d.example = { ...e, table };
        d.known = table.names;
        d.optional = new Set();
        readSeverities(d, true);
      } catch (error) {
        status.textContent = (error as Error).message;
        status.className = "error";
        line.value = String(e.table.line);
        return;
      }
      changed = true;
      draw();
    });
    example.replaceChildren(
      make("div", { className: "row" }, make("strong", { className: "file", textContent: e.name }), button("Choose another example", o.example, { className: "small" })),
      make("label", { className: "line" }, "The names of the columns are in", line),
      ...notes.map((n) => make("p", { className: "problem", textContent: n })),
    );
  }

  // ── Columns ──

  let more: HTMLDetailsElement | null = null;
  function field({ field, label, about, long }: (typeof FIELDS)[number]): HTMLElement {
    const source = d.fields[field];
    const needed = field === "title" || field === "severity";
    const value = !source ? "" : "column" in source ? `column:${source.column}` : "text";
    const names = [...d.known, ...(source && "column" in source && !d.known.some((n) => plain(n) === plain(source.column)) ? [source.column] : [])];
    const there = new Set(d.known.map(plain));
    const options = [
      ...(needed && source ? [] : [["", needed ? "Choose a column" : "Not in the file"] as Option]),
      { group: "Columns", options: names.map((n): Option => [`column:${n}`, there.has(plain(n)) ? n : `${n} (not in this example)`]) },
      ["text", field === "severity" ? "The same for every finding" : "The same text for every finding"] as Option,
    ];
    const choose = select(label, value, options, (v) => {
      d.fields[field] = v === "text" ? { text: field === "severity" ? "medium" : "" } : v ? { column: v.slice(7) } : undefined;
      if (field === "severity") readSeverities(d, false);
      changed = true;
      drawFields();
      drawSeverities();
      drawTogether();
      drawRecognise();
      result();
      if (v === "text") columns.body.querySelector<HTMLElement>(`[data-field="${field}"] :is(input, textarea)`)?.focus();
    });
    const under: Node[] = [];
    if (source && "text" in source) {
      if (field === "severity") under.push(select("Severity of every finding", source.text, OUTCOMES.slice(0, -1), (v) => set(() => (d.fields.severity = { text: v }))));
      else {
        const box = make(long ? "textarea" : "input", { value: source.text, maxLength: 5000, ariaLabel: `${label}: the text for every finding` });
        box.addEventListener("input", () => set(() => (d.fields[field] = { text: box.value })));
        under.push(box);
      }
    } else if (source && d.example) {
      const sample = sampleOf(d.example.table, source.column).replace(/\s+/g, " ");
      under.push(make("small", { className: "sample", textContent: sample ? `Such as “${sample.length > 90 ? `${sample.slice(0, 90)}…` : sample}”` : "This column is empty in the example." }));
    }
    const row = make("div", { className: "field" }, make("div", {}, make("b", { textContent: label }), ...(about ? [make("small", { textContent: about })] : [])), make("div", {}, choose, ...under));
    row.dataset.field = field;
    return row;
  }
  function drawFields() {
    const open = more?.open ?? FIELDS.some((f) => f.more && d.fields[f.field]);
    more = make("details", { open }, make("summary", { textContent: "Impact, evidence, links, CVE, CWE, CVSS and identifier" }), ...FIELDS.filter((f) => f.more).map(field));
    columns.body.replaceChildren(...FIELDS.filter((f) => !f.more).map(field), more);
  }

  // ── Severities ──

  function drawSeverities() {
    const source = d.fields.severity;
    severities.all.hidden = !source || "text" in source;
    if (severities.all.hidden) return;
    const values = severityValues(d);
    const kind = (scores: boolean) => () => {
      d.scores = scores;
      readSeverities(d, true);
      changed = true;
      drawSeverities();
      result();
    };
    const rows = d.words.map((w) =>
      make(
        "tr",
        {},
        make("td", {}, w.word || EMPTY, ...(w.rows ? [make("small", { textContent: w.rows === 1 ? "1 row" : `${w.rows} rows` })] : [])),
        make("td", {}, select(`What “${w.word || EMPTY}” means`, w.means ?? "", w.means ? OUTCOMES : [["", "Choose"], ...OUTCOMES], (v) => {
          w.means = (v || undefined) as Outcome | undefined;
          touch();
        })),
      ),
    );
    severities.body.replaceChildren(
      make("div", { role: "radiogroup", ariaLabel: "What the column has" }, tick("radio", "Words, such as “High” or “Urgent”", !d.scores, kind(false), { name: "kind" }), tick("radio", "Scores from 0 to 10, as in CVSS", d.scores, kind(true), { name: "kind", about: "9 and up becomes critical, 7 high, 4 medium, and the rest low. 0 becomes informational." })),
      ...(values?.more ? [make("p", { className: "problem", textContent: "This column has more than 40 different values. Is it really the severity?" })] : []),
      ...(d.scores ? [] : [make("table", {}, make("thead", {}, make("tr", {}, make("th", { textContent: "In the file" }), make("th", { textContent: "In Flawtrail" }))), make("tbody", {}, ...rows))]),
      make("label", { className: "line" }, d.scores ? "Rows without a score become" : "Any other word becomes", select(d.scores ? "Rows without a score become" : "Any other word becomes", d.otherwise, OUTCOMES, (v) => set(() => (d.otherwise = v as Outcome)))),
    );
  }

  // ── Which rows ──

  function drawTogether() {
    const one = (value: Format["together"], text: string, about: string) => tick("radio", text, d.together === value, () => set(() => (d.together = value)), { name: "together", about });
    if (d.together === "identifier" && !d.fields.identifier) d.together = "title";
    together.body.replaceChildren(
      make(
        "div",
        { role: "radiogroup", ariaLabel: "Which rows are the same finding?" },
        one("title", "Rows with the same title", "They become one finding with all their targets."),
        ...(d.fields.identifier ? [one("identifier", "Rows with the same identifier", "For tools that write the target into the title.")] : []),
        one("none", "None: each row is a finding of its own", "For lists that people wrote by hand."),
      ),
    );
  }

  function rule(r: LeaveOut): HTMLElement {
    const values = d.example ? valuesOf(d.example.table, r.column) : { list: [], more: false };
    const there = new Set(values.list.map((v) => plain(v.value)));
    const all = [...values.list.map((v) => v.value), ...r.values.filter((v) => !there.has(plain(v)))];
    const chosen = new Set(r.values.map(plain));
    const put = (value: string, on: boolean) => set(() => (r.values = on ? [...r.values, value] : r.values.filter((v) => plain(v) !== plain(value))));
    const own = make("input", { ariaLabel: "Another value", placeholder: "Another value", maxLength: 200 });
    const add = () => {
      if (!own.value.trim()) return;
      if (!chosen.has(plain(own.value))) put(own.value.trim(), true);
      drawLeave();
    };
    own.addEventListener("keydown", (e) => e.key === "Enter" && add());
    return make(
      "div",
      { className: "rule" },
      make(
        "div",
        { className: "row" },
        select("Column", r.column, [...new Set([...d.known, r.column])].map((n): Option => [n, n]), (v) => {
          Object.assign(r, { column: v, values: [] });
          touch();
          drawLeave();
        }),
        select("When", r.is ? "is" : "not", [["is", "is one of"], ["not", "is none of"]], (v) => set(() => (r.is = v === "is"))),
        button("Remove", () => {
          d.leaveOut.splice(d.leaveOut.indexOf(r), 1);
          touch();
          drawLeave();
        }, { className: "small" }),
      ),
      make("div", { className: "values" }, ...all.map((v) => tick("checkbox", v || EMPTY, chosen.has(plain(v)), (on) => put(v, on)))),
      make("div", { className: "row own" }, own, button("Add", add, { className: "small" })),
    );
  }
  function drawLeave() {
    leave.body.replaceChildren(
      ...d.leaveOut.map(rule),
      ...(d.leaveOut.length ? [] : [make("p", { className: "muted", textContent: "Every row is read. You can leave some out, such as those with the status “Closed”." })]),
      make("div", {}, button(d.leaveOut.length ? "Leave out more" : "Leave rows out", () => {
        const status = d.known.find((n) => /status|state|tilstand|resultat|result|stav/i.test(n)) ?? d.known[0]!;
        d.leaveOut.push({ column: status, is: true, values: [] });
        changed = true;
        drawLeave();
      })),
    );
  }

  function drawRecognise() {
    const always = alwaysNeeded(d);
    recognise.body.replaceChildren(
      make(
        "div",
        { className: "values" },
        ...d.known.map((n) => tick("checkbox", n, always.has(plain(n)) || !d.optional.has(plain(n)), (on) => set(() => d.optional[on ? "delete" : "add"](plain(n))), { disabled: always.has(plain(n)) })),
      ),
    );
    for (const n of always) d.optional.delete(n);
  }

  // ── What comes out ──

  let waiting = 0;
  /** Something changed. The preview follows once the typing stops. */
  function touch() {
    changed = true;
    clearTimeout(waiting);
    waiting = window.setTimeout(result, 150);
  }
  function set(change: () => unknown) {
    change();
    touch();
  }
  /** `asked`: somebody wants to save, so what is missing is an error. */
  function result(asked = false) {
    clearTimeout(waiting);
    const [todo = ""] = undecided(d);
    status.className = asked && todo ? "error" : "";
    try {
      const r = outcome(d);
      drawPreview(preview, d, r);
      status.textContent = todo || (r ? summary(d, r) : "");
    } catch (e) {
      status.textContent = todo || (e as Error).message;
      if (!todo) status.className = "error";
      preview.replaceChildren(make("h2", { textContent: "What comes out" }), make("p", { className: "muted", textContent: status.textContent }));
    }
  }

  const leaving = make("div", { className: "row leaving", hidden: true }, make("span", { textContent: "What you changed isn't saved." }), button("Leave without saving", o.back, { className: "small" }), button("Stay", () => void (leaving.hidden = true), { className: "small" }));
  const back = () => (changed ? void (leaving.hidden = false) : o.back());

  function draw() {
    drawExample();
    drawFields();
    drawSeverities();
    drawTogether();
    drawLeave();
    drawRecognise();
    result();
  }
  at.replaceChildren(
    make("div", { className: "row" }, button("All formats", back, { className: "small" }), leaving),
    ...(o.note ? [make("p", { className: "tip", textContent: o.note })] : []),
    make(
      "div",
      { className: "editor" },
      make("div", { className: "form" }, make("section", { className: "card" }, make("div", { className: "stack" }, make("div", {}, make("label", { htmlFor: "name", textContent: "Name" }), name, make("small", { textContent: "People see it when they import, and with each finding." })), example)), columns.all, severities.all, together.all, leave.all, recognise.all),
      preview,
    ),
    make("div", { className: "end" }, status, save),
  );
  draw();
  name.focus({ preventScroll: true });
}
