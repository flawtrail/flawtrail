import { fileURLToPath } from "node:url";
import { defineCollection, defineContentConfig } from "@nuxt/content";
import { z } from "zod";
import { CHANGELOG, GUIDES } from "./guides";

const cwd = fileURLToPath(new URL("../..", import.meta.url));
const files = [...GUIDES.flatMap((g) => g.guides.map((d) => d.file)), CHANGELOG];

export default defineContentConfig({
  collections: {
    guides: defineCollection({
      type: "page",
      source: files.map((include) => ({ cwd, include })),
      schema: z.object({ file: z.string() }),
    }),
    // The README of a plugin, with what its plugin.json says. The example has a function of it too, to show how one is written.
    plugins: defineCollection({
      type: "page",
      source: { cwd, include: "plugins/*/README.md" },
      schema: z.object({ file: z.string(), name: z.string(), says: z.string(), icon: z.string(), category: z.string(), version: z.string(), source: z.string(), permissions: z.array(z.string()), asks: z.array(z.string()), hosts: z.array(z.string()), code: z.string().optional(), lines: z.array(z.string()).optional() }),
    }),
  },
});
