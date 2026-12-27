import { accentShades, DEFAULT_ACCENT } from "./accent";
import { hasPermission, type Permission } from "./permissions";
import { bySeverity, SEVERITY_META, type Severity } from "./security";

// Email about what waits for someone: what there is to choose from, and how
// one email reads. An inbox isn't a safe place for open weaknesses, so an email
// says how many of what wait and where, and names a finding only when the
// organisation allows it.

interface EmailKindMeta {
  label: string;
  help: string;
  /** Only people who may do this get these: for others nothing waits. */
  need: Permission;
  /** Or this, for what waits for people on both sides. */
  or?: Permission;
  /** The heading above them in an email. */
  heading: (n: number) => string;
}

const kind = (meta: EmailKindMeta) => meta;

/** In the order an email lists them. */
export const EMAIL_KINDS = {
  released: kind({
    label: "New findings to fix",
    help: "A report is delivered with findings on a system you own.",
    need: "remediation.manage",
    heading: (n) => (n === 1 ? "1 new finding to fix" : `${n} new findings to fix`),
  }),
  assigned: kind({
    label: "Findings given to you to fix",
    help: "Someone puts your name on a fix.",
    need: "remediation.manage",
    heading: (n) => (n === 1 ? "1 finding is yours to fix" : `${n} findings are yours to fix`),
  }),
  deadline: kind({
    label: "Deadlines",
    help: "A finding you have to fix is due within a week, and again when the date has passed.",
    need: "remediation.manage",
    heading: (n) => (n === 1 ? "1 deadline within a week" : `${n} deadlines within a week`),
  }),
  retest_result: kind({
    label: "Retest results",
    help: "A fix on your system was checked.",
    need: "remediation.manage",
    heading: (n) => (n === 1 ? "1 retest result" : `${n} retest results`),
  }),
  retest_request: kind({
    label: "Retests to do",
    help: "A fix is ready to be checked in an engagement you lead or test.",
    need: "retests.perform",
    heading: (n) => (n === 1 ? "1 fix to retest" : `${n} fixes to retest`),
  }),
  changes: kind({
    label: "Changes to your findings",
    help: "A reviewer sends a finding of yours back.",
    need: "findings.write",
    heading: (n) => (n === 1 ? "1 of your findings needs changes" : `${n} of your findings need changes`),
  }),
  review: kind({
    label: "Findings to review",
    help: "A finding waits for a review you may do.",
    need: "findings.review",
    heading: (n) => (n === 1 ? "1 finding to review" : `${n} findings to review`),
  }),
  comment: kind({
    label: "Comments",
    help: "Someone comments on a finding you write, fix or took part in.",
    need: "comments.write",
    heading: (n) => (n === 1 ? "New comments on 1 finding" : `New comments on ${n} findings`),
  }),
  link_opened: kind({
    label: "Reports you shared by link",
    help: "Somebody uses a link of yours for the first time.",
    need: "reports.deliver",
    heading: (n) => (n === 1 ? "A report you shared by link was downloaded" : `${n} reports you shared by link were downloaded`),
  }),
  test_asked: kind({
    label: "Tests people ask for",
    help: "Somebody asks for a test, changes what they asked for or answers your question.",
    need: "engagements.manage",
    heading: (n) => (n === 1 ? "Somebody asks for a test" : `${n} tests people ask for`),
  }),
  test_answer: kind({
    label: "Tests you asked for",
    help: "The security team asks you something, plans the test or declines it. Also when you answer the technical questions about one.",
    need: "remediation.manage",
    or: "engagements.manage",
    heading: (n) => (n === 1 ? "News about a test you asked for" : `News about ${n} tests you asked for`),
  }),
  test_due: kind({
    label: "Time to test again",
    help: "A system you own should be tested again soon, or one whose last test you led.",
    need: "remediation.manage",
    or: "engagements.manage",
    heading: (n) => (n === 1 ? "1 system to test again soon" : `${n} systems to test again soon`),
  }),
  inbox: kind({
    label: "New reports in the shared inbox",
    help: "Something is reported that has no engagement yet.",
    need: "inbox.triage",
    heading: (n) => (n === 1 ? "1 new report in the shared inbox" : `${n} new reports in the shared inbox`),
  }),
  backup: kind({
    label: "Backups that fail or miss files",
    help: "Something of what is here now is in one place only.",
    need: "settings.manage",
    heading: () => "Something is wrong with the last backup",
  }),
} as const satisfies Record<string, EmailKindMeta>;

export type EmailKind = keyof typeof EMAIL_KINDS;
export const EMAIL_KIND_KEYS = Object.keys(EMAIL_KINDS) as EmailKind[];
export const isEmailKind = (v: string): v is EmailKind => Object.hasOwn(EMAIL_KINDS, v);

/** What somebody has to be allowed to get this kind: one of these is enough. */
export const emailNeeds = (kind: EmailKind): Permission[] => {
  const { need, or }: EmailKindMeta = EMAIL_KINDS[kind];
  return or ? [need, or] : [need];
};

/** The kinds somebody with these permissions can get. */
export function emailKindsFor(permissions: readonly string[] | null | undefined): EmailKind[] {
  return EMAIL_KIND_KEYS.filter((k) => emailNeeds(k).some((p) => hasPermission(permissions, p)));
}

/** How long before a deadline the first email about it goes out. */
export const DEADLINE_NEAR_DAYS = 7;

export const SMTP_SECURITY = {
  starttls: { label: "STARTTLS", port: 587, help: "Starts plain and must switch to an encrypted connection before anything is sent. The usual choice, on port 587." },
  tls: { label: "TLS", port: 465, help: "Encrypted from the first byte, usually on port 465." },
  none: { label: "None", port: 25, help: "Everything goes out readable, usually on port 25." },
} as const;
export type SmtpSecurity = keyof typeof SMTP_SECURITY;

// ---------------------------------------------------------------------------
// One email

/** Something that waits, as its reader may know it. */
export interface EmailItem {
  kind: EmailKind;
  /** A deadline that has passed, rather than one that is near. */
  late?: boolean;
  /** A system's name or an engagement's code; empty for the shared inbox. */
  place: string;
  /** Where to look at this one, and at everything of this kind in the same place. */
  path: string;
  allPath: string;
  /** Only when the organisation lets emails name findings. */
  finding?: { ref: string; title: string; severity: Severity; note: string };
}

export interface EmailLook {
  /** What the installation calls itself. */
  app: string;
  organisation: string;
  /** The address people open it at; every link starts with it. */
  origin: string;
  accent: string;
}

export interface EmailText {
  subject: string;
  text: string;
  html: string;
}

const PLACES_MAX = 20;
const FINDINGS_MAX = 10;

/**
 * Text that people wrote, for one line of an email. Mail programs turn whatever
 * looks like an address into a link, so an invisible space breaks those up: the
 * only links in an email lead to this installation.
 */
export function emailLine(value: string, max = 160): string {
  const line = value.replace(/[\p{C}\p{Z}]+/gu, " ").trim();
  const cut = line.length > max ? `${line.slice(0, max - 1).trimEnd()}…` : line;
  return cut.replace(/([.:@/])(?=[^\s.:@/])/g, "$1\u200b");
}

const ESCAPES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ESCAPES[c]!);

interface Row {
  text: string;
  url: string;
  /** The findings themselves, when allowed. */
  findings: { title: string; facts: string; url: string }[];
  more: number;
}
interface Section {
  heading: string;
  rows: Row[];
  more: number;
}
interface Letter {
  subject: string;
  intro: string;
  sections: Section[];
  button: { label: string; url: string };
  footer: string;
}

/** Several things that wait for one person, gathered in one email. */
export function composeEmail(items: EmailItem[], look: EmailLook): EmailText {
  const url = (path: string) => look.origin + path;
  const sections: Section[] = [];
  for (const key of EMAIL_KIND_KEYS) {
    for (const late of [true, false]) {
      const here = items.filter((i) => i.kind === key && !!i.late === late);
      if (!here.length) continue;
      const byPlace = new Map<string, EmailItem[]>();
      for (const i of here) byPlace.set(i.place, [...(byPlace.get(i.place) ?? []), i]);
      const places = [...byPlace].sort((a, b) => b[1].length - a[1].length);
      sections.push({
        heading: late ? (here.length === 1 ? "1 deadline has passed" : `${here.length} deadlines have passed`) : EMAIL_KINDS[key].heading(here.length),
        rows: places.slice(0, PLACES_MAX).map(([place, group]) => {
          const named = group.flatMap((i) => (i.finding ? [{ ...i.finding, url: url(i.path) }] : [])).sort(bySeverity);
          const name = emailLine(place || look.app);
          return {
            text: places.length > 1 ? `${name}: ${group.length}` : name,
            url: url(group.length === 1 ? group[0]!.path : group[0]!.allPath),
            findings: named.slice(0, FINDINGS_MAX).map((f) => ({ title: emailLine(f.title), facts: [f.ref, SEVERITY_META[f.severity].label, f.note].filter(Boolean).join(" · "), url: f.url })),
            more: Math.max(0, named.length - FINDINGS_MAX),
          };
        }),
        more: Math.max(0, places.length - PLACES_MAX),
      });
    }
  }
  const kinds = EMAIL_KIND_KEYS.filter((k) => items.some((i) => i.kind === k));
  const [first, second] = sections;
  const subject = `${first!.heading}${!second ? "" : sections.length > 2 ? ", and more" : `, ${second.heading[0]!.toLowerCase()}${second.heading.slice(1)}`}`;
  const only = sections.length === 1 && first!.rows.length === 1 && !first!.more ? first!.rows[0]!.url : null;
  return write(
    {
      subject,
      intro: "This waits for you:",
      sections,
      button: { label: `Open ${look.app}`, url: only ?? url("/") },
      footer: `You get this because ${new Intl.ListFormat("en-GB").format(kinds.map((k) => `“${EMAIL_KINDS[k].label}”`))} ${kinds.length === 1 ? "is" : "are"} on for your account.`,
    },
    look,
  );
}

/** The one an administrator sends to themselves to see that it works. */
export function composeTestEmail(look: EmailLook): EmailText {
  return write(
    {
      subject: "Email works",
      intro: "This is a test. The mail server took it, and the link below should open this installation.",
      sections: [],
      button: { label: `Open ${look.app}`, url: `${look.origin}/` },
      footer: "You get this because you sent a test from the email settings.",
    },
    look,
  );
}

function write(letter: Letter, given: EmailLook): EmailText {
  const app = emailLine(given.app, 60);
  const from = [app, emailLine(given.organisation, 80)].filter((x, i, all) => x && all.indexOf(x) === i).join(" · ");
  const choose = `${given.origin}/settings/notifications`;
  const more = (n: number) => `and ${n} more`;

  const text = [
    letter.intro,
    ...letter.sections.map((s) =>
      [
        s.heading,
        ...s.rows.map((r) => [r.text, ...r.findings.map((f) => `  - ${f.title} (${f.facts})`), ...(r.more ? [`  - ${more(r.more)}`] : []), `  ${r.url}`].join("\n")),
        ...(s.more ? [more(s.more)] : []),
      ].join("\n"),
    ),
    ...(letter.sections.length ? [] : [letter.button.url]),
    `-- \n${from}\n${letter.footer}\nChoose what you get: ${choose}`,
  ].join("\n\n");

  // Styles are inline because some mail programs drop the rest; the style
  // element only adds the dark appearance where it is understood.
  const { light, dark } = accentShades(given.accent || DEFAULT_ACCENT);
  const section = (s: Section) => `
<h2 class="ink" style="margin:28px 0 8px;font-size:17px;line-height:24px;font-weight:600;color:#1c2035">${esc(s.heading)}</h2>
${s.rows
  .map(
    (r) => `<div class="line" style="padding:10px 0;border-top:1px solid #e3e5ef">
<a class="link" href="${esc(r.url)}" style="color:${light["--sk-accent"]};font-weight:500;text-decoration:underline">${esc(r.text)}</a>${r.findings.map((f) => `\n<div class="muted" style="margin-top:10px;color:#636a81;font-size:13px;line-height:19px"><a class="ink" href="${esc(f.url)}" style="display:block;color:#1c2035;font-size:15px;line-height:21px">${esc(f.title)}</a>${esc(f.facts)}</div>`).join("")}${r.more ? `\n<div class="muted" style="margin-top:10px;color:#636a81;font-size:14px;line-height:20px">${more(r.more)}</div>` : ""}
</div>`,
  )
  .join("\n")}${s.more ? `\n<div class="line muted" style="padding:10px 0;border-top:1px solid #e3e5ef;color:#636a81;font-size:14px">${more(s.more)}</div>` : ""}`;

  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<title>${esc(letter.subject)}</title>
<style>
:root { color-scheme: light dark; supported-color-schemes: light dark; }
@media (prefers-color-scheme: dark) {
  .page { background: #11121c !important; }
  .panel { background: #191b29 !important; border-color: #2c3043 !important; }
  .ink { color: #f2f2fb !important; }
  .soft { color: #cacde0 !important; }
  .muted { color: #a2a7bf !important; }
  .line { border-color: #2c3043 !important; }
  .link { color: ${dark["--sk-accent"]} !important; }
  .button { background: ${dark["--sk-accent"]} !important; color: ${dark["--sk-accent-ink"]} !important; }
}
</style>
</head>
<body class="page" style="margin:0;padding:0;background:#f6f7fb">
<table role="presentation" class="page" width="100%" cellpadding="0" cellspacing="0" style="background:#f6f7fb"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;font-family:-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:15px;line-height:22px;text-align:left">
<tr><td class="muted" style="padding:0 4px 12px;color:#636a81;font-size:14px">${esc(from)}</td></tr>
<tr><td class="panel" style="padding:24px;background:#ffffff;border:1px solid #e3e5ef;border-radius:12px">
<p class="soft" style="margin:0;color:#42485e">${esc(letter.intro)}</p>${letter.sections.map(section).join("")}
<p style="margin:24px 0 0"><a class="button" href="${esc(letter.button.url)}" style="display:inline-block;padding:10px 18px;border-radius:8px;background:${light["--sk-accent"]};color:${light["--sk-accent-ink"]};font-weight:600;text-decoration:none">${esc(emailLine(letter.button.label))}</a></p>
</td></tr>
<tr><td class="muted" style="padding:14px 4px 0;color:#636a81;font-size:13px;line-height:19px">${esc(letter.footer)} <a class="link" href="${esc(choose)}" style="color:${light["--sk-accent"]}">Choose what you get</a>.</td></tr>
</table>
</td></tr></table>
</body>
</html>
`;
  return { subject: letter.subject, text: `${text}\n`, html };
}
