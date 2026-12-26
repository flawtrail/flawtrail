// What the `tools` image can do. The same names as in package.json, with or
// without `pnpm` in front, so the documentation fits an image and a checkout.
//
//   docker compose run --rm tools admin:password
import { fileURLToPath } from "node:url";

const BACKUP = "../packages/db/dist/setup/backup.mjs";
/** The file, and what comes before the arguments somebody typed. */
const COMMANDS = {
  "db:setup": ["../packages/db/dist/setup/index.mjs"],
  "db:seed": ["../packages/db/dist/seed.mjs"],
  "admin:password": ["../packages/db/dist/setup/admin-password.mjs"],
  "files:move": ["../packages/db/dist/setup/files-move.mjs"],
  "demo:reset": ["../packages/db/dist/setup/demo-reset.mjs"],
  backup: [BACKUP, "make"],
  "backup:list": [BACKUP, "list"],
  "backup:check": [BACKUP, "check"],
  "backup:restore": [BACKUP, "restore"],
  // The folder on the host, mounted here.
  "setup:env": ["./setup-env.mjs", "/here"],
};

const args = process.argv.slice(2);
if (args[0] === "pnpm") args.shift();
const [name, ...typed] = args;
const [path, ...first] = Object.hasOwn(COMMANDS, name) ? COMMANDS[name] : [];
if (!path) {
  console.error(`There is no command "${name ?? ""}". There are: ${Object.keys(COMMANDS).join(", ")}.`);
  process.exit(1);
}

if (name !== "setup:env" && process.getuid?.() === 0) {
  // Files it stores have to belong to the user the app runs as.
  process.setgid("node");
  process.setuid("node");
  process.env.HOME = "/home/node";
}
const file = new URL(path, import.meta.url);
process.argv = [process.argv[0], fileURLToPath(file), ...first, ...typed];
await import(file);
