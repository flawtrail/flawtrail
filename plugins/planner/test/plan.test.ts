import { describe, expect, it } from "vitest";
import { attention } from "../src/attention.ts";
import { type Engagement, windowOf } from "../src/engagements.ts";
import { peopleOf, type Tester, type TimeAway } from "../src/people.ts";
import { barWords, rowsByEngagement, rowsByPerson } from "../src/rows.ts";
import { d, engagement, span } from "./make.ts";

const NOW = d("2027-01-14");
const SHOWN = span("2027-01-04", "2027-04-04");
const clashes = (...engagements: Engagement[]) => rowsByPerson(peopleOf(engagements, [], [], NOW), SHOWN, NOW, false).flatMap((r) => r.clashes.map((c) => `${r.title}: ${c.text}`));
const matters = (...engagements: Engagement[]) => Object.fromEntries(attention(engagements, peopleOf(engagements, [], [], NOW), NOW).map((m) => [m.id, m]));

describe("the test window", () => {
  it("needs both days, in the right order", () => {
    expect(windowOf(engagement("A", "2027-01-12", "2027-01-12"))).toEqual(span("2027-01-12", "2027-01-12"));
    expect(windowOf(engagement("A", "2027-01-12", null))).toBeNull();
    expect(windowOf(engagement("A", null, "2027-01-12"))).toBeNull();
    expect(windowOf(engagement("A", "2027-01-16", "2027-01-12"))).toBeNull();
  });
});

describe("booked twice", () => {
  const first = engagement("PT-27-014", "2027-01-04", "2027-01-22", "Ingrid lead, Jonas tester");
  const second = engagement("PT-27-017", "2027-01-18", "2027-02-05", "Ingrid tester");

  it("says who, when and on what", () => {
    expect(clashes(second, first)).toEqual(["Ingrid: Booked twice 18–22 January: PT-27-014 and PT-27-017"]);
    expect(clashes(first, second, engagement("PT-27-020", "2027-01-20", "2027-01-20", "Ingrid tester"))).toEqual(["Ingrid: Booked up to 3 times 18–22 January: PT-27-014, PT-27-017 and PT-27-020"]);
  });

  it("counts a planned, running or reporting test, not one that is delivered or closed", () => {
    for (const status of ["planned", "active", "reporting"]) expect(clashes(first, { ...second, status })).toHaveLength(1);
    for (const status of ["delivered", "closed"]) expect(clashes(first, { ...second, status })).toEqual([]);
  });

  it("counts leads and testers, not who reviews, reads along or is an agent", () => {
    for (const role of ["lead", "tester"]) expect(clashes(first, engagement("B", "2027-01-18", "2027-01-19", `Jonas ${role}`))).toHaveLength(1);
    for (const role of ["reviewer", "observer", "agent", "something_new"]) expect(clashes(first, engagement("B", "2027-01-18", "2027-01-19", `Jonas ${role}`))).toEqual([]);
  });

  it("leaves out what is over, and keeps what ends today", () => {
    const running = engagement("A", "2027-01-04", "2027-02-01", "Ingrid lead");
    expect(clashes(running, engagement("B", "2027-01-11", "2027-01-13", "Ingrid lead"))).toEqual([]);
    expect(clashes(running, engagement("B", "2027-01-11", "2027-01-14", "Ingrid lead"))).toHaveLength(1);
  });

  it("isn't about two people with the same name", () => {
    const other = { ...second, team: [{ id: "someone-else", name: "Ingrid", role: "tester" }] };
    expect(clashes(first, other)).toEqual([]);
  });
});

describe("rows of people", () => {
  const rows = (...engagements: Engagement[]) => rowsByPerson(peopleOf(engagements, [], [], NOW), SHOWN, NOW, false);

  it("has everyone who tests, by name, also with nothing in this time", () => {
    const all = rows(engagement("A", "2027-01-18", "2027-01-22", "Jonas lead, Amina reviewer"), engagement("B", "2027-08-02", "2027-08-06", "Henrik lead, Priya observer"), engagement("C", null, null, "Dina tester"));
    expect(all.map((r) => [r.title, r.bars.map((b) => `${b.name} ${b.look}`)])).toEqual([["Amina", ["A along"]], ["Dina", []], ["Henrik", []], ["Jonas", ["A planned"]]]);
  });

  it("has no agents, but names them with the team", () => {
    const [ingrid, ...others] = rows(engagement("A", "2027-01-18", "2027-01-22", "Ingrid lead, Scout agent"));
    expect(others).toEqual([]);
    expect(ingrid!.bars[0]!.facts).toContainEqual({ label: "Team", value: "Ingrid (lead), Scout (agent)" });
  });

  it("puts someone's own tests above what they only review, and shows delivered ones quietly", () => {
    const [ingrid] = rows(engagement("A", "2027-01-04", "2027-01-08", "Ingrid reviewer"), engagement("B", "2027-01-18", "2027-01-22", "Ingrid lead"), engagement("C", "2027-01-11", "2027-01-12", "Ingrid lead", { status: "delivered" }));
    expect(ingrid!.bars.map((b) => `${b.name} ${b.look}`)).toEqual(["C done", "B planned", "A along"]);
  });

  it("marks a clash on the bars that are part of it only", () => {
    const [ingrid] = rows(engagement("A", "2027-01-18", "2027-01-22", "Ingrid lead"), engagement("B", "2027-01-20", "2027-01-26", "Ingrid lead"), engagement("C", "2027-01-20", "2027-01-26", "Ingrid reviewer"));
    expect(ingrid!.bars.map((b) => [b.name, b.clashes.length])).toEqual([["A", 1], ["B", 1], ["C", 0]]);
  });

  it("reads a bar out in full, starting with the words on it", () => {
    const [, ingrid] = rows(engagement("PT-27-014", "2027-01-18", "2027-01-22", "Ingrid lead, Jonas tester, Amina reviewer", { title: "Customer portal", status: "active" }));
    expect(barWords(ingrid!.bars[0]!)).toBe("PT-27-014 Customer portal. Test window: 18–22 January. Status: Testing. Role: Lead. Type: Web application. Team: Ingrid (lead), Jonas, Amina (QA reviewer)");
  });
});

describe("rows of engagements", () => {
  const rows = (...engagements: Engagement[]) => rowsByEngagement(engagements, peopleOf(engagements, [], [], NOW), SHOWN, NOW);

  it("has the ones in this time, the first to start on top", () => {
    const all = rows(engagement("B", "2027-02-01", "2027-02-05", "Ingrid lead, Jonas tester, Amina reviewer"), engagement("A", "2026-12-14", "2027-01-04"), engagement("C", "2027-08-02", "2027-08-06"), engagement("D", null, null));
    expect(all.map((r) => [r.title, r.detail, r.bars[0]!.rest])).toEqual([["Test A", "A · Web application", "Nobody to test it"], ["Test B", "B · Web application", "Ingrid, Jonas"]]);
  });

  it("says where the people are at the same time, and only for the days that count here", () => {
    const [a, b, c] = rows(engagement("A", "2027-01-18", "2027-01-22", "Ingrid lead"), engagement("B", "2027-01-20", "2027-01-29", "Ingrid lead"), engagement("C", "2027-01-23", "2027-01-26", "Ingrid lead"));
    expect(a!.clashes.map((x) => x.text)).toEqual(["20–22 January: Ingrid is also on B"]);
    expect(b!.clashes.map((x) => x.text)).toEqual(["20–26 January: Ingrid is also on A and C"]);
    expect(c!.clashes.map((x) => x.text)).toEqual(["23–26 January: Ingrid is also on B"]);
  });
});

describe("what needs attention", () => {
  it("is empty when all is well", () => {
    expect(matters(engagement("A", "2027-01-18", "2027-01-22", "Ingrid lead"), engagement("B", "2027-01-23", "2027-01-26", "Ingrid lead"))).toEqual({});
  });

  it("counts people, not clashes, the first clash on top", () => {
    const all = matters(engagement("A", "2027-01-04", "2027-06-30", "Ingrid lead"), engagement("B", "2027-06-01", "2027-06-04", "Ingrid lead"), engagement("C", "2027-02-01", "2027-02-05", "Ingrid tester"));
    expect(all.twice).toMatchObject({ title: "1 person booked twice", items: [{ who: "Ingrid", text: "1–5 February", day: d("2027-02-01") }, { text: "1–4 June" }] });
    expect(all.twice!.items[0]!.engagements.map((e) => e.code)).toEqual(["A", "C"]);
  });

  it("says which day is missing or wrong, until the report is being written", () => {
    const all = matters(engagement("A", null, null, "Ingrid lead"), engagement("B", "2027-01-18", null, "Ingrid lead"), engagement("C", null, "2027-01-18", "Ingrid lead"), engagement("D", "2027-01-18", "2027-01-11", "Ingrid lead"), engagement("E", null, null, "Ingrid lead", { status: "reporting" }));
    expect(Object.keys(all)).toEqual(["undated"]);
    expect(all.undated!.title).toBe("4 without dates");
    expect(all.undated!.items.map((i) => i.text)).toEqual(["No dates", "No last day", "No first day", "The last day is before the first"]);
  });

  it("finds tests nobody does: a reviewer or an agent isn't enough", () => {
    const all = matters(engagement("A", "2027-01-18", "2027-01-22"), engagement("B", "2027-01-11", "2027-01-15", "Amina reviewer, Scout agent"), engagement("C", "2027-01-18", "2027-01-22", "Ingrid tester"));
    expect(all.unstaffed).toMatchObject({ title: "2 without a tester", items: [{ text: "11–15 January" }, { text: "18–22 January" }] });
  });

  it("finds tests past their last day, not on it", () => {
    const team = "Ingrid lead";
    const all = matters(engagement("A", "2027-01-04", "2027-01-05", team), engagement("B", "2027-01-06", "2027-01-13", team, { status: "active" }), engagement("C", "2027-01-14", "2027-01-14", team), engagement("D", "2027-01-07", "2027-01-08", "Jonas lead", { status: "reporting" }), engagement("E", "2027-01-07", "2027-01-08", "Jonas lead", { status: "delivered" }));
    expect(all.late).toMatchObject({ title: "2 past the last day", items: [{ text: "Last day 5 January, still planned" }, { text: "Last day 13 January, still in testing" }] });
  });
});

describe("who can be assigned", () => {
  const TESTERS: Tester[] = [
    { id: "jonas", name: "Jonas", job: "Pentester", always: true },
    { id: "amina", name: "Amina", job: "External consultant, Fjellvakt", always: true },
    { id: "ingrid", name: "Ingrid", job: "Security lead", always: false },
  ];
  const rows = (canPlan: boolean, ...engagements: Engagement[]) => rowsByPerson(peopleOf(engagements, TESTERS, [], NOW), SHOWN, NOW, canPlan);
  const mine = { canManage: true };

  it("has a row for whoever tests for a living, also with nothing planned, and for who plans only once they test", () => {
    expect(rows(false).map((r) => [r.title, r.detail, r.bars.length])).toEqual([["Amina", "External consultant, Fjellvakt", 0], ["Jonas", "Pentester", 0]]);
    expect(rows(false, engagement("A", "2027-01-18", "2027-01-22", "Ingrid lead")).map((r) => [r.title, r.detail])).toEqual([["Amina", "External consultant, Fjellvakt"], ["Ingrid", "Security lead"], ["Jonas", "Pentester"]]);
  });

  it("offers people whose role lets them test, to whoever plans", () => {
    const team = engagement("A", "2027-01-18", "2027-01-22", "Jonas lead, Henrik tester", mine);
    expect(rows(true, team).map((r) => [r.title, r.assign])).toEqual([["Amina", { person: "amina" }], ["Henrik", null], ["Jonas", { person: "jonas" }]]);
    expect(rows(false, team).map((r) => r.assign)).toEqual([null, null, null]);
  });

  it("offers engagements somebody can change, until they are delivered", () => {
    const at = (code: string, more: Partial<Engagement>) => engagement(code, "2027-01-18", "2027-01-22", "Jonas lead", more);
    const all = [at("A", mine), at("B", {}), at("C", { ...mine, status: "reporting" }), at("D", { ...mine, status: "delivered" })];
    expect(rowsByEngagement(all, peopleOf(all, TESTERS, [], NOW), SHOWN, NOW).map((r) => [r.id, r.assign])).toEqual([["a", { engagement: "a" }], ["b", null], ["c", { engagement: "c" }], ["d", null]]);
  });
});

describe("time away", () => {
  const test = engagement("PT-27-014", "2027-01-18", "2027-01-29", "Ingrid lead, Jonas tester");
  const away = (person: string, start: string, end: string, kind = "holiday", name = ""): TimeAway => ({ person, kind, name, start, end });
  const rowOf = (all: TimeAway[], ...engagements: Engagement[]) => rowsByPerson(peopleOf(engagements, [{ id: "ingrid", name: "Ingrid", job: "Pentester", always: true }], all, NOW), SHOWN, NOW, false)[0]!;

  it("is on the row of whoever is away, joined when the same follows itself", () => {
    const row = rowOf([away("ingrid", "2027-02-08", "2027-02-12"), away("ingrid", "2027-02-13", "2027-02-19"), away("ingrid", "2027-02-10", "2027-02-11", "conference", "DEF CON"), away("ingrid", "2027-08-02", "2027-08-20"), away("nobody-here", "2027-02-08", "2027-02-12")], test);
    expect(row.away).toEqual([
      { ...span("2027-02-08", "2027-02-19"), kind: "holiday", title: "Holiday", days: "8–19 February" },
      { ...span("2027-02-10", "2027-02-11"), kind: "conference", title: "DEF CON", days: "10–11 February" },
    ]);
    expect(row.clashes).toEqual([]);
  });

  it("gives a warning when somebody is booked at the same time, on their row, on the engagement and above the plan", () => {
    const holiday = [away("ingrid", "2027-01-25", "2027-02-05")];
    const row = rowOf(holiday, test);
    expect(row.clashes).toEqual([{ ...span("2027-01-25", "2027-01-29"), text: "On holiday 25–29 January, during PT-27-014" }]);
    expect(row.bars[0]!.clashes).toEqual(row.clashes);
    const people = peopleOf([test], [], holiday, NOW);
    expect(rowsByEngagement([test], people, SHOWN, NOW)[0]!.clashes.map((c) => c.text)).toEqual(["25–29 January: Ingrid is on holiday"]);
    expect(attention([test], people, NOW)).toMatchObject([{ id: "away", title: "1 person booked while away", items: [{ who: "Ingrid", text: "25–29 January, on holiday", day: d("2027-01-25") }] }]);
  });

  it("says which conference or training, and copes with a kind it doesn't know", () => {
    const words = (kind: string, name = "") => rowOf([away("ingrid", "2027-01-25", "2027-01-26", kind, name)], test).clashes[0]!.text.replace(" 25–26 January, during PT-27-014", "");
    expect([words("conference", "DEF CON"), words("conference"), words("training"), words("training", "SEC560"), words("something_new")]).toEqual(["At DEF CON", "At a conference", "In training", "At SEC560", "Away"]);
    expect(rowOf([away("ingrid", "2027-01-25", "2027-01-26", "something_new")]).away[0]!.title).toBe("Something new");
  });

  it("gives none for who only reviews, for what is delivered or over, or for days that aren't days", () => {
    const missed = (all: TimeAway[], e: Engagement) => peopleOf([e], [], all, NOW).flatMap((p) => p.missed);
    const during = [away("ingrid", "2027-01-25", "2027-02-05")];
    expect(missed(during, test)).toHaveLength(1);
    expect(missed(during, { ...test, status: "delivered" })).toEqual([]);
    expect(missed(during, engagement("A", "2027-01-18", "2027-01-29", "Ingrid reviewer"))).toEqual([]);
    expect(missed([away("ingrid", "2027-01-04", "2027-01-13")], engagement("A", "2027-01-04", "2027-01-29", "Ingrid lead"))).toEqual([]);
    expect(missed([away("ingrid", "2027-02-30", "2027-03-05"), away("ingrid", "2027-01-29", "2027-01-20")], test)).toEqual([]);
  });
});
