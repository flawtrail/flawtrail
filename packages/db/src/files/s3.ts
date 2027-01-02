import { createHash } from "node:crypto";
import { outgoing } from "@flawtrail/telemetry";
import { AwsV4Signer } from "aws4fetch";
import { AssetError } from "./error";
import type { FilePlace } from "./places";

// Files in an S3-compatible bucket. Only the server talks to it: there are no
// public or signed links, so every download goes through the app's own checks.

export interface S3Settings {
  /** What the names of its settings start with, for messages. */
  names: string;
  /** What the key has to be allowed to do, for messages. */
  rights: string;
  endpoint: URL;
  region: string;
  bucket: string;
  prefix: string;
  accessKeyId: string;
  secretAccessKey: string;
  /** https://bucket.host/file instead of https://host/bucket/file */
  virtualHosted: boolean;
}

const NEEDED = ["ENDPOINT", "REGION", "BUCKET", "ACCESS_KEY_ID", "SECRET_ACCESS_KEY"] as const;
type Env = Record<string, string | undefined>;

/** The bucket for uploads from the environment, or null for a folder. Throws when it is set up halfway; never names a value. */
export const s3Settings = (env: Env): S3Settings | null => bucketSettings(env, { names: "S3_", rights: "read, write, delete and list", what: "Files are to be kept", otherwise: "to use the folder in UPLOADS_DIR" });

export function bucketSettings(env: Env, { names, rights, what, otherwise }: { names: string; rights: string; what: string; otherwise: string }): S3Settings | null {
  const get = (name: string) => env[names + name]?.trim() ?? "";
  if (![...NEEDED, "PREFIX", "VIRTUAL_HOSTED"].some(get)) return null;
  const wrong = (why: string) => new AssetError(503, `${what} in an S3 bucket, but ${why}`);
  const named = (list: readonly string[]) => list.map((n) => names + n).join(", ");
  const missing = NEEDED.filter((n) => !get(n));
  if (missing.length) throw wrong(`${named(missing)} ${missing.length > 1 ? "aren't" : "isn't"} set. Set all of ${named(NEEDED)}, or no ${names} setting at all ${otherwise}.`);
  const endpoint = URL.parse(get("ENDPOINT"));
  if (!endpoint || !/^https?:$/.test(endpoint.protocol) || endpoint.pathname !== "/" || endpoint.search || endpoint.hash || endpoint.username || endpoint.password) {
    throw wrong(`${names}ENDPOINT isn't an address like https://s3.eu-north-1.amazonaws.com, without the bucket or a path.`);
  }
  const bucket = get("BUCKET");
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{1,61}[A-Za-z0-9]$/.test(bucket)) throw wrong(`${names}BUCKET isn't the name of a bucket.`);
  const prefix = get("PREFIX").replace(/^\/+|\/+$/g, "");
  if (prefix && !prefix.split("/").every((part) => /^[A-Za-z0-9._-]+$/.test(part) && !/^\.+$/.test(part))) throw wrong(`${names}PREFIX may have only letters, digits, dots, dashes, underscores and slashes.`);
  const hosted = get("VIRTUAL_HOSTED").toLowerCase();
  if (!["", "true", "false"].includes(hosted)) throw wrong(`${names}VIRTUAL_HOSTED isn't true or false.`);
  return { names, rights, endpoint, region: get("REGION"), bucket, prefix, accessKeyId: get("ACCESS_KEY_ID"), secretAccessKey: get("SECRET_ACCESS_KEY"), virtualHosted: hosted === "true" };
}

export function s3Url(s: S3Settings, path: string): URL {
  const url = new URL(s.endpoint);
  if (s.virtualHosted) url.host = `${s.bucket}.${url.host}`;
  url.pathname = [...(s.virtualHosted ? [] : [s.bucket]), ...(s.prefix ? [s.prefix] : []), path].join("/");
  return url;
}

const TRIES = 3;
/** Without a sign of life for this long, a request is given up; after it, nothing is tried again. */
const PATIENCE = 10_000;
/** An upload shows no progress, so it gets longer for its size: at least 0.5 MB/s. */
const uploadTime = (bytes: number) => PATIENCE + bytes / 500;

interface Answer {
  status: number;
  data: Buffer;
}
interface Extra {
  body?: Buffer;
  range?: string;
  /** Asks the bucket itself, not for one file. */
  query?: Record<string, string>;
}

async function once(s: S3Settings, method: string, path: string, { body, range, query }: Extra): Promise<Answer> {
  const at = query ? s3Url({ ...s, prefix: "" }, "") : s3Url(s, path);
  if (query) at.search = new URLSearchParams(query).toString();
  const signer = new AwsV4Signer({
    method,
    url: at.href,
    // The hash is signed, so the storage refuses anything but these bytes.
    headers: { "x-amz-content-sha256": createHash("sha256").update(body ?? "").digest("hex"), ...(range && { range }), ...(body && { "content-type": "application/octet-stream" }) },
    accessKeyId: s.accessKeyId,
    secretAccessKey: s.secretAccessKey,
    service: "s3",
    region: s.region,
  });
  const { url, headers } = await signer.sign();
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(new Error("no answer in time")), body ? uploadTime(body.length) : PATIENCE);
  try {
    // A redirect means a wrong region or address. Following it would send the request elsewhere.
    const r = await fetch(url, { method, headers, body: body as BodyInit | undefined, signal: stop.signal, redirect: "manual" });
    const parts: Uint8Array[] = [];
    const reader = r.body?.getReader();
    for (let part = await reader?.read(); part && !part.done; part = await reader!.read()) {
      timer.refresh();
      parts.push(part.value);
    }
    return { status: r.status, data: Buffer.concat(parts) };
  } finally {
    clearTimeout(timer);
  }
}

/** Everything asked of the storage can be asked twice with the same result, so what fails for a moment is tried again. */
async function send(s: S3Settings, method: string, path: string, extra: Extra = {}): Promise<Answer> {
  const started = Date.now();
  for (let tries = 1; ; tries++) {
    const last = () => tries === TRIES || Date.now() - started >= PATIENCE;
    try {
      const r = await outgoing(method, s3Url(s, ""), () => once(s, method, path, extra));
      if ((r.status < 500 && r.status !== 429) || last()) return r;
    } catch (e) {
      if (last()) throw new AssetError(503, "The S3 storage can't be reached or doesn't answer.", { cause: e });
    }
    await new Promise((r) => setTimeout(r, (0.5 + Math.random()) * 100 * 4 ** (tries - 1)));
  }
}

const codeOf = (r: Answer) => /<Code>([A-Za-z0-9]{1,60})<\/Code>/.exec(r.data.subarray(0, 4096).toString("latin1"))?.[1] ?? "";

const MEANS: Record<string, string> = {
  AccessDenied: "The access key has to be allowed to RIGHTS in the bucket.",
  AuthorizationHeaderMalformed: "Check S3_REGION.",
  InvalidAccessKeyId: "Check S3_ACCESS_KEY_ID.",
  NoSuchBucket: "Check S3_BUCKET.",
  PermanentRedirect: "Check S3_ENDPOINT and S3_REGION.",
  RequestTimeTooSkewed: "Check the clock of this server.",
  SignatureDoesNotMatch: "Check S3_SECRET_ACCESS_KEY.",
};

function refusal(s: S3Settings, what: string, r: Answer): AssetError {
  const code = codeOf(r);
  return new AssetError(503, `The S3 storage didn't ${what} (${code || `status ${r.status}`}). ${(MEANS[code] ?? "").replace("RIGHTS", s.rights).replace(/S3_/g, s.names)}`.trim());
}

/** Only this says that a file isn't there: a wrong bucket or address is a 404 too. */
const isMissing = (r: Answer) => r.status === 404 && codeOf(r) === "NoSuchKey";

export interface Bucket extends FilePlace {
  /** The paths of the files in this folder of it, however deep. */
  list(under: string): Promise<string[]>;
  /** The same files, and how many bytes they are together. */
  size(under: string): Promise<number>;
}

export function bucket(s: S3Settings): Bucket {
  const refused = (what: string, r: Answer) => refusal(s, what, r);
  const get = async (path: string, range?: string) => {
    const r = await send(s, "GET", path, { range });
    if (isMissing(r)) return null;
    // An empty object has no first bytes.
    if (range && r.status === 416) return Buffer.alloc(0);
    if (r.status !== 200 && r.status !== 206) throw refused("give a file back", r);
    return r.data;
  };
  /** What is in this folder of it, a thousand at a time. */
  async function* listed(under: string): AsyncGenerator<{ path: string; size: number }> {
    const start = s.prefix ? `${s.prefix}/` : "";
    for (let next = ""; ; ) {
      const r = await send(s, "GET", "", { query: { "list-type": "2", prefix: `${start}${under}/`, ...(next && { "continuation-token": next }) } });
      if (r.status !== 200) throw refused("list its files", r);
      const xml = r.data.toString("utf8");
      for (const [, one] of xml.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)) {
        const key = /<Key>([^<]*)<\/Key>/.exec(one!)?.[1];
        if (key) yield { path: key.slice(start.length), size: Number(/<Size>(\d+)<\/Size>/.exec(one!)?.[1] ?? 0) };
      }
      if (!/<IsTruncated>true<\/IsTruncated>/.test(xml)) return;
      next = (/<NextContinuationToken>([^<]+)<\/NextContinuationToken>/.exec(xml)?.[1] ?? "").replace(/&(amp|lt|gt|quot|apos|#\d+);/g, (_, e) => ({ amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" })[e as string] ?? String.fromCharCode(Number(e.slice(1))));
      if (!next) throw new AssetError(503, "The S3 storage didn't list all of its files.");
    }
  }
  return {
    read: (path) => get(path),
    head: async (path, bytes) => (await get(path, `bytes=0-${bytes - 1}`))?.subarray(0, bytes) ?? null,
    async write(path, data, check) {
      // Takes effect as a whole, and only when the bytes arrived as they were signed.
      const r = await send(s, "PUT", path, { body: data });
      if (r.status !== 200) throw refused("take a file", r);
      check?.(await get(path));
    },
    async remove(path) {
      const r = await send(s, "DELETE", path);
      if (r.status !== 204 && r.status !== 200 && !isMissing(r)) throw refused("delete a file", r);
    },
    async list(under) {
      const paths: string[] = [];
      for await (const f of listed(under)) paths.push(f.path);
      return paths;
    },
    async size(under) {
      let all = 0;
      for await (const f of listed(under)) all += f.size;
      return all;
    },
  };
}
