import { localeOf, SOURCE, text as textIn } from "@flawtrail/i18n";
import { accentShades, DEFAULT_ACCENT } from "@flawtrail/design";
import { hasPermission, type Permission } from "./permissions";
import { bySeverity, type Severity } from "./security";

// Email about what waits for someone: what there is to choose from, and how
// one email reads. An inbox isn't a safe place for open weaknesses, so an email
// says how many of what wait and where, and names a finding only when the
// organisation allows it. The texts are in locales/en/emails.json, and an email is in
// the language its reader has chosen.

interface EmailKindMeta {
  label: string;
  help: string;
  /** Only people who may do this get these: for others nothing waits. */
  need: Permission;
  /** Or this, for what waits for people on both sides. */
  or?: Permission;
}

const kind = (meta: EmailKindMeta) => meta;

/** In the order an email lists them. */
export const EMAIL_KINDS = {
  released: kind({
    label: "New findings to fix",
    help: "When a report is delivered with findings on a system you own.",
    need: "remediation.manage",
  }),
  assigned: kind({
    label: "Findings assigned to you",
    help: "When somebody assigns a finding to you.",
    need: "remediation.manage",
  }),
  deadline: kind({
    label: "Due dates",
    help: "When a finding you have to fix is due within a week, and again when it is overdue.",
    need: "remediation.manage",
  }),
  retest_result: kind({
    label: "Retest results",
    help: "When a fix on your system has been retested.",
    need: "remediation.manage",
  }),
  retest_request: kind({
    label: "Retests to do",
    help: "When a fix is ready for retest on an engagement you lead or test.",
    need: "retests.perform",
  }),
  changes: kind({
    label: "Changes requested on your findings",
    help: "When a reviewer sends back one of your findings.",
    need: "findings.write",
  }),
  review: kind({
    label: "Findings to review",
    help: "When a finding you can review is waiting.",
    need: "findings.review",
  }),
  comment: kind({
    label: "Comments",
    help: "When somebody comments on a finding you write, fix or have commented on.",
    need: "comments.write",
  }),
  link_opened: kind({
    label: "Report links opened",
    help: "When a report link you created is used for the first time.",
    need: "reports.deliver",
  }),
  test_asked: kind({
    label: "Test requests",
    help: "When somebody requests a test, changes a request or answers your question.",
    need: "engagements.manage",
  }),
  test_answer: kind({
    label: "Updates on your test requests",
    help: "When the security team asks a question, or plans or declines the test. Also if you are the contact for technical questions.",
    need: "remediation.manage",
    or: "engagements.manage",
  }),
  test_due: kind({
    label: "Systems due for a new test",
    help: "When a system you own, or whose last test you led, is due for a new test.",
    need: "remediation.manage",
    or: "engagements.manage",
  }),
  inbox: kind({
    label: "New reports in the shared inbox",
    help: "When something is reported that isn't part of an engagement yet.",
    need: "inbox.triage",
  }),
  security_update: kind({
    label: "Security updates",
    help: "When a new version fixes a security vulnerability in the version you run.",
    need: "settings.manage",
  }),
  backup: kind({
    label: "Failed or incomplete backups",
    help: "When the last backup failed or some files couldn't be backed up.",
    need: "settings.manage",
  }),
  clean_up: kind({
    label: "Upcoming data deletion",
    help: "30 days before data is deleted from an engagement you lead, and again a week before. Administrators get it for every engagement.",
    need: "findings.write",
    or: "settings.manage",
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
  starttls: { label: "STARTTLS", port: 587, help: "Switches to an encrypted connection before anything is sent. The most common choice, on port 587." },
  tls: { label: "TLS", port: 465, help: "Encrypted from the start, usually on port 465." },
  none: { label: "None", port: 25, help: "Everything is sent unencrypted, usually on port 25." },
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
  /** What to say after the place, rather than how many. */
  note?: string;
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
export function composeEmail(items: EmailItem[], look: EmailLook, language: string = SOURCE): EmailText {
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
        heading: textIn(language, late ? "emails.late" : `emails.kinds.${key}.heading`, { count: here.length }),
        rows: places.slice(0, PLACES_MAX).map(([place, group]) => {
          const named = group.flatMap((i) => (i.finding ? [{ ...i.finding, url: url(i.path) }] : [])).sort(bySeverity);
          const name = emailLine(place || look.app);
          return {
            text: group[0]!.note ? `${name}: ${group[0]!.note}` : places.length > 1 ? `${name}: ${group.length}` : name,
            url: url(group.length === 1 ? group[0]!.path : group[0]!.allPath),
            findings: named.slice(0, FINDINGS_MAX).map((f) => ({ title: emailLine(f.title), facts: [f.ref, textIn(language, `terms.severity.${f.severity}`), f.note].filter(Boolean).join(" · "), url: f.url })),
            more: Math.max(0, named.length - FINDINGS_MAX),
          };
        }),
        more: Math.max(0, places.length - PLACES_MAX),
      });
    }
  }
  const kinds = EMAIL_KIND_KEYS.filter((k) => items.some((i) => i.kind === k));
  const [first, second] = sections;
  const subject = !second
    ? first!.heading
    : sections.length > 2
      ? textIn(language, "emails.andMore", { first: first!.heading })
      : textIn(language, "emails.andSecond", { first: first!.heading, second: second.heading[0]!.toLocaleLowerCase(localeOf(language)) + second.heading.slice(1) });
  const only = sections.length === 1 && first!.rows.length === 1 && !first!.more ? first!.rows[0]!.url : null;
  return write(
    {
      subject,
      intro: textIn(language, "emails.waits"),
      sections,
      button: { label: textIn(language, "emails.open", { app: look.app }), url: only ?? url("/") },
      footer: textIn(language, kinds.length === 1 ? "emails.becauseOne" : "emails.becauseMany", { kinds: new Intl.ListFormat(localeOf(language)).format(kinds.map((k) => textIn(language, "emails.quoted", { name: textIn(language, `emails.kinds.${k}.label`) }))) }),
    },
    look,
    language,
  );
}

/** The one an administrator sends to themselves to see that it works. */
export function composeTestEmail(look: EmailLook, language: string = SOURCE): EmailText {
  return write(
    {
      subject: textIn(language, "emails.test.subject"),
      intro: textIn(language, "emails.test.intro"),
      sections: [],
      button: { label: textIn(language, "emails.open", { app: look.app }), url: `${look.origin}/` },
      footer: textIn(language, "emails.test.because"),
    },
    look,
    language,
  );
}

function write(letter: Letter, given: EmailLook, language: string): EmailText {
  const app = emailLine(given.app, 60);
  const from = [app, emailLine(given.organisation, 80)].filter((x, i, all) => x && all.indexOf(x) === i).join(" · ");
  const choose = `${given.origin}/settings/notifications`;
  const more = (n: number) => textIn(language, "emails.more", { count: n });
  const chooseText = textIn(language, "emails.choose");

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
    `-- \n${from}\n${letter.footer}\n${chooseText}: ${choose}`,
  ].join("\n\n");

  // Styles are inline because some mail programs drop the rest; the style
  // element only adds the dark appearance where it is understood.
  const { light, dark } = accentShades(given.accent || DEFAULT_ACCENT);
  const section = (s: Section) => `
<h2 class="ink" style="margin:28px 0 8px;font-size:17px;line-height:24px;font-weight:600;color:#1c2035">${esc(s.heading)}</h2>
${s.rows
  .map(
    (r) => `<div class="line" style="padding:10px 0;border-top:1px solid #e3e5ef">
<a class="link" href="${esc(r.url)}" style="color:${light["--sk-accent"]};font-weight:500;text-decoration:underline">${esc(r.text)}</a>${r.findings.map((f) => `\n<div class="muted" style="margin-top:10px;color:#5a6177;font-size:13px;line-height:19px"><a class="ink" href="${esc(f.url)}" style="display:block;color:#1c2035;font-size:15px;line-height:21px">${esc(f.title)}</a>${esc(f.facts)}</div>`).join("")}${r.more ? `\n<div class="muted" style="margin-top:10px;color:#5a6177;font-size:14px;line-height:20px">${esc(more(r.more))}</div>` : ""}
</div>`,
  )
  .join("\n")}${s.more ? `\n<div class="line muted" style="padding:10px 0;border-top:1px solid #e3e5ef;color:#5a6177;font-size:14px">${esc(more(s.more))}</div>` : ""}`;

  const html = `<!doctype html>
<html lang="${esc(language)}">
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
<tr><td class="muted" style="padding:0 4px 12px;color:#5a6177;font-size:14px">${esc(from)}</td></tr>
<tr><td class="panel" style="padding:24px;background:#ffffff;border:1px solid #e3e5ef;border-radius:12px">
<p class="soft" style="margin:0;color:#42485e">${esc(letter.intro)}</p>${letter.sections.map(section).join("")}
<p style="margin:24px 0 0"><a class="button" href="${esc(letter.button.url)}" style="display:inline-block;padding:10px 18px;border-radius:8px;background:${light["--sk-accent"]};color:${light["--sk-accent-ink"]};font-weight:600;text-decoration:none">${esc(emailLine(letter.button.label))}</a></p>
</td></tr>
<tr><td class="muted" style="padding:14px 4px 0;color:#5a6177;font-size:13px;line-height:19px">${esc(letter.footer)} <a class="link" href="${esc(choose)}" style="color:${light["--sk-accent"]}">${esc(chooseText)}</a>.</td></tr>
</table>
</td></tr></table>
</body>
</html>
`;
  return { subject: letter.subject, text: `${text}\n`, html };
}
