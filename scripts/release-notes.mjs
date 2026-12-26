// What CHANGELOG.md says about a version, for its release. Fails when the version
// isn't there, or isn't the one the app says it is.
//
//   node scripts/release-notes.mjs 1.2.3
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8").replaceAll("\r\n", "\n");
const wanted = process.argv[2] ?? "";

const app = JSON.parse(read("apps/web/package.json")).version;
const section = read("CHANGELOG.md").split(/^## /m).slice(1).find((s) => s.split("\n", 1)[0].trim().split(" ")[0] === wanted);
const problem = app !== wanted ? `apps/web/package.json says ${app}.` : !section ? `CHANGELOG.md has no "## ${wanted}".` : "";
if (problem) {
  console.error(`Can't release "${wanted}": ${problem} See docs/RELEASING.md.`);
  process.exit(1);
}
// In the changelog a link starts at the repository's folder. On the page of a release it needs the whole address.
const { GITHUB_SERVER_URL, GITHUB_REPOSITORY } = process.env;
const files = GITHUB_REPOSITORY ? `${GITHUB_SERVER_URL}/${GITHUB_REPOSITORY}/blob/v${wanted}/` : "";
console.log(section.slice(section.indexOf("\n")).trim().replace(/\]\((?!https?:|#)/g, `](${files}`));
