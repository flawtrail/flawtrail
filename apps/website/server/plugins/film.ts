import { getRequestHeader, getResponseHeader, getResponseStatus, setResponseHeader, setResponseStatus } from "h3";
import { askedPart } from "../utils/ranges";

/**
 * Nitro sends files whole. A browser has to be able to ask for a part of a film, or nobody
 * can jump to a chapter, and Safari doesn't play it.
 */
export default defineNitroPlugin((nitro) => {
  nitro.hooks.hook("beforeResponse", (event, response) => {
    const file = response.body;
    if (!Buffer.isBuffer(file) || getResponseStatus(event) !== 200 || !String(getResponseHeader(event, "content-type")).startsWith("video/")) return;
    setResponseHeader(event, "accept-ranges", "bytes");

    const range = getRequestHeader(event, "range");
    // The browser has the first part of a file that has changed since.
    const same = getRequestHeader(event, "if-range");
    if (!range || (same && same !== getResponseHeader(event, "etag") && same !== getResponseHeader(event, "last-modified"))) return;

    const part = askedPart(range, file.length);
    if (!part) return;
    if (part === "none") {
      setResponseStatus(event, 416);
      setResponseHeader(event, "content-range", `bytes */${file.length}`);
      setResponseHeader(event, "content-length", 0);
      response.body = "";
      return;
    }
    setResponseStatus(event, 206);
    setResponseHeader(event, "content-range", `bytes ${part.from}-${part.to}/${file.length}`);
    setResponseHeader(event, "content-length", part.to - part.from + 1);
    response.body = file.subarray(part.from, part.to + 1);
  });
});
