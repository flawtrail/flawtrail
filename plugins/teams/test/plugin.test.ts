import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { fakes, HOSTILE, HUGE, testMessages, type Platform } from "../../shared/test/messages.ts";

interface Card {
  body: { type: string; separator?: boolean; inlines: { text: string; color?: string; selectAction?: { url: string } }[] }[];
  actions: { title: string; url: string }[];
}
const card = (body: string) => (JSON.parse(body) as { attachments: { content: Card }[] }).attachments[0]!.content;

const teams: Platform = {
  folder: fileURLToPath(new URL("..", import.meta.url)),
  name: "Teams",
  webhook: "https://default0000.00.environment.api.powerplatform.com:443/powerautomate/automations/direct/workflows/abc/triggers/manual/paths/invoke?api-version=1&sig=s3cret",
  host: "*.environment.api.powerplatform.com",
  read: (body) => [...card(body).body.map((b) => b.inlines.map((i) => i.text).join("")), ...card(body).actions.map((a) => a.title)],
  links: (body) => [...card(body).body.flatMap((b) => b.inlines.flatMap((i) => i.selectAction?.url ?? [])), ...card(body).actions.map((a) => a.url)],
};
// The address without its port, as it goes out.
testMessages({ ...teams, webhook: new URL(teams.webhook).href });
const { plugin, bodies } = fakes(teams);

it("a message is one Adaptive Card", async () => {
  const p = await plugin();
  await p.event("retest_failed", { findingId: "f1" });
  expect(JSON.parse(bodies(p)[0]!)).toEqual({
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
            { type: "RichTextBlock", inlines: [{ type: "TextRun", text: "Retest failed, the finding is still open", weight: "Bolder", size: "Medium" }] },
            {
              type: "RichTextBlock",
              inlines: [
                { type: "TextRun", text: "PT-26-001-F01", selectAction: { type: "Action.OpenUrl", url: "https://flawtrail.test/findings/f1" } },
                { type: "TextRun", text: " · " },
                { type: "TextRun", text: "High", weight: "Bolder", color: "Attention" },
                { type: "TextRun", text: " · Customer portal" },
              ],
            },
          ],
          actions: [{ type: "Action.OpenUrl", title: "Open in Flawtrail", url: "https://flawtrail.test/findings/f1" }],
          msteams: { width: "Full" },
        },
      },
    ],
  });
});

it("stays inside what Teams takes, with a line between the groups", async () => {
  const p = await plugin(HUGE);
  await p.schedule("deadlines");
  expect(Buffer.byteLength(bodies(p)[0]!)).toBeLessThan(28_000);
  expect(card(bodies(p)[0]!).body.filter((b) => b.separator)).toHaveLength(2);
});

it("gives each line of an agent's message a row of its own", async () => {
  const p = await plugin({ person: { id: "u1", name: "Ada" } });
  await p.approve("post_message", { engagement: "e1", text: "One\n\n**Two**" });
  const { body } = card(bodies(p)[0]!);
  expect(body.map((b) => b.inlines.map((i) => i.text).join(""))).toEqual(["A message about a test", "PT-26-001", "One", "**Two**"]);
  expect(body.every((b) => b.type === "RichTextBlock")).toBe(true);
});

it("sends what people wrote where Teams reads no Markdown and no mentions", async () => {
  const p = await plugin({ settings: { titles: true }, findings: [{ id: "f1", ref: "PT-26-001-F01", severity: "high", ...HOSTILE }] });
  await p.event("retest_failed", { findingId: "f1" });
  // Markdown is read in a TextBlock and a FactSet, and mentions come from "entities".
  expect(bodies(p)[0]).not.toMatch(/"TextBlock"|"FactSet"|"entities"/);
});
