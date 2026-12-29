import { readFileSync } from "node:fs";
import { installedFrom } from "../app/utils/install.ts";

// Whether somebody without an account can get what the commands on /self-host fetch: the compose
// file, the image and the chart of the newest version in CHANGELOG.md.
//
//   node scripts/install.ts
//
// .github/workflows/website.yml runs it when the pages are out.

const version = /^## (\d+\.\d+\.\d+\S*)/m.exec(readFileSync(new URL("../../../CHANGELOG.md", import.meta.url), "utf8"))![1]!;
const { compose, tools, chart } = installedFrom(version);

async function inRegistry(name: string, tag: string) {
  const [host, ...path] = name.replace(/^oci:\/\//, "").split("/");
  const { token } = (await (await fetch(`https://${host}/token?scope=repository:${path.join("/")}:pull`)).json()) as { token?: string };
  const accept = ["application/vnd.oci.image.index.v1+json", "application/vnd.oci.image.manifest.v1+json"].join(", ");
  return fetch(`https://${host}/v2/${path.join("/")}/manifests/${tag}`, { headers: { accept, authorization: `Bearer ${token}` } });
}

const answers: [string, Response][] = [
  [compose, await fetch(compose)],
  [tools, await inRegistry(tools.slice(0, tools.lastIndexOf(":")), version)],
  [`${chart} ${version}`, await inRegistry(chart, version)],
];
for (const [what, answer] of answers) console.log(answer.ok ? "Can be fetched:" : `Can't be fetched, ${answer.status}:`, what);
if (answers.some(([, answer]) => !answer.ok)) process.exit(1);
