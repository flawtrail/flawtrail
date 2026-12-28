// Looks for known vulnerabilities in every image Flawtrail starts, and fails when there
// is one that an update would fix. Needs Docker, and the images of ours:
//
//   IMAGES=local VERSION=0.0.0 docker buildx bake -f docker-bake.hcl --load
//   node scripts/scan-images.mjs local 0.0.0                 # what an installation runs
//   node scripts/scan-images.mjs local 0.0.0 --monitoring    # docker-compose.monitoring.yml too
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const TRIVY = "aquasec/trivy:0.77.0@sha256:6c905f47039ccead7e05e9c452b9a880e02d5a410d7eb6b70fa71fd9f7f54a36";
const OURS = ["web", "worker", "plugin-host", "tools"];

/**
 * What others made is as new as they have it. It may have what is listed here, because
 * nobody gets to it. An entry goes when their next version is without it.
 */
const KNOWN = {
  // Neither is started: npm came with their Node.js, and pebble with their Ubuntu.
  "ghcr.io/browserless/chromium": ["--skip-dirs", "/usr/src/.nvm/versions/node/*/lib/node_modules/npm", "--skip-files", "/usr/bin/pebble"],
  // .trivyignore.yaml says why.
  "meyay/languagetool": ["--ignorefile", "/known.yaml"],
  // gosu is for starting as root, which nobody does here. It was built with an older Go,
  // but uses none of what is wrong in it: `govulncheck -mode=binary gosu` finds nothing.
  postgres: ["--skip-files", "/usr/local/bin/gosu", "--ignorefile", "/known.yaml"],
};

const [images, version, monitoring] = process.argv.slice(2);
if (!images || !version || (monitoring && monitoring !== "--monitoring")) {
  console.error("Usage: node scripts/scan-images.mjs <images> <version> [--monitoring]");
  process.exit(2);
}

const known = fileURLToPath(new URL("../.trivyignore.yaml", import.meta.url));
const named = (file) => [...readFileSync(new URL(`../${file}`, import.meta.url), "utf8").matchAll(/^ +image: (\S+)/gm)].map((m) => m[1]);

const FOUND = 3;

/**
 * Whether it is clean. Trivy keeps its list of vulnerabilities in the volume between two images. What
 * others made it reads where they have it, because a copy of each fills the disk of a runner.
 */
function clean(image, options) {
  console.log(`\n${image}`);
  const r = spawnSync(
    "docker",
    ["run", "--rm", "-v", "/var/run/docker.sock:/var/run/docker.sock", "-v", "flawtrail-trivy:/root/.cache", "-v", `${known}:/known.yaml:ro`, TRIVY]
      .concat(["image", "--quiet", "--scanners", "vuln", "--ignore-unfixed", "--table-mode", "detailed", "--exit-code", String(FOUND)], options, image),
    { stdio: "inherit" },
  );
  if (r.error) throw r.error;
  if (r.status !== 0 && r.status !== FOUND) {
    console.error(`\nCouldn't look into ${image}. That says nothing about vulnerabilities in it.`);
    process.exit(2);
  }
  return r.status === 0;
}

const theirs = (file, severity) =>
  named(file).filter((image) => !clean(image, ["--image-src", "remote", "--severity", severity, ...(KNOWN[image.split(":")[0]] ?? [])]));

const dirty = [
  ...OURS.map((name) => `${images}/${name}:${version}`).filter((image) => !clean(image, [])),
  ...theirs("docker-compose.yml", "HIGH,CRITICAL"),
  // To look at how the app is doing, on this machine only. They carry programs built with an older Go.
  ...(monitoring ? theirs("docker-compose.monitoring.yml", "CRITICAL") : []),
];
if (dirty.length) {
  console.error(`\nAn update fixes a known vulnerability in: ${dirty.join(", ")}`);
  process.exit(1);
}
console.log("\nNothing that an update would fix.");
