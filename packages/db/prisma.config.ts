// For the command line tool of Prisma, which only developers use: it doesn't read .env by itself.
import { config } from "dotenv";
import { fileURLToPath } from "node:url";
import { defineConfig } from "@prisma/orm-postgres/config";
import { idsInSchema } from "./src/ids";
import { definePrismaConfig } from "prisma/config";

config({ path: fileURLToPath(new URL("../../.env", import.meta.url)), quiet: true });

export default definePrismaConfig({
  orm: defineConfig({
    contract: "./prisma/schema.prisma",
    extensions: [idsInSchema],
    output: "./src/generated",
    // Empty right after cloning. "pnpm install" makes the contract, which needs no database.
    db: { connection: process.env.DATABASE_DIRECT_URL || process.env.DATABASE_URL || "" },
  }),
});
