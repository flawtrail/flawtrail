import { Sandbox } from "@flawtrail/plugin-kit/sandbox";
import { createHost } from "./server.ts";

const token = process.env.PLUGIN_HOST_TOKEN ?? "";
const production = process.env.NODE_ENV === "production";
if (production && token.length < 32) throw new Error("PLUGIN_HOST_TOKEN must be set (32+ characters). Generate: openssl rand -hex 32");

const port = Number(process.env.PLUGIN_HOST_PORT ?? 3010);
// On a developer's machine only that machine can reach it.
const address = process.env.PLUGIN_HOST_BIND || (production ? "0.0.0.0" : "127.0.0.1");
const sandbox = new Sandbox({ spare: 2, max: Number(process.env.PLUGIN_HOST_CONCURRENCY ?? 4) });
const server = createHost({ sandbox, token });
// A run can take minutes; the sandbox keeps its own time.
server.requestTimeout = 0;
server.listen(port, address, () => console.log(JSON.stringify({ level: "info", message: "plugin host started", address, port })));

function stop() {
  server.close(() => process.exit(0));
  void sandbox.close();
  // Plugins still running are stopped with it: the web app reports them as failed.
  setTimeout(() => process.exit(0), 5_000).unref();
}
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
