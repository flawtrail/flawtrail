import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

// Each platform has a manifest of its own, so nothing but this keeps their
// settings and tools from drifting apart.
it("Slack and Teams offer the same, for their own webhook", () => {
  const [slack, teams] = ["slack", "teams"].map((id) => {
    const { settings, permissions, events, schedules, actions, tools, category } = JSON.parse(readFileSync(new URL(`../../${id}/plugin.json`, import.meta.url), "utf8"));
    return { settings: settings.filter((s: { key: string }) => s.key !== "webhook"), permissions, events, schedules, actions: actions.map(({ label: _, ...a }: { label: string }) => a), tools: JSON.stringify(tools).replaceAll("Slack", "Teams"), category };
  });
  expect(slack).toEqual(teams);
});
