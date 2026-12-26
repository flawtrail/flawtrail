import { randomGroups } from "../password";

/** A password to use once: 20 random characters (99 bits) in groups of five. */
export const oneTimePassword = () => randomGroups(4, 5);

/** Something to copy from a terminal or a container's log, set apart from what is around it. */
export function boxed(lines: string[]): string {
  const width = Math.max(...lines.map((l) => l.length));
  const bar = "─".repeat(width + 4);
  return [`┌${bar}┐`, ...lines.map((l) => `│  ${l.padEnd(width)}  │`), `└${bar}┘`].join("\n");
}
