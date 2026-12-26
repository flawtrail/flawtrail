/**
 * How one of the commands in package.json is run on this installation, for
 * messages that tell someone to. The images say it themselves (Dockerfile),
 * because there is no pnpm where they are used.
 */
export const commandLine = (command: string): string => `${process.env.COMMAND_PREFIX || "pnpm"} ${command}`;
