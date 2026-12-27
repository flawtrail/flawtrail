import { config } from "dotenv";
import { loadTexts } from "@flawtrail/i18n/files";
import { fileURLToPath } from "node:url";
import type { PrismaClient } from "../generated/client";
import { SetupError } from "./error";

/** The repository's .env. What the environment already has wins. */
export function loadEnv(): void {
  config({ path: fileURLToPath(new URL("../../../../.env", import.meta.url)), quiet: true });
}

/** Runs a command, says in plain words what went wrong, and lets go of the database. */
export async function run(prisma: PrismaClient, command: () => Promise<void>): Promise<void> {
  try {
    // For the headings of the reports it makes.
    loadTexts();
    await command();
  } catch (e) {
    console.error(e instanceof SetupError ? `\n${e.message}\n` : e);
    process.exitCode = 1;
  } finally {
    await prisma.$disconnect();
  }
}
