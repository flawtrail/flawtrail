import { Config } from "@remotion/cli/config";

// For the studio. scripts/render.ts makes the film.
Config.setPublicDir("dist");
Config.setEntryPoint("src/index.ts");
