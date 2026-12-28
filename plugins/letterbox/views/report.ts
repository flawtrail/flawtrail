import { flawtrail } from "@flawtrail/plugin-kit/view";
import type { Severity, Step } from "../src/protocol.ts";
import type { Saved } from "../src/replies.ts";
import type { Entry, Reply, Shown } from "../src/reports.ts";
import { compare } from "../src/words.ts";
import { busy, button, choose, day, failed, field, link, make, mark, pick, rating, severityName, size, standing, sure, time, today } from "./dom.ts";
import { languageName } from "./draft.ts";
import { markdown } from "./markdown.ts";

// One report: what they wrote, the conversation, and what we promised.

const STEP: Record<Step, string> = { read: "Being looked at", confirmed: "Confirmed", fixed: "Fixed", closed: "Closed" };
const SEVERITIES: Severity[] = ["critical", "high", "medium", "low"];
/** What somebody was writing, for when they come back to it. */
const drafts = new Map<string, string>();

const card = (title: string, ...inside: (Node | string | false | null)[]) => make("section", { className: "card pad" }, make("h3", { textContent: title }), ...inside);
const files = ({ files: all, left }: Pick<Entry, "files" | "left">, r: Shown) =>
  all.length > 0 &&
  make("ul", { className: "files" }, ...all.map((x) => make("li", {}, make("span", { textContent: x.name }), " ", make("small", { textContent: x.refused ? `${size(x.size)}. ${x.refused} It is ${left ? "still" : "no longer"} on the page's server.` : size(x.size) }))), make("li", {}, link(`Open ${all.length === 1 ? "it" : "them"} in the ${r.finding ? "finding" : "inbox"}`, () => flawtrail.open(r.finding ? `/findings/${r.finding.id}` : `/inbox?item=${r.item?.id ?? ""}`))));

function told({ told: t }: Entry): string {
  if (!t) return "";
  return [t.step && `Status: ${STEP[t.step]}`, t.severity && `Severity: ${t.score === undefined ? "" : `${t.score.toFixed(1)} `}${severityName(t.severity)}${t.why ? ` (${t.why})` : ""}`, t.next && `Next reply by ${day(t.next)}`, t.publish && `May be published from ${day(t.publish)}`].filter(Boolean).join(". ");
}
function entry(e: Entry, r: Shown, reload: () => Promise<void>): HTMLElement {
  const said = told(e);
  const credit = e.credit && (e.credit.name === null ? "They don't want to be mentioned." : `They want to be credited as ${e.credit.name}${e.credit.link ? `, ${e.credit.link}` : ""}.`);
  const about = make("p", { className: "about" }, make("b", { textContent: e.by || "No name" }), `, ${time(e.at)}`, e.side === "note" && make("span", { className: "tag", textContent: "Internal" }));
  return make(
    "li",
    { className: `entry ${e.side}` },
    about,
    !!said && make("p", { className: "told", textContent: `${said}.` }),
    !!credit && make("p", { className: "told", textContent: credit }),
    !!e.text && markdown(e.text),
    files(e, r),
    !!e.waits &&
      make("p", { className: "warning" }, `Not delivered yet. ${e.waits} `, e.refused ? button("Don't send it", async () => {
        await flawtrail.call("dontSend", { box: r.box, id: e.id }).then(reload, failed);
      }, "small") : "Flawtrail tries again every 5 minutes."),
  );
}

/** What the buttons over the report fill in for you. */
interface Start {
  step?: Step;
  reason?: string;
  same?: string;
  severity?: boolean;
}

function answerForm(r: Shown, start: Start, saved: Saved[], reload: () => Promise<void>): HTMLElement {
  const who = r.who || "the reporter";
  let note = false;
  const text = make("textarea", { rows: 5, value: drafts.get(r.box) ?? "", ariaLabel: `Message to ${who}` });
  text.addEventListener("input", () => void drafts.set(r.box, text.value));

  // Only what is new is sent, so each of these starts with no change.
  const step = choose([["", r.told.step ? `${STEP[r.told.step]} (no change)` : r.answered ? "No change" : `${STEP.read} (with your first reply)`], ...(Object.keys(STEP) as Step[]).filter((s) => s !== r.told.step && (s !== "read" || r.answered)).map((s) => [s, STEP[s]] as const)], (start.step === r.told.step ? "" : (start.step ?? "")) as Step | "", () => drawMore());
  const ours = r.finding?.cvss;
  const fresh = r.finding && r.finding.severity !== "info" && (r.finding.severity !== r.told.severity || (ours?.vector ?? "") !== (r.told.vector ?? ""));
  const severity = choose<string>([["", r.told.severity ? `${severityName(r.told.severity)} (no change)` : "Not told yet"], ...(fresh ? [["finding", `${ours ? `${ours.score.toFixed(1)} ` : ""}${severityName(r.finding!.severity as Severity)}, as the finding`] as const] : []), ...SEVERITIES.map((s) => [s, severityName(s)] as const), ["vector", "From a CVSS vector"]], start.severity && fresh ? "finding" : "", () => drawMore());
  const next = make("input", { type: "date", min: today(), value: r.answered && r.told.next && r.told.next >= today() ? r.told.next : (r.usualNext ?? "") });
  const publish = make("input", { type: "date", value: r.told.publish ?? "" });
  const reason = make("input", { type: "text", maxLength: 1000, value: start.reason ?? "" });
  const vector = make("input", { type: "text", className: "code", maxLength: 300, placeholder: "CVSS:4.0/AV:N/…", spellcheck: false });
  const why = make("input", { type: "text", maxLength: 300 });
  const over = () => (step.value || r.told.step) === "closed" || (step.value || r.told.step) === "fixed";
  const more = make("div", { className: "fields" });
  const first = make("div", { className: "fields" }, field("Status", step), field("Severity", severity), field("Next reply by", next));
  function drawMore(): void {
    (next.parentElement as HTMLElement).hidden = over();
    more.replaceChildren(
      ...(step.value === "closed" ? [Object.assign(field("Why it is closed", reason, `${r.who || "The reporter"} reads this.`), { className: "field wide" })] : []),
      ...(severity.value === "vector" ? [Object.assign(field("CVSS vector", vector, "Version 3.1 or 4.0. It decides the severity."), { className: "field wide" })] : []),
      ...(severity.value ? [Object.assign(field("Why this severity", why, `${r.who || "The reporter"} reads this.`), { className: "field wide" })] : []),
      ...(over() || r.told.publish ? [field("May be published from", publish)] : []),
    );
  }

  // The same as long as nothing in it changes, so a second try can't send it twice.
  let attempt = { content: "", once: "" };
  const send = button("Send", () =>
    busy(send, note ? "Saving…" : "Encrypting and sending…", async () => {
      if (note) await flawtrail.call("note", { box: r.box, text: text.value });
      else {
        const s = severity.value;
        const reply: Reply = {
          box: r.box,
          text: text.value,
          ...(step.value && { step: step.value as Step }),
          ...(step.value === "closed" && { reason: reason.value, ...(start.same && { same: start.same }) }),
          ...(s === "vector" ? { vector: vector.value } : s === "finding" ? (ours ? { vector: ours.vector } : { severity: r.finding!.severity as Severity }) : s ? { severity: s as Severity } : {}),
          ...(s && { why: why.value }),
          ...(!over() && next.value && { next: next.value }),
          ...(publish.isConnected && publish.value && { publish: publish.value }),
          read: r.last,
        };
        const content = JSON.stringify(reply);
        if (content !== attempt.content) attempt = { content, once: mark() };
        const { sent } = await flawtrail.call<{ sent: boolean }>("reply", { ...reply, once: attempt.once });
        flawtrail.toast(sent ? "Sent." : "Saved. Flawtrail sends it as soon as the page answers.");
      }
      drafts.delete(r.box);
      flawtrail.changed();
      await reload();
    }), "primary");

  const use = make("select", { ariaLabel: "Saved replies" });
  const drawSaved = () => {
    use.replaceChildren(make("option", { value: "", textContent: "Saved replies" }), ...saved.map((s) => make("option", { value: s.id, textContent: s.name })), make("option", { value: "+", textContent: "Save this text…" }), ...(saved.length ? [make("option", { value: "-", textContent: "Delete one…" })] : []));
  };
  drawSaved();
  const aside = make("div", { className: "naming", hidden: true });
  use.addEventListener("change", () => {
    const picked = use.value;
    use.value = "";
    aside.hidden = picked !== "+" && picked !== "-";
    const change = (call: string, input: unknown) => async () => {
      saved = await flawtrail.call<Saved[]>(call, { box: r.box, ...(input as object) });
      aside.hidden = true;
      drawSaved();
    };
    if (picked === "+") {
      const name = make("input", { type: "text", maxLength: 80, placeholder: "Name", ariaLabel: "Name of the saved reply" });
      const keep = button("Save", () => busy(keep, "Saving…", async () => change("saveReply", { name: name.value, text: text.value })()), "small");
      aside.replaceChildren(name, keep, button("Cancel", () => (aside.hidden = true), "small"));
      name.focus();
    } else if (picked === "-") aside.replaceChildren(...saved.map((s) => button(`Delete “${s.name}”`, () => change("dropReply", { id: s.id })().catch(failed), "small")), button("Cancel", () => (aside.hidden = true), "small"));
    else if (picked) {
      const reply = saved.find((s) => s.id === picked)!.text.replaceAll("{name}", r.who || "").replace(/ +([,.!])/g, "$1");
      text.setRangeText(reply, text.selectionStart, text.selectionEnd, "end");
      drafts.set(r.box, text.value);
      text.focus();
    }
  });

  const extra = make("div", { className: "extra" }, first, more);
  const box = make("div", { className: "card pad answer" });
  const to = pick("Who reads it", [["them", `To ${who}`], ["note", "Internal note"]], "them", (v) => {
    note = v === "note";
    extra.hidden = use.hidden = note;
    box.classList.toggle("internal", note);
    text.ariaLabel = note ? "Note for the team" : `Message to ${who}`;
    send.textContent = note ? "Save note" : "Send";
    aside.hidden = true;
  });
  box.append(make("div", { className: "row" }, to, use), aside, text, extra, make("div", { className: "row end" }, make("p", { className: "hint", textContent: r.email ? `They left an email address. The page tells nobody that you replied, so write to ${r.email} too.` : "They see it when they open their private link." }), send));
  drawMore();
  return box;
}
function severityCard(r: Shown): HTMLElement {
  const rows = r.theirs.vector && r.ours?.vector ? compare(r.theirs.vector, r.ours.vector) : null;
  const who = r.who || "They";
  const other = rows?.filter((x) => x.theirs !== x.ours) ?? [];
  return card(
    "Severity",
    make("dl", { className: "two" }, make("div", {}, make("dt", { textContent: `${who} said` }), make("dd", {}, rating(r.theirs, "Not rated"))), make("div", {}, make("dt", { textContent: r.ours?.said ? "You told them" : r.ours ? "The finding says" : "You say" }), make("dd", {}, rating(r.ours, "Not yet")))),
    rows &&
      (other.length
        ? make("table", { className: "metrics" }, make("thead", {}, make("tr", {}, make("th", { scope: "col", textContent: "Different" }), make("th", { scope: "col", textContent: "Theirs" }), make("th", { scope: "col", textContent: "Ours" }))), make("tbody", {}, ...other.map((x) => make("tr", {}, make("th", { scope: "row", textContent: x.name }), make("td", { textContent: x.theirs }), make("td", { textContent: x.ours })))))
        : make("p", { className: "hint", textContent: "Both vectors are the same." })),
    !!r.theirs.vector && make("p", { className: "vector" }, make("code", { textContent: r.theirs.vector })),
    !!r.ours && !r.ours.said && make("p", { className: "hint", textContent: `${who === "They" ? "They don't" : `${who} doesn't`} know this yet. Choose it under Severity when you reply.` }),
  );
}
function promises(r: Shown): HTMLElement | false {
  const line = (title: string, text: string, tone = "") => make("li", { className: tone }, make("b", { textContent: title }), make("p", { textContent: text }));
  const late = (d: string) => d < today();
  const all = [
    r.by && line(r.by.why === "first" ? "First response" : "Next reply", `${late(r.by.day) ? "Was due" : "By"} ${day(r.by.day)}`, late(r.by.day) ? "danger" : ""),
    r.fixBy && line("Fixed", `${late(r.fixBy) ? "Was due" : "By"} ${day(r.fixBy)}`, late(r.fixBy) ? "danger" : ""),
    r.told.publish && line("They may publish it", `From ${day(r.told.publish)}`),
  ].filter((x) => !!x);
  return all.length > 0 && card("What you promised", make("ul", { className: "promised" }, ...all));
}

export async function drawReport(root: HTMLElement, box: string, stale: () => boolean, start: Start = {}): Promise<void> {
  const [r, saved] = await Promise.all([flawtrail.call<Shown>("read", { box }), flawtrail.call<Saved[]>("savedReplies")]);
  if (stale()) return;
  const again = async (s: Start = {}) => {
    const fresh = make("div", { id: "screen" });
    await drawReport(fresh, box, stale, s);
    if (stale()) return;
    document.getElementById("screen")!.replaceWith(fresh);
    if (Object.keys(s).length) fresh.querySelector("textarea")?.scrollIntoView({ block: "center" });
  };
  const waits = r.item?.state === "waiting" && r.triage;
  const who = r.who || "somebody without a name";

  const others = r.similar;
  const repeats = make("div", { className: "problem", hidden: true });
  const same = button("Duplicate", async () => {
    repeats.hidden = !repeats.hidden;
    if (repeats.hidden) return;
    const { rows } = await flawtrail.call<{ rows: { box: string; number: string; title: string }[] }>("overview");
    const all = rows.filter((x) => x.box !== box);
    if (!all.length) return repeats.replaceChildren("There is no other report that it could repeat.");
    const which = choose<string>([...others, ...all.filter((x) => !others.some((o) => o.box === x.box))].map((x) => [x.box, `${x.number}, ${x.title}`]), others[0]?.box ?? all[0]!.box);
    repeats.replaceChildren(field("It repeats", which), button("Write the reply", () => again({ step: "closed", reason: "Somebody else reported this before you.", same: which.value }), "primary small"));
  });
  const accept = button("Accept as a finding", async () => {
    try {
      if (!(await flawtrail.accept(r.item!.id))) return;
      flawtrail.changed();
      await again({ step: "confirmed", severity: true });
    } catch (e) {
      failed(e);
    }
  }, "primary");

  const at = make("div", { className: "where" }, make("span", { className: "muted", textContent: "Affected" }), make("b", { textContent: r.where || "They didn't say" }), r.scope && standing(r.scope.inside ? "In scope" : "Out of scope", r.scope.inside ? "success" : "warning"));
  const description = make("section", { className: "card pad" }, at, markdown(r.how), ...r.asked.filter((a) => a.answer).map((a) => make("div", { className: "asked" }, make("b", { textContent: a.question }), markdown(a.answer))), files(r, r));

  const talk = make("section", {}, make("div", { className: "head" }, make("h2", { textContent: "Conversation" }), r.turn?.need === "answer" && r.writes && make("p", {}, button("No reply needed", () => flawtrail.call("handled", { box, read: r.last }).then(() => (flawtrail.changed(), again()), failed), "small"))));
  if (r.gap) talk.append(make("p", { className: "problem", textContent: "At least one message from them never arrived. The page's server lost it or kept it back." }));
  if (r.older) talk.append(make("p", { className: "hint", textContent: `${r.older === 1 ? "One older message isn't" : `${r.older} older messages aren't`} shown, because the conversation is too long.` }));
  if (r.entries.length) talk.append(make("ol", { className: "talk" }, ...r.entries.map((e) => entry(e, r, () => again()))));
  if (r.writes) talk.append(answerForm(r, start, saved, () => again()));

  const details = card(
    "About it",
    make(
      "dl",
      { className: "facts" },
      ...(
        [
          ["Number", r.number],
          ["Status", standing(r.word, r.tone)],
          ["Arrived", time(r.arrived)],
          ["From", r.who || "No name"],
          r.email && ["Email", r.email],
          ["Language", languageName(r.language)],
          r.finding && ["Finding", link(r.finding.ref, () => flawtrail.open(`/findings/${r.finding!.id}`))],
          r.same && ["Repeats", link(r.same.number, () => flawtrail.go(r.same!.box))],
          r.credit && ["Credit", r.credit.name === null ? "Doesn't want any" : r.credit.name + (r.credit.link ? `, ${r.credit.link}` : "")],
        ] as ([string, string | Node] | "" | null)[]
      )
        .filter((x) => !!x)
        .map(([name, value]) => make("div", {}, make("dt", { textContent: name }), make("dd", {}, value))),
    ),
  );
  const like = others.length > 0 && !r.same && card("Similar reports", make("ul", { className: "files" }, ...others.map((o) => make("li", {}, link(`${o.number}, ${o.title}`, () => flawtrail.go(o.box)), " ", make("small", { textContent: o.word })))));

  root.append(
    make(
      "header",
      { className: "report-head" },
      button("All reports", () => flawtrail.go(""), "link quiet"),
      make("div", { className: "title" }, make("h1", { textContent: r.title }), waits && make("div", { className: "buttons" }, same, button("Not a vulnerability", () => again({ step: "closed" })), accept)),
      make("p", { className: "muted", textContent: `${r.number}, from ${who}, ${day(r.arrived)}` }),
      !!r.turn && make("p", { className: r.by && r.by.day < today() ? "problem" : "todo", textContent: r.turn.text }),
      repeats,
    ),
    make("div", { className: "columns" }, make("div", { className: "stack" }, description, talk), make("aside", { className: "stack" }, details, severityCard(r), promises(r) || "", like || "", r.triage ? make("p", { className: "last" }, sure("Delete this report", "The conversation goes here and on the page, for good.", "Delete", async () => {
      await flawtrail.call("remove", { box });
      flawtrail.changed();
      flawtrail.toast(`${r.number} is deleted.${r.finding ? " The finding stays." : ""}`);
      flawtrail.go("", { replace: true });
    })) : "")),
  );
}
