// Runs the theme kit for the extension: node start-kit.mjs <cli.js> <arguments …>
// It ends, with the browser it started, when VS Code lets go of it or is gone itself.
import { pathToFileURL } from "node:url";

process.once("disconnect", () => {
  // The kit closes its server on this, and what drives Chrome closes that.
  if (!process.emit("SIGTERM")) process.exit();
  setTimeout(() => process.exit(), 3000).unref();
});
// Waiting for that mustn't keep it from ending when it is done.
process.channel?.unref();

const [cli] = process.argv.splice(2, 1);
await import(pathToFileURL(cli).href);
