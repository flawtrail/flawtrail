// Prisma 7 CLI configuration. The CLI no longer reads .env by itself, so
// load the workspace root .env explicitly.
import { config } from "dotenv";
import { fileURLToPath } from "node:url";
import { defineConfig } from "prisma/config";

config({ path: fileURLToPath(new URL("../../.env", import.meta.url)), quiet: true });

export default defineConfig({
  schema: "prisma/schema.prisma",
  // Empty right after cloning. Making the client, which "pnpm install" does, needs no database.
  datasource: { url: process.env.DATABASE_DIRECT_URL || process.env.DATABASE_URL || "" },
});
