import { createHash, createHmac } from "node:crypto";
import { createServer, type IncomingHttpHeaders, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";

// A small S3 for tests. It checks signatures the way Amazon describes it
// ("Authenticating Requests: Using the Authorization Header"), with no code
// shared with the client that made them.

const sha256 = (data: Buffer | string) => createHash("sha256").update(data).digest("hex");
const hmac = (key: Buffer | string, text: string) => createHmac("sha256", key).update(text).digest();
const encode = (s: string) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

export interface Signed {
  method: string;
  /** Path and query as they came in. */
  url: string;
  headers: IncomingHttpHeaders;
  body: Buffer;
}

/** null when the request is signed right, or the S3 error code. */
export function signatureProblem(r: Signed, keys: { id: string; secret: string; region: string }, now = Date.now()): string | null {
  const [, id, scope, signed = "", signature] = /^AWS4-HMAC-SHA256 Credential=([^/]+)\/(\S+?),\s*SignedHeaders=(\S+?),\s*Signature=([0-9a-f]{64})$/.exec(r.headers.authorization ?? "") ?? [];
  if (!signature) return "AccessDenied";
  if (id !== keys.id) return "InvalidAccessKeyId";
  const date = String(r.headers["x-amz-date"] ?? "");
  const at = Date.parse(date.replace(/^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z$/, "$1-$2-$3T$4:$5:$6Z"));
  if (!(Math.abs(now - at) < 15 * 60_000)) return "RequestTimeTooSkewed";
  if (scope !== `${date.slice(0, 8)}/${keys.region}/s3/aws4_request`) return "AuthorizationHeaderMalformed";
  const names = signed.split(";");
  if (!names.includes("host") || Object.keys(r.headers).some((h) => h.startsWith("x-amz-") && !names.includes(h))) return "AccessDenied";
  if (r.headers["x-amz-content-sha256"] !== sha256(r.body)) return "XAmzContentSHA256Mismatch";

  const [path = "", query = ""] = r.url.split("?");
  const canonical = [
    r.method,
    path.split("/").map((p) => encode(decodeURIComponent(p))).join("/"),
    [...new URLSearchParams(query)].map(([k, v]) => `${encode(k)}=${encode(v)}`).sort().join("&"),
    ...names.map((n) => `${n}:${String(r.headers[n] ?? "").trim().replace(/ +/g, " ")}`),
    "",
    signed,
    r.headers["x-amz-content-sha256"],
  ].join("\n");
  const key = [date.slice(0, 8), keys.region, "s3", "aws4_request"].reduce<Buffer | string>((k, part) => hmac(k, part), `AWS4${keys.secret}`);
  const right = hmac(key, ["AWS4-HMAC-SHA256", date, scope, sha256(canonical)].join("\n")).toString("hex");
  return right === signature ? null : "SignatureDoesNotMatch";
}

const STATUS: Record<string, number> = { NoSuchKey: 404, NoSuchBucket: 404, InvalidRange: 416, SlowDown: 503, InternalError: 500 };

export async function startS3() {
  const keys = { id: "TESTKEY", secret: "test/secret+key", region: "eu-test-1" };
  const files = new Map<string, Buffer>();
  const seen: string[] = [];
  const s3 = {
    keys,
    bucket: "test-files",
    /** Everything in the bucket. */
    files,
    /** "PUT image/…", in the order they came. */
    seen,
    /** An S3 error code to answer with, "cut" to drop the connection, "hang" to say nothing, or a finished answer of its own. */
    trouble: (() => undefined) as (method: string, key: string, n: number) => string | undefined | ((res: ServerResponse) => void),
    /** How many names one answer of a list has. */
    page: 1000,
    endpoint: "",
    close: () => new Promise((r) => (server.closeAllConnections(), server.close(r))),
  };
  const fail = (res: ServerResponse, code: string) => {
    res.writeHead(STATUS[code] ?? 403, { "content-type": "application/xml" }).end(`<?xml version="1.0" encoding="UTF-8"?>\n<Error><Code>${code}</Code><Message>test</Message></Error>`);
  };
  async function answer(req: IncomingMessage, res: ServerResponse) {
    const parts: Buffer[] = [];
    for await (const p of req) parts.push(p as Buffer);
    const body = Buffer.concat(parts);
    const [, bucket, key = ""] = /^\/([^/]+)\/(.*)$/.exec(decodeURIComponent(req.url!.split("?")[0]!)) ?? [];
    seen.push(`${req.method} ${key}`);
    const trouble = s3.trouble(req.method!, key, seen.length);
    if (typeof trouble === "function") return trouble(res);
    if (trouble === "cut") return void req.socket.destroy();
    if (trouble === "hang") return;
    const problem = trouble ?? signatureProblem({ method: req.method!, url: req.url!, headers: req.headers, body }, keys) ?? (bucket === s3.bucket ? null : "NoSuchBucket");
    if (problem) return fail(res, problem);
    const query = new URLSearchParams(req.url!.split("?")[1]);
    if (query.get("list-type") === "2") {
      const names = [...files.keys()].filter((k) => k.startsWith(query.get("prefix") ?? "")).sort();
      const from = Number(Buffer.from(query.get("continuation-token") ?? "", "base64").toString().slice(2) || 0);
      const more = from + s3.page < names.length;
      const contents = names.slice(from, from + s3.page).map((k) => `<Contents><Key>${k}</Key><Size>${files.get(k)!.length}</Size></Contents>`);
      return void res.writeHead(200, { "content-type": "application/xml" }).end(`<?xml version="1.0" encoding="UTF-8"?>\n<ListBucketResult><Name>${bucket}</Name>${contents.join("")}<IsTruncated>${more}</IsTruncated>${more ? `<NextContinuationToken>${Buffer.from(`&+${from + s3.page}`).toString("base64")}</NextContinuationToken>` : ""}</ListBucketResult>`);
    }
    if (req.method === "PUT") {
      files.set(key, body);
      return void res.writeHead(200).end();
    }
    if (req.method === "DELETE") {
      files.delete(key);
      return void res.writeHead(204).end();
    }
    const file = files.get(key);
    if (!file) return fail(res, "NoSuchKey");
    const range = /^bytes=(\d+)-(\d+)$/.exec(req.headers.range ?? "");
    if (!range) return void res.writeHead(200).end(file);
    if (Number(range[1]) >= file.length) return fail(res, "InvalidRange");
    res.writeHead(206).end(file.subarray(Number(range[1]), Number(range[2]) + 1));
  }
  const server = createServer((req, res) => void answer(req, res).catch(() => req.socket.destroy()));
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  s3.endpoint = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return s3;
}

export type S3 = Awaited<ReturnType<typeof startS3>>;
