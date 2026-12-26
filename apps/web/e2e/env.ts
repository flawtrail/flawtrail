import { existsSync } from "node:fs";
import { resolve } from "node:path";

// The seeded admin account, from the repository's .env (or the environment).
// Every demo person in the seed shares the admin's password.
export function seedAdmin(): { email: string; password: string } {
  const file = resolve(import.meta.dirname, "../../../.env");
  if (existsSync(file) && !process.env.SEED_ADMIN_PASSWORD) process.loadEnvFile(file);
  const email = process.env.SEED_ADMIN_EMAIL;
  const password = process.env.SEED_ADMIN_PASSWORD;
  if (!email || !password) throw new Error("Set SEED_ADMIN_EMAIL and SEED_ADMIN_PASSWORD (see .env.example) and run pnpm db:seed.");
  return { email, password };
}

/** Demo people from packages/db/src/seed/org.ts, by the part they play in the tests. */
export const PEOPLE = {
  tester: "jonas.berg@nordlys.example",
  owner: "maria.haugen@nordlys.example",
  consultant: "lars.eriksen@fjordsecurity.example",
} as const;

/** Where the sessions are kept. Runs against different servers at the same time each need their own E2E_AUTH_DIR. */
export const AUTH_DIR = process.env.E2E_AUTH_DIR ?? "e2e/.auth";
export const storageFor = (who: "admin" | keyof typeof PEOPLE) => `${AUTH_DIR}/${who}.json`;
