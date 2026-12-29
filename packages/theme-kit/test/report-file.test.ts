import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { readReportFile } from "../src/report-file";
import { emptyFolder } from "./kit";

const dir = emptyFolder();
mkdirSync(join(dir, "reports"));
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="4" height="4"/>';
writeFileSync(join(dir, "outside.svg"), SVG);
writeFileSync(join(dir, "reports/inside.svg"), SVG);
const read = (report: unknown) => {
  const path = join(dir, "reports/report.json");
  writeFileSync(path, typeof report === "string" ? report : JSON.stringify(report, null, 2));
  return readReportFile(path);
};
const withPicture = (picture: string) => ({ title: "Meters", findings: [{ title: "One", evidence: [{ caption: "It", picture }] }] });

it("needs only a title", async () => {
  const { meta, sections, data } = await read({ title: "Meters" });
  expect(meta.title).toBe("Meters");
  expect(sections.length).toBeGreaterThan(1);
  expect(data.findings).toEqual([]);
});

it("takes its severity from the CVSS score, and its texts as Markdown", async () => {
  const { data } = await read({ title: "Meters", findings: [{ title: "One", cvss: "CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H", description: "- a list" }] });
  expect(data.findings[0]).toMatchObject({ severity: "critical", description: { content: [{ type: "bulletList" }] } });
});

it("says on which line a mistake is", async () => {
  await expect(read({ title: "Meters", findings: [{ title: "One", severty: "high" }] })).rejects.toThrow(/report\.json:\d+ {2}findings\.0: .*severty/);
  await expect(read('{ "title": "Meters", }')).rejects.toThrow(/isn't valid JSON/);
});

it("takes pictures beside it, and none from elsewhere", async () => {
  expect((await read(withPicture("inside.svg"))).pictures.get("report-1")!.type).toBe("image/svg+xml");
  for (const name of ["../outside.svg", join(dir, "outside.svg"), "gone.svg", "."]) await expect(read(withPicture(name)), name).rejects.toThrow(/isn't in/);
  await expect(read(withPicture("report.json"))).rejects.toThrow(/isn't a picture/);
});
