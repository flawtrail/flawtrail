import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

// A real git server for tests: git's own http-backend, with repositories in a
// folder of their own.

export interface GitServer {
  url: string;
  /** Makes the repository, or a new commit in it, with exactly these files. Returns the commit. */
  commit(name: string, files: Record<string, string | Buffer>): string;
  git(name: string, ...args: string[]): string;
  close(): Promise<void>;
}

export async function gitServer(port = 0): Promise<GitServer> {
  const root = mkdtempSync(join(tmpdir(), "flawtrail-git-"));
  const git = (name: string, ...args: string[]) =>
    execFileSync("git", ["-C", join(root, name), "-c", "user.name=Test", "-c", "user.email=test@example.com", "-c", "core.autocrlf=false", "-c", "commit.gpgsign=false", ...args], { stdio: ["ignore", "pipe", "pipe"] }).toString().trim();
  const server = createServer((req, res) => {
    const url = new URL(req.url!, "http://x");
    const run = spawn("git", ["http-backend"], {
      env: {
        ...process.env,
        GIT_PROJECT_ROOT: root,
        GIT_HTTP_EXPORT_ALL: "1",
        PATH_INFO: url.pathname,
        QUERY_STRING: url.search.slice(1),
        REQUEST_METHOD: req.method,
        CONTENT_TYPE: req.headers["content-type"] ?? "",
        CONTENT_LENGTH: req.headers["content-length"] ?? "",
        GIT_PROTOCOL: String(req.headers["git-protocol"] ?? ""),
        REMOTE_ADDR: "127.0.0.1",
      },
    });
    req.pipe(run.stdin);
    const out: Buffer[] = [];
    run.stdout.on("data", (c) => out.push(c));
    run.on("close", () => {
      const all = Buffer.concat(out);
      const end = all.indexOf("\r\n\r\n");
      const headers = all.toString("latin1", 0, end).split("\r\n").map((h) => h.split(/:\s*/, 2) as [string, string]);
      const status = headers.find(([k]) => k === "Status")?.[1];
      res.writeHead(status ? parseInt(status, 10) : 200, Object.fromEntries(headers.filter(([k]) => k !== "Status")));
      res.end(all.subarray(end + 4));
    });
  });
  await new Promise<void>((done) => server.listen(port, "127.0.0.1", done));
  return {
    url: `http://127.0.0.1:${(server.address() as { port: number }).port}`,
    git,
    commit(name, files) {
      const dir = join(root, name);
      mkdirSync(dir, { recursive: true });
      git(name, "init", "-q", "-b", "main");
      git(name, "rm", "-rqf", "--ignore-unmatch", ".");
      for (const [path, data] of Object.entries(files)) {
        mkdirSync(dirname(join(dir, path)), { recursive: true });
        writeFileSync(join(dir, path), data);
      }
      git(name, "add", "-A");
      git(name, "commit", "-q", "--allow-empty", "-m", "Change");
      return git(name, "rev-parse", "HEAD");
    },
    async close() {
      await new Promise((done) => server.close(done));
      rmSync(root, { recursive: true, force: true, maxRetries: 5 });
    },
  };
}
