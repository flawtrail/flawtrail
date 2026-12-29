import { parseArgs, type ParseArgsOptionsConfig } from "node:util";
import { loadTexts } from "@flawtrail/i18n/files";
import { check } from "./commands/check";
import { dev } from "./commands/dev";
import { init } from "./commands/init";
import { mcp } from "./commands/mcp";
import { open, pack } from "./commands/pack";
import { reference } from "./commands/reference";
import { render } from "./commands/render";
import { closeChrome } from "./chrome";
import { Problem, say, tell } from "./say";

export type Options = Record<string, string | boolean | undefined>;

export interface Command {
  /** One line for the list of commands. */
  about: string;
  help: string;
  options: ParseArgsOptionsConfig;
  /** Answers with the exit code. */
  run: (args: string[], options: Options) => Promise<number>;
}

const COMMANDS: Record<string, Command> = { init, dev, check, render, mcp, pack, open, reference };

const HELP = `Makes, shows and checks report themes for Flawtrail.

${Object.entries(COMMANDS)
  .map(([name, c]) => `  flawtrail-theme ${name.padEnd(10)} ${c.about}`)
  .join("\n")}

"flawtrail-theme <command> --help" says more. With --json each of them answers for programs.
It ends with 0 when all is well, 1 when something is wrong with the theme, and 2 when the
command was used wrongly or can't work on this computer.
`;

async function main(argv: string[]): Promise<number> {
  const [name, ...rest] = argv;
  if (!name || name === "--help" || name === "-h" || name === "help") {
    say(HELP);
    return name ? 0 : 2;
  }
  const command = Object.hasOwn(COMMANDS, name) ? COMMANDS[name]! : undefined;
  if (!command) throw new Problem(`There is no command "${name}". There are: ${Object.keys(COMMANDS).join(", ")}.`);
  let parsed: { values: Options; positionals: string[] };
  try {
    parsed = parseArgs({ args: rest, allowPositionals: true, options: { ...command.options, json: { type: "boolean" }, help: { type: "boolean", short: "h" } } }) as typeof parsed;
  } catch (e) {
    throw new Problem(`${(e as Error).message.split(". To specify")[0]} "flawtrail-theme ${name} --help" says what there is.`);
  }
  if (parsed.values.help) {
    say(command.help);
    return 0;
  }
  loadTexts();
  return command.run(parsed.positionals, parsed.values);
}

// Whoever read it has enough, as with "| head".
process.stdout.on("error", (e: NodeJS.ErrnoException) => {
  if (e.code !== "EPIPE") throw e;
  process.exit();
});

try {
  process.exitCode = await main(process.argv.slice(2));
} catch (e) {
  const said = e instanceof Problem;
  const message = said ? e.message : `That didn't work: ${(e as Error)?.message ?? e}`;
  if (process.argv.includes("--json")) say(JSON.stringify({ error: message }));
  else tell(message);
  if (!said && process.env.DEBUG) tell(String((e as Error)?.stack));
  process.exitCode = said ? e.code : 2;
} finally {
  await closeChrome();
}
