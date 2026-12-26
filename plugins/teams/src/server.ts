import { messages, severityName, type Item, type Message } from "../../shared/src/messages.ts";

// An Adaptive Card.
// https://learn.microsoft.com/microsoftteams/platform/webhooks-and-connectors/how-to/connectors-using
// A TextBlock reads Markdown. The runs of a RichTextBlock don't, so there is
// nothing to escape.

const COLOR: Partial<Record<Item["severity"], string>> = { critical: "Attention", high: "Attention", medium: "Warning" };

const run = (text: string, more: object = {}) => ({ type: "TextRun", text, ...more });
const row = (...inlines: object[]) => ({ type: "RichTextBlock", inlines });
const finding = ({ ref, url, severity, facts }: Item) =>
  row(run(ref, { selectAction: { type: "Action.OpenUrl", url } }), run(" · "), run(severityName(severity), { weight: "Bolder", color: COLOR[severity] ?? "Default" }), run(["", ...facts].join(" · ")));

const write = ({ headline, groups, link }: Message) => ({
  type: "message",
  attachments: [
    {
      contentType: "application/vnd.microsoft.card.adaptive",
      contentUrl: null,
      content: {
        $schema: "http://adaptivecards.io/schemas/adaptive-card.json",
        type: "AdaptiveCard",
        version: "1.2",
        body: [
          row(run(headline, { weight: "Bolder", size: "Medium" })),
          ...groups.flatMap((g, i) => {
            const rows = [...(g.title ? [row(run(g.title, { weight: "Bolder" }))] : []), ...(g.text ?? "").split("\n").filter(Boolean).map((l) => row(run(l))), ...g.items.map(finding), ...(g.more ? [row(run(g.more, { isSubtle: true }))] : [])];
            return i ? [{ ...rows[0], separator: true, spacing: "Medium" }, ...rows.slice(1)] : rows;
          }),
        ],
        actions: [{ type: "Action.OpenUrl", title: link.label, url: link.url }],
        msteams: { width: "Full" },
      },
    },
  ],
});

export default messages({ name: "Teams", write });
