import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { fakes, HOSTILE, HUGE, testMessages, type Platform } from "../../shared/test/messages.ts";

interface Text {
  type: string;
  text: string;
  verbatim?: boolean;
}
type Block = { type: "context"; elements: Text[] } | { type: "header" | "section"; text: Text };
const message = (body: string) => JSON.parse(body) as { text: string; blocks: Block[] };
const texts = (body: string) => message(body).blocks.flatMap((b) => (b.type === "context" ? b.elements : [b.text]));
/** What Slack makes of its own markup. */
const shown = (t: Text) => t.text.replace(/<[^|>]+\|([^>]+)>/g, "$1").replace(/^\*(.+)\*$/gm, "$1").replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&amp;", "&");

const slack: Platform = {
  folder: fileURLToPath(new URL("..", import.meta.url)),
  name: "Slack",
  webhook: "https://hooks.slack.com/services/T000/B000/s3cret",
  host: "hooks.slack.com",
  read: (body) => texts(body).flatMap((t) => shown(t).split("\n")),
  // Everything between < and >: a link, or a mention somebody got in.
  links: (body) => texts(body).flatMap((t) => [...t.text.matchAll(/<([^|>]*)/g)].map((m) => m[1]!)),
};
testMessages(slack);
const { plugin, bodies } = fakes(slack);

it("a message is a heading, sections and a link", async () => {
  const p = await plugin();
  await p.event("retest_failed", { findingId: "f1" });
  expect(message(bodies(p)[0]!)).toEqual({
    text: "Retest failed, the finding is still open: PT-26-001-F01",
    blocks: [
      { type: "header", text: { type: "plain_text", text: "Retest failed, the finding is still open" } },
      { type: "section", text: { type: "mrkdwn", verbatim: true, text: "<https://flawtrail.test/findings/f1|PT-26-001-F01> · High · Customer portal" } },
      { type: "context", elements: [{ type: "mrkdwn", verbatim: true, text: "<https://flawtrail.test/findings/f1|Open in Flawtrail>" }] },
    ],
  });
});

it("stays inside what Slack takes", async () => {
  const p = await plugin(HUGE);
  await p.schedule("deadlines");
  const { blocks } = message(bodies(p)[0]!);
  expect(blocks.length).toBeLessThanOrEqual(50);
  for (const t of texts(bodies(p)[0]!)) expect(t.text.length).toBeLessThanOrEqual(t.type === "plain_text" ? 150 : 3000);
});

it("has room for an agent's message, whatever is in it", async () => {
  const p = await plugin({ person: { id: "u1", name: "Ada" } });
  await p.approve("post_message", { engagement: "e1", text: "&".repeat(600) });
  const [, title, words] = texts(bodies(p)[0]!);
  expect(title!.text).toBe("*PT-26-001*");
  expect(words!.text).toBe("&amp;".repeat(600));
  expect(words!.text.length).toBeLessThanOrEqual(3000);
});

it("escapes what people wrote, so nobody is mentioned", async () => {
  const p = await plugin({ settings: { titles: true }, findings: [{ id: "f1", ref: "PT-26-001-F01", severity: "high", ...HOSTILE }] });
  await p.event("retest_failed", { findingId: "f1" });
  const [body] = bodies(p);
  expect(message(body!).blocks[1]).toMatchObject({ text: { text: "<https://flawtrail.test/findings/f1|PT-26-001-F01> · High · &lt;!here&gt;|x · &lt;!channel&gt; &lt;https://evil.example|click&gt; &amp;amp; [here](https://evil.example) &lt;at&gt;all&lt;/at&gt; *x*" } });
  expect(texts(body!).filter((t) => t.type === "mrkdwn").every((t) => t.verbatim)).toBe(true);
});
