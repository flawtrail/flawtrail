import { addTexts } from "@flawtrail/i18n";
import { describe, expect, it } from "vitest";
import english from "../../../locales/en/emails.json";
import words from "../../../locales/en/terms.json";
import norwegian from "../../../locales/nb/emails.json";
import ord from "../../../locales/nb/terms.json";
import { ALL_PERMISSIONS, BUILTIN_ROLES, EMAIL_KIND_KEYS, composeEmail, composeTestEmail, emailKindsFor, emailLine, type EmailItem, type EmailLook } from "../src";

addTexts("en", "emails", english);
addTexts("en", "terms", words);
addTexts("nb", "emails", norwegian);
addTexts("nb", "terms", ord);

const look: EmailLook = { app: "Reports", organisation: "Nordlys Energi", origin: "https://reports.nordlys.example", accent: "#6046d8" };
const item = (over: Partial<EmailItem> = {}): EmailItem => ({ kind: "released", place: "Payments", path: "/findings/f1", allPath: "/findings?system=s1", ...over });
const role = (key: string) => BUILTIN_ROLES.find((r) => r.key === key)!.permissions;
/** Every address in the HTML a mail program could open. */
const links = (html: string) => [...html.matchAll(/(?:href|src|url\()\s*=?\s*["']?([^"')\s>]+)/g)].map((m) => m[1]!);
const visible = (html: string) => html.replace(/<style>[\s\S]*?<\/style>/g, "").replace(/<[^>]+>/g, "");

describe("who can get which emails", () => {
  it("says after each engagement what is going to be deleted, and when", () => {
    const mail = composeEmail([item({ kind: "clean_up", place: "NORD-26-001", note: "Evidence will be deleted on 3 March 2027", path: "/engagements/e1" })], look);
    expect(mail.subject).toBe("1 engagement has reached its retention time");
    expect(mail.text).toContain("NORD-26-001: Evidence will be deleted on 3 March 2027");
  });

  it("offers a role only what can wait for it", () => {
    expect(emailKindsFor(role("system_owner"))).toEqual(["released", "assigned", "deadline", "retest_result", "comment", "test_answer", "test_due"]);
    expect(emailKindsFor(role("consultant"))).toEqual(["retest_request", "changes", "comment", "clean_up"]);
    expect(emailKindsFor(role("security_lead"))).toContain("inbox");
    expect(emailKindsFor(role("viewer"))).toEqual([]);
    expect(emailKindsFor(role("agent"))).toEqual([]);
    expect(emailKindsFor(ALL_PERMISSIONS)).toEqual(EMAIL_KIND_KEYS);
  });
});

describe("an email", () => {
  it("counts what waits in each place and links there", () => {
    const mail = composeEmail([item(), item({ path: "/findings/f2" }), item({ place: "Grid", path: "/findings/f3" }), item({ kind: "deadline", late: true, place: "Grid", path: "/findings/f4" })], look);
    expect(mail.subject).toBe("3 new findings to fix, 1 finding is overdue");
    expect(mail.text).toContain("Payments: 2\n  https://reports.nordlys.example/findings?system=s1");
    expect(mail.text).toContain("Grid: 1\n  https://reports.nordlys.example/findings/f3");
    expect(mail.text).toContain("“New findings to fix” and “Due dates” are turned on in your notification settings");
    expect(mail.text).toContain("https://reports.nordlys.example/settings/notifications");
    expect(visible(mail.html)).toContain("1 finding is overdue");
  });

  it("keeps the subject short, without a word anybody wrote", () => {
    const several = [item({ kind: "retest_request" }), item({ kind: "comment" })];
    expect(composeEmail(several, look).subject).toBe("1 fix to retest, new comments on 1 finding");
    expect(composeEmail([item(), ...several], look).subject).toBe("1 new finding to fix, and more");
  });

  it("puts a deadline that has passed before one that is near", () => {
    const { text } = composeEmail([item({ kind: "deadline" }), item({ kind: "deadline", late: true, path: "/findings/f2" })], look);
    expect(text.indexOf("overdue")).toBeLessThan(text.indexOf("within a week"));
  });

  it("names a finding only when it was given one, worst first and not without end", () => {
    const named = (n: number, severity: "low" | "critical") => item({ path: `/findings/${n}`, finding: { ref: `PT-26-001-F${n}`, title: `Title ${n}`, severity, note: "Fix by 3 January 2027" } });
    expect(composeEmail([item()], look).text).not.toMatch(/PT-26|Low|Critical/);
    const { text, html } = composeEmail([...Array.from({ length: 12 }, (_, i) => named(i + 10, "low")), named(1, "critical")], look);
    expect(text).toContain("- Title 1 (PT-26-001-F1 · Critical · Fix by 3 January 2027)\n");
    expect(text.indexOf("Critical")).toBeLessThan(text.indexOf("Low"));
    expect(text).toContain("- and 3 more");
    expect(html).toContain('href="https://reports.nordlys.example/findings/1"');
    expect(visible(html)).toContain("PT-26-001-F1 · Critical");
  });

  it("is in the language of whoever gets it", () => {
    const mail = composeEmail([item({ finding: { ref: "PT-26-001-F1", title: "SQL injection", severity: "critical", note: "" } }), item({ kind: "deadline", late: true, path: "/findings/f2" })], look, "nb");
    expect(mail.subject).toBe("1 nytt funn å rette, 1 funn er over fristen");
    expect(mail.html).toContain('<html lang="nb"');
    expect(mail.text).toContain("- SQL injection (PT-26-001-F1 · Kritisk)");
    expect(mail.text).toContain("«Nye funn å rette» og «Frister» er slått på i varslene dine");
    // One that nobody has translated is in English.
    expect(composeTestEmail(look, "de").subject).toBe(composeTestEmail(look).subject);
  });

  it("shows a hostile title as text, on one line, and turns nothing in it into a link", () => {
    const title = `<img src=x onerror=alert(1)>" & 'x'\r\nBcc: all@evil.example\u202e https://evil.example/a www.evil.example`;
    const mail = composeEmail([item({ place: title, finding: { ref: "F-01", title, severity: "high", note: "" } })], { ...look, app: `${title}`, organisation: title });
    expect(mail.subject).toBe("1 new finding to fix");
    expect(mail.html).not.toMatch(/<img|onerror=alert\(1\)>"|\u202e/);
    expect(mail.html).toContain("&lt;img src=x onerror=alert(1)&gt;&quot; &amp; &#39;x&#39; Bcc");
    for (const part of [mail.text, mail.html]) expect(part).not.toMatch(/evil\.example|all@evil|https:\/\/evil/);
    expect(mail.text.split("\n").some((l) => l.startsWith("Bcc"))).toBe(false);
  });

  it("links only to this installation and loads nothing", () => {
    for (const { html } of [composeEmail([item(), item({ kind: "comment", place: "PT-26-001" })], look), composeTestEmail(look)]) {
      expect(links(html).length).toBeGreaterThan(0);
      for (const l of links(html)) expect(l.startsWith("https://reports.nordlys.example/")).toBe(true);
      expect(html).not.toMatch(/<img|<script|<link|@import|@font-face/i);
    }
  });

  it("cuts a long line and leaves ordinary text alone", () => {
    expect(emailLine("  SQL injection \n in search ")).toBe("SQL injection in search");
    expect(emailLine("x".repeat(500))).toHaveLength(160);
  });
});
