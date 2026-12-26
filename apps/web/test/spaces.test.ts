import { globSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

const app = fileURLToPath(new URL("../app/", import.meta.url));

// Vue drops a space at the start of an element: "Erik<b> {{ when }}</b>" is shown as
// "Erikjust now". Write {{ ` ${when}` }} there.
it("no text loses the space before it", () => {
  const lost = globSync("**/*.vue", { cwd: app }).flatMap((f) =>
    readFileSync(app + f, "utf8").split("\n").flatMap((line, i) => (/[^\s>]<(template|span|b|strong|em|a)\b[^>]*(?<!\/)> \{\{/.test(line) ? [`${f}:${i + 1}`] : [])),
  );
  expect(lost).toEqual([]);
});
