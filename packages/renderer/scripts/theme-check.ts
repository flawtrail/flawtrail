import { readFileSync } from "node:fs";
import { basename, resolve } from "node:path";
import { DEMO, findMentions, themeCodeFiles } from "@flawtrail/core";
import { PackageError } from "@flawtrail/plugin-kit/package";
import { readTheme } from "@flawtrail/plugin-kit/theme";
import { checkSharedTheme } from "../src/custom/index";

// Whether shared report themes work, and what a person has to look at before
// they are listed: pnpm theme:check <file.report-theme.json> ...
// Nothing in a file runs. Its templates are read, never executed.

const files = process.argv.slice(2);
if (!files.length) {
  console.log("Which files? pnpm theme:check <file.report-theme.json> ...");
  process.exit(1);
}
for (const file of files) {
  const say = (...lines: string[]) => console.log([`\n${basename(file)}`, ...lines.map((l) => `  ${l}`)].join("\n"));
  try {
    // pnpm runs this in the package's folder; the path is from where it was typed.
    const { theme: t, hash } = readTheme(readFileSync(resolve(process.env.INIT_CWD ?? ".", file), "utf8"));
    const r = checkSharedTheme(t);
    if (!r.ok) {
      say("Doesn't work:", ...r.problems.map((p) => `- ${p}`));
      process.exitCode = 1;
      continue;
    }
    const { tokens, components } = r.theme;
    const licenses = tokens.fonts.custom.map((f) => `${f.family}: ${t.assets.find((a) => a.id === f.assetId)?.license}`);
    const pictures = t.assets.filter((a) => !tokens.fonts.custom.some((f) => f.assetId === a.id)).map((a) => a.name);
    const written = Object.fromEntries(components.map((c) => [`${c.name} (component)`, `${c.template}\n${c.css}`]));
    const look = findMentions({ ...themeCodeFiles(tokens.code), ...written }, []).map((m) => `${m.file}, line ${m.line}: ${m.text}`);
    say(
      `${t.name} ${t.version} by ${t.publisher}, ${t.license}. It works.`,
      `SHA-256   ${hash}`,
      `Company   ${tokens.identity.companyName}${tokens.identity.companyName === DEMO.company ? "" : "  <- not the made-up one. Is it real?"}`,
      `Fonts     ${[...new Set(licenses)].join(", ") || "built in only"}`,
      `Pictures  ${pictures.join(", ") || "none"}`,
      `Components  ${components.map((c) => c.name).join(", ") || "none"}`,
      ...(look.length ? ["Look at these in its code:", ...look.map((l) => `- ${l}`)] : []),
    );
  } catch (e) {
    say(e instanceof PackageError || (e as NodeJS.ErrnoException).code ? (e as Error).message : String(e));
    process.exitCode = 1;
  }
}
