// Makes the compose file people download: docker-compose.yml with the finished
// images of a release instead of a build, so nobody needs the source to run it.
//
//   node scripts/release-compose.mjs ghcr.io/owner/repository 1.2.3 > compose.yaml
import { readFileSync } from "node:fs";

const [images, version] = process.argv.slice(2);
if (!/^[a-z0-9][a-z0-9./:_-]*$/.test(images ?? "") || !/^\d+\.\d+\.\d+(-[0-9a-z.-]+)?$/.test(version ?? "")) {
  console.error("Usage: node scripts/release-compose.mjs <images> <version>");
  process.exit(1);
}

let text = readFileSync(new URL("../docker-compose.yml", import.meta.url), "utf8").replaceAll("\r\n", "\n");
/** Replaces it exactly as many times as expected: a change to the file above must not go unnoticed here. */
function replace(what, by, times) {
  const found = text.match(what)?.length ?? 0;
  if (found !== times) throw new Error(`docker-compose.yml has ${what} ${found} times, not ${times}. Look at scripts/release-compose.mjs.`);
  text = text.replace(what, by);
}

replace(/ {4}build:\n {6}context: \.\n {6}target: ([a-z-]+)\n/g, (_, name) => `    image: ${images}/${name}:${version}\n`, 4);
replace(/ {4}profiles: \["app"\]\n/g, "", 6);
// Only for development, where the apps run outside Docker.
replace(/ {4}ports:\n {6}- "127\.0\.0\.1:\$\{POSTGRES_PORT:-5442\}:5432"\n/g, "", 1);
// A published port needs the ordinary network. Without one, the database has no way out.
replace(/(?<= {4}user: postgres\n(?: {4}.*\n){2} {4}networks: )\[default, database\]/g, "[database]", 1);
replace(/node scripts\/setup-env\.mjs/g, "setup:env", 2);
replace(
  /^(?:#.*\n)+/g,
  `# Version ${version}. In a folder of its own, with this file in it:
#
#   docker run --rm -v "\${PWD}:/here" ${images}/tools:${version} setup:env    # writes .env with random secrets
#   docker compose up -d                                 # starts everything
#   docker compose logs tools                            # the first administrator's password
#
#   docker compose run --rm tools db:seed                # example data, for a demo
#   docker compose down                                  # stop (data stays in the volumes)
#   docker compose down -v                               # stop and wipe the database and uploads
#
# To update: back up, put the compose.yaml of the new version in place of this
# one, and run "docker compose up -d" again.
#
# The app is published on localhost only: put a reverse proxy (TLS) in front.
# WEB_PORT in .env changes the port.
`,
  1,
);
process.stdout.write(text);
