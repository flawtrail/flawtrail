import { messages, severityName, type Message } from "../../shared/src/messages.ts";

/** The most characters a section takes. */
const SECTION = 3000;

// https://docs.slack.dev/messaging/formatting-message-text/#escaping
const text = (s: string) => s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
const link = (label: string, url: string) => `<${text(url)}|${text(label)}>`;
/** verbatim: Slack makes no links or mentions of its own. */
const mrkdwn = (written: string) => ({ type: "mrkdwn", text: written, verbatim: true });

/** Lines in as few sections as they fit in. */
function sections(lines: string[]) {
  const full: string[] = [];
  for (const line of lines) {
    const last = full.at(-1);
    if (last && last.length + line.length < SECTION) full[full.length - 1] = `${last}\n${line}`;
    else full.push(line);
  }
  return full.map((s) => ({ type: "section", text: mrkdwn(s) }));
}

const write = ({ headline, about, groups, link: open }: Message) => ({
  // For notifications.
  text: text(about ? `${headline}: ${about}` : headline),
  blocks: [
    { type: "header", text: { type: "plain_text", text: headline } },
    ...groups.flatMap((g) =>
      sections([
        ...(g.title ? [`*${text(g.title)}*`] : []),
        ...(g.text ? [text(g.text)] : []),
        // The link comes first, so nothing in a title can reach it.
        ...g.items.map((i) => [link(i.ref, i.url), severityName(i.severity), ...i.facts.map(text)].join(" · ")),
        ...(g.more ? [g.more] : []),
      ]),
    ),
    { type: "context", elements: [mrkdwn(link(open.label, open.url))] },
  ],
});

export default messages({ name: "Slack", write });
