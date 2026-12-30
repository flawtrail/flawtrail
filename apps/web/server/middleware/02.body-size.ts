import type { IncomingMessage } from "node:http";
import { REQUEST_MAX } from "../utils/validate";

// How much one request may send. Uploads and imports have closer limits of
// their own; this is what the server is willing to hold in memory at all.
const MB = 1024 * 1024;
/** Routes that anyone can call, without an account. */
const OPEN: [string, number][] = [
  ["/api/auth/", 64 * 1024],
  ["/api/oauth/", 64 * 1024],
  ["/api/shared/", 4 * 1024],
  ["/api/plugins/hooks/", MB],
];
const WITH_BODY = new Set(["POST", "PUT", "PATCH", "DELETE"]);

const tooLarge = (statusMessage = "The request is too large.") => createError({ statusCode: 413, statusMessage });

export default defineEventHandler(async (event) => {
  if (!WITH_BODY.has(event.method)) return;
  const max = OPEN.find(([path]) => event.path.startsWith(path))?.[1] ?? REQUEST_MAX;
  const declared = getHeader(event, "content-length");
  if (declared !== undefined) {
    if (!(Number(declared) <= max)) throw tooLarge(max >= MB ? `The request is too large (max ${max / MB} MB).` : undefined);
    return;
  }
  if (!getHeader(event, "transfer-encoding")) return;
  // One that doesn't say how long it is could go on for ever. Browsers always
  // say it; some programs that call a plugin or the API don't.
  const request = event.node.req as IncomingMessage & { rawBody?: Buffer };
  request.rawBody = await readUpTo(request, Math.min(max, MB), max > MB ? "Say how long the request is, in a Content-Length header. Without it, it can be 1 MB at most." : undefined).catch((e) => {
    setResponseHeader(event, "connection", "close");
    throw e;
  });
});

function readUpTo(request: IncomingMessage, max: number, otherwise?: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const parts: Buffer[] = [];
    let size = 0;
    request.on("data", (part: Buffer) => {
      size += part.length;
      if (size <= max) return void parts.push(part);
      request.pause();
      reject(tooLarge(otherwise));
    });
    request.on("end", () => resolve(Buffer.concat(parts)));
    request.on("error", reject);
    request.on("close", () => reject(createError({ statusCode: 400, statusMessage: "The request was incomplete." })));
  });
}
