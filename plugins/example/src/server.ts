import { definePlugin, type FindingSummary, type Flawtrail } from "@flawtrail/plugin-kit";

const SEVERITIES = ["critical", "high", "medium", "low", "info"] as const;
type Severity = (typeof SEVERITIES)[number];
const isSeverity = (v: string): v is Severity => (SEVERITIES as readonly string[]).includes(v);

async function bySeverity(flawtrail: Flawtrail, engagementId?: string) {
  const count: Record<string, number> = {};
  let after: string | undefined;
  do {
    const page = await flawtrail.findings.list({ engagementId, limit: 200, after });
    for (const f of page.items) count[f.severity] = (count[f.severity] ?? 0) + 1;
    after = page.next ?? undefined;
  } while (after);
  return SEVERITIES.map((severity) => ({ severity, count: count[severity] ?? 0 }));
}

function addressOf({ settings }: Flawtrail): string {
  if (!settings.address) throw new Error("Fill in the test address in the plugin's settings first.");
  return String(settings.address);
}

async function send(flawtrail: Flawtrail, findingId: string, note?: string) {
  const address = addressOf(flawtrail);
  const finding = await flawtrail.findings.get(findingId);
  const signedIn = await flawtrail.secrets.has("token");
  const answer = await flawtrail.fetch(address, {
    method: "POST",
    body: { finding: finding.ref, url: finding.url, note },
    ...(signedIn && { auth: { bearer: "token" } }),
  });
  if (!answer.ok) throw new Error(`The test address answered with status ${answer.status}.`);
  await flawtrail.comments.add(finding.id, "Sent to the test address.");
  return { message: "Sent" };
}

export default definePlugin({
  events: {
    // Flawtrail says which finding it was; the plugin reads the rest itself.
    async released_finding({ findingId, time }, flawtrail) {
      if (!findingId) return;
      await flawtrail.storage.set("released", time, { finding: findingId });
      flawtrail.log.info("Released", findingId);
    },
  },

  schedules: {
    async count(_input, flawtrail) {
      const seen = await flawtrail.storage.list("released");
      await flawtrail.storage.set("count", seen.length);
    },
  },

  actions: {
    async greet({ findingId }, flawtrail) {
      const { greeting } = flawtrail.settings;
      if (!findingId) return { message: `${greeting}, ${flawtrail.person?.name}` };
      const finding = await flawtrail.findings.get(findingId);
      return { message: `${greeting} from “${finding.title}”` };
    },

    send: ({ findingId }, flawtrail) => send(flawtrail, findingId!),
  },

  // For AI agents. How far each one may go is its "level" in plugin.json.
  tools: {
    // "read": the agent gets the answer at once.
    count_findings: ({ engagement }, flawtrail) => bySeverity(flawtrail, engagement),
    // "ask": this runs once a person has read the note and said yes, with what they made of it.
    send_note: ({ finding, text }, flawtrail) => send(flawtrail, finding, text),
  },

  // Runs when an agent uses the tool, and again when a person opens the request. What it throws tells them why it can't be done, and the notes what will happen.
  reviews: {
    send_note: (_input, flawtrail) => ({ notes: [{ text: `This goes to ${new URL(addressOf(flawtrail)).host}.` }] }),
  },

  panels: {
    async seen({ findingId }, flawtrail) {
      const released = await flawtrail.storage.get<string>("released", { finding: findingId! });
      return {
        blocks: [
          { type: "facts", items: [{ label: "Seen by the example", value: released ? new Date(released).toISOString().slice(0, 10) : "Not yet", tone: released ? "success" : "neutral" }] },
        ],
        actions: ["greet"],
      };
    },
  },

  // On the home page of whoever adds it.
  widgets: {
    async severities(_input, flawtrail) {
      const all = await bySeverity(flawtrail);
      const open = all.reduce((n, s) => n + s.count, 0);
      if (!open) return null;
      return {
        blocks: [
          { type: "numbers", items: [{ value: open, label: "Findings" }, { value: all[0]!.count + all[1]!.count, label: "Critical or high", tone: "danger" }] },
          { type: "bars", items: all.map((s) => ({ label: s.severity[0]!.toUpperCase() + s.severity.slice(1), value: s.count })) },
        ],
        actions: ["greet"],
        href: "/findings",
      };
    },
  },

  // Called by views/playground.ts, with the rights of whoever is looking.
  calls: {
    overview: (_input, flawtrail) => bySeverity(flawtrail),
  },

  checks: {
    async titles({ engagementId }, flawtrail) {
      const { items } = await flawtrail.findings.list({ engagementId, limit: 200 });
      const longest = Number(flawtrail.settings.longest);
      return items.filter((f) => f.title.length > longest).map((f) => ({ message: `The title of ${f.ref ?? f.title.slice(0, 40)} has more than ${longest} characters.`, href: `/findings/${f.id}` }));
    },
  },

  importers: {
    lines({ text }) {
      const issues = [];
      let skipped = 0;
      for (const line of text.split(/\r?\n/)) {
        if (!line.trim() || line.startsWith("#")) continue;
        const [severity = "", target = "", ...title] = line.split(",").map((s) => s.trim());
        if (!isSeverity(severity) || !title.length) skipped++;
        else issues.push({ rule: title.join(", ").toLowerCase(), title: title.join(", "), severity, affected: [target] });
      }
      return { issues, skipped };
    },
  },

  exporters: {
    async titles({ engagementId }, flawtrail) {
      const engagement = await flawtrail.engagements.get(engagementId);
      const all: FindingSummary[] = [];
      let after: string | undefined;
      do {
        const page = await flawtrail.findings.list({ engagementId, limit: 200, after });
        all.push(...page.items);
        after = page.next ?? undefined;
      } while (after);
      return { fileName: `${engagement.code} titles`, files: [{ path: "titles.txt", text: all.map((f) => `${f.ref ?? "-"}\t${f.severity}\t${f.title}\n`).join("") }] };
    },
  },

  hooks: {
    async note({ query, headers, body }, flawtrail) {
      if (!(await flawtrail.secrets.verify("hookSecret", body, headers["x-signature"] ?? ""))) return { status: 401, body: "The signature isn't right." };
      if (!query.engagement || !body.trim()) return { status: 400, body: "Send a text, and say which engagement it is for." };
      await flawtrail.notes.add(query.engagement, body.slice(0, 2000));
      return { status: 201, body: "Added" };
    },
  },
});
