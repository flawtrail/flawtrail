import { cpSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { inPackage } from "./kit";

// A theme that lays out a report of its own: every reason the paginator has, on pages that
// are easy to count.

export const DOCUMENT = `<report-flow>
  <div class="tall" style="height: 100mm">Before</div>
  <h2 class="kept">Priority findings</h2>
  <theme-risk-box :lines="3" />
  <div data-page-break></div>
  <p class="after">After the break</p>
  <div class="sk-table-wrap"><table><thead><tr><th>Host</th></tr></thead><tbody><tr v-for="n in 60" class="line"><td>Row {{ n }}</td></tr></tbody></table></div>
  <div class="too-tall" data-atom style="height: 400mm">Too tall</div>
  <p class="next">After it</p>
  <h1 class="chapter">Chapter</h1>
  <p class="words"><a href="#there">A link</a> in the text.</p>
  <theme-risk-box v-for="n in 2" :lines="n" />
</report-flow>
`;
export const BOX = `<div class="box">
  <div class="chart"><b v-for="n in props.lines" class="bar">{{ n }}</b></div>
</div>
<style>
.box { height: 160mm; padding: 4mm; border: 1px solid; color: #333 }
.chart { display: flex; gap: 10%; height: 63.4mm; padding: 2mm; color: red; }
.box .chart { color: var(--d-primary) }
</style>
`;

/** Puts it into an empty folder, or one that isn't there yet. */
export function fernlight(folder: string): void {
  cpSync(inPackage("test/mossgate"), folder, { recursive: true });
  const write = (file: string, text: string) => writeFileSync(join(folder, file), text);
  write("templates/document.vue", DOCUMENT);
  write("components/risk-box.vue", BOX);
  write("components/risk-box.json", JSON.stringify({ label: "Risk box", properties: [{ key: "lines", label: "Lines", kind: "number", default: 1, max: 20 }] }));
  const theme = JSON.parse(readFileSync(join(folder, "theme.json"), "utf8")) as { values: Record<string, object> };
  theme.values.page = { h1NewPage: true };
  write("theme.json", JSON.stringify(theme));
}
