// `pnpm setup:env`: writes .env from .env.example, with every secret filled in
// at random. Needs nothing but Node, so it also runs before `pnpm install`. An
// .env that exists is never changed. With a folder after it, the file goes there.
import { randomBytes } from "node:crypto";
import { chownSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const folder = process.argv[2] ? resolve(process.argv[2]) : root;
const file = join(folder, ".env");
const SECRETS = ["NUXT_APP_SECRET", "SECRETS_KEY", "BROWSERLESS_TOKEN", "PLUGIN_HOST_TOKEN", "POSTGRES_PASSWORD"];

let text = readFileSync(join(root, ".env.example"), "utf8");
for (const name of SECRETS) {
  const line = new RegExp(`^${name}=.*$`, "m");
  if (!line.test(text)) throw new Error(`.env.example has no line for ${name}.`);
  text = text.replace(line, `${name}=${randomBytes(32).toString("hex")}`);
}
// The address of the database has its password in it, and files like this one can't refer to a line above.
text = text.replaceAll(":PASSWORD@", `:${/^POSTGRES_PASSWORD=(.*)$/m.exec(text)[1]}@`);

try {
  // "wx" fails when the file exists; only its owner may read it.
  writeFileSync(file, text, { flag: "wx", mode: 0o600 });
  // In a container this is root, and the folder belongs to whoever runs it.
  if (process.getuid?.() === 0) chownSync(file, statSync(folder).uid, statSync(folder).gid);
  console.log("Wrote .env with new random secrets. Keep a copy somewhere safe: without SECRETS_KEY, every uploaded file and every backup is lost, and so are stored keys and tokens.");
} catch (e) {
  if (e.code !== "EEXIST") throw e;
  const now = readFileSync(file, "utf8");
  const missing = SECRETS.filter((n) => !new RegExp(`^${n}=(?!change-me)\\S+`, "m").test(now));
  console.log(`.env already exists and was not changed.${missing.length ? ` Not set in it: ${missing.join(", ")}.` : ""}`);
}
