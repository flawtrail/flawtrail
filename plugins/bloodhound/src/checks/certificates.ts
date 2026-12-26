import type { Ca, Template } from "../directory.ts";
import type { Severity } from "../issues.ts";
import type { Rule } from "../texts.ts";
import { bits, describe } from "../rights.ts";
import { pair, yes } from "../text.ts";
import type { Context } from "./context.ts";

// Active Directory Certificate Services. A template only matters when a
// certification authority offers it, and asking for a certificate takes the
// right to do so on both.

const ENROLL = bits("Enroll", "GenericAll", "AllExtendedRights");
const CHANGE = bits("GenericAll", "Owns", "WriteOwner", "WriteDacl", "GenericWrite");
/** Together these are as good as writing everything; one of them isn't. */
const FLAGS = bits("WritePKIEnrollmentFlag", "WritePKINameFlag");
const MANAGE = bits("ManageCA", "ManageCertificates");

const ANY_PURPOSE = "2.5.29.37.0";
const AGENT = "1.3.6.1.4.1.311.20.2.1";
/** Client authentication, smart card, Kerberos sign-in, and any purpose. */
const SIGN_IN = new Set(["1.3.6.1.5.5.7.3.2", "1.3.6.1.4.1.311.20.2.2", "1.3.6.1.5.2.3.4", ANY_PURPOSE]);

const signsIn = (t: Template) => t.authentication ?? (t.usages ? !t.usages.length || t.usages.some((u) => SIGN_IN.has(u)) : false);
/** Nobody looks at a request. Templates of version 1 have no signatures to ask for. */
const unattended = (t: Template) => t.approval === false && (t.signatures === 0 || t.schema === 1);

export interface Enrolment {
  by: string;
  template: Template;
  ca: Ca;
}

/** Who that isn't an administrator can get a certificate, from which template and authority. */
function enrolments({ dir, who }: Context, ca: Ca): Enrolment[] {
  const allowed = (acl: Ca["acl"]) => (acl ?? []).filter((g) => g.rights & ENROLL && (who.isEverybody(g.by) || who.isOrdinary(g.by))).map((g) => g.by);
  const here = [...new Set([...allowed(ca.acl), ...allowed(ca.managers)])];
  const out: Enrolment[] = [];
  for (const id of ca.templates ?? []) {
    const template = dir.get(id);
    if (template?.kind !== "template" || !unattended(template)) continue;
    const there = allowed(template.acl);
    // Windows lets Authenticated Users ask by default, so without an answer that is what counts.
    for (const by of ca.enrollKnown ? who.inBoth(there, here) : there) out.push({ by, template, ca });
  }
  return out;
}

/** The ways to a certificate in anyone's name that need nothing else. Attack paths use these too. */
export const anyName = (c: Context): Enrolment[] => c.dir.of("ca").flatMap((ca) => enrolments(c, ca).filter(({ template: t }) => t.chooseSubject === true && signsIn(t)));

export function checkCertificates(c: Context) {
  const { dir, who, issues } = c;
  const authorities = dir.of("ca");
  const name = (id: string) => dir.nameOf(id);
  const by = (list: { by: string }[]): Severity => (list.some((x) => who.isEverybody(x.by)) ? "critical" : "high");

  const template = (rule: Rule, items: Enrolment[], caption: string, severity: (list: Enrolment[]) => Severity = by) =>
    issues.add<Enrolment>({
      rule,
      items,
      domain: (e) => e.template.domain,
      affected: (e) => e.template.name,
      columns: ["Template", "Who can enrol", "Certification authority"],
      row: (e) => [e.template.name, `${name(e.by)}${who.through(e.by)}`, e.ca.name],
      severity,
      caption,
      first: (e) => who.isEverybody(e.by),
    });

  template("esc1", anyName(c), "Templates where people choose the name in the certificate");
  const open = authorities.flatMap((ca) => enrolments(c, ca));
  template("esc2", open.filter(({ template: t }) => !t.chooseSubject && t.usages && (!t.usages.length || t.usages.includes(ANY_PURPOSE))), "Templates for any purpose", (list) => (by(list) === "critical" ? "high" : "medium"));
  // An agent needs a second template that takes requests in the name of others. Version 1 always does.
  const forOthers = (ca: Ca) => (ca.templates ?? []).some((id) => {
    const t = dir.get(id);
    return t?.kind === "template" && t.approval === false && signsIn(t) && (t.schema === 1 || (t.signatures ?? 0) > 0);
  });
  const agents = new Set(authorities.filter((ca) => !ca.agentsRestricted && forOthers(ca)).map((ca) => ca.id));
  template("esc3", open.filter(({ template: t, ca }) => t.usages?.includes(AGENT) && agents.has(ca.id)), "Templates for enrolment agents");

  const offered = new Set(authorities.flatMap((ca) => ca.templates ?? []));
  issues.add({
    rule: "esc4",
    items: dir
      .of("template")
      .filter((t) => offered.has(t.id))
      .flatMap((t) => (t.acl ?? []).filter((g) => (g.rights & CHANGE || (g.rights & FLAGS) === FLAGS) && (who.isEverybody(g.by) || who.isOrdinary(g.by))).map((g) => ({ by: g.by, rights: g.rights, t }))),
    domain: ({ t }) => t.domain,
    affected: ({ by, t }) => pair(name(by), t.name),
    columns: ["Who", "Right", "Template"],
    row: ({ by, rights, t }) => [`${name(by)}${who.through(by)}`, describe(rights, CHANGE | FLAGS), t.name],
    severity: by,
    caption: "Who can change a template that is in use",
    first: ({ by }) => who.isEverybody(by),
  });

  const authority = { domain: (ca: Ca) => ca.domain, affected: (ca: Ca) => ca.name };
  issues.add({
    ...authority,
    rule: "esc6",
    items: authorities.filter((ca) => ca.chooseSan === true),
    columns: ["Certification authority", "EDITF_ATTRIBUTESUBJECTALTNAME2"],
    row: (ca) => [ca.name, "on"],
    severity: "medium",
    caption: "Certification authorities that accept any name",
  });
  issues.add({
    rule: "esc8",
    // Without an answer about protection, nothing is known.
    items: authorities.flatMap((ca) => (ca.endpoints ?? []).filter((e) => e.http === true || (e.https === true && e.epa === false)).map((e) => ({ ca, e }))),
    domain: ({ ca }) => ca.domain,
    affected: ({ ca }) => ca.name,
    columns: ["Certification authority", "Address", "HTTP", "HTTPS without protection (EPA)"],
    row: ({ ca, e }) => [ca.name, e.url, yes(e.http === true), yes(e.https === true && e.epa === false)],
    severity: "high",
    caption: "Web pages for certificates that accept a sign-in from elsewhere",
  });
  issues.add({
    ...authority,
    rule: "esc11",
    items: authorities.filter((ca) => ca.encrypted === false),
    columns: ["Certification authority", "Encryption of requests"],
    row: (ca) => [ca.name, "not required"],
    severity: "high",
    caption: "Certification authorities that accept requests without encryption",
  });
  issues.add({
    rule: "ca-managers",
    items: authorities.flatMap((ca) => (ca.managers ?? []).filter((g) => g.rights & MANAGE && (who.isEverybody(g.by) || who.isOrdinary(g.by))).map((g) => ({ by: g.by, rights: g.rights, ca }))),
    domain: ({ ca }) => ca.domain,
    affected: ({ by, ca }) => pair(name(by), ca.name),
    columns: ["Who", "Right", "Certification authority"],
    row: ({ by, rights, ca }) => [`${name(by)}${who.through(by)}`, describe(rights, MANAGE), ca.name],
    severity: by,
    caption: "Who manages the certification authority",
    first: ({ by }) => who.isEverybody(by),
  });
}
