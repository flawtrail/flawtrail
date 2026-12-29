import { SAMPLE_STAGES, parseThemeTokens } from "@flawtrail/core";
import { editorReference } from "@flawtrail/renderer/editor-reference";
import { THEME_TOPICS, componentReference, componentReferenceParts, isThemeTopic, themeReference, themeReferenceParts } from "@flawtrail/renderer/theme-reference";
import type { Command } from "../cli";
import { choiceOf, reportIn } from "../report";
import { reportOf } from "../report-file";
import { Problem, say } from "../say";
import { REPORT_EXAMPLE } from "../report-example";
import { schemaAddress } from "../schemas";

const topics = [...Object.entries(THEME_TOPICS), ["report", "A report file of your own to look at a theme with"] as const, ["editor", "All that a code editor can suggest, as data: only with --json"] as const];

/** With what is in the made-up reports of every kind, in a theme with pictures, and then in a report and a theme that say next to nothing. */
async function forEditors() {
  const themed = (values: object) => ({ checked: { tokens: parseThemeTokens(values), components: [] } });
  const picture = { assetId: "picture" };
  const full = themed({ identity: { logo: picture, logoInverse: picture }, cover: { image: picture } });
  const bare = await reportOf({ title: "Customer platform", findings: [{ title: "Nobody has written this yet" }] });
  bare.meta.date = "";
  bare.data.sla = { critical: null, high: null, medium: null, low: null, info: 365 };
  return editorReference([...SAMPLE_STAGES.map((stage) => reportIn(full, choiceOf({ stage }, false))), reportIn(themed({}), choiceOf({}, true), bare)]);
}

export const reference: Command = {
  about: "what a theme can use, by topic",
  help: `flawtrail-theme reference [topic or component]

What a theme can be made of, in this version. With the name of a built-in
component, such as severity-summary: its properties, and what the theme's own
version of it can read.

${topics.map(([t, about]) => `  ${t.padEnd(11)} ${about}`).join("\n")}
  all         Everything`,
  options: {},
  async run([topic, ...more], { json }) {
    if (more.length) throw new Problem("Give one topic.");
    if (!topic) {
      say(json ? JSON.stringify(Object.fromEntries(topics)) : `flawtrail-theme reference <topic>\n\n${topics.map(([t, about]) => `  ${t.padEnd(11)} ${about}`).join("\n")}\n  all         Everything`);
      return 0;
    }
    if (topic === "report") {
      say(json ? JSON.stringify(REPORT_EXAMPLE) : `# report: ${topics.find(([t]) => t === "report")![1]}\n\nWrite it as below and give it with --report <file.json>. Only the title is needed. Use made-up data.\nTexts are Markdown. Every field, with what it can be: ${schemaAddress("report")}\n\n${JSON.stringify(REPORT_EXAMPLE, null, 2)}`);
      return 0;
    }
    if (topic === "editor") {
      if (!json) throw new Problem("That is for programs: flawtrail-theme reference editor --json");
      say(JSON.stringify(await forEditors()));
      return 0;
    }
    const component = componentReference(topic);
    if (component) {
      say(json ? JSON.stringify(componentReferenceParts(topic)) : component);
      return 0;
    }
    if (topic !== "all" && !isThemeTopic(topic)) throw new Problem(`There is no topic "${topic}", and no built-in component with that name. Topics: ${topics.map(([t]) => t).join(", ")}, all.`);
    const one = topic === "all" ? undefined : topic;
    say(json ? JSON.stringify(themeReferenceParts(one)) : themeReference(one));
    return 0;
  },
};
