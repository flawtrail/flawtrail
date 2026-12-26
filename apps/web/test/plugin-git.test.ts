import { createHash, randomBytes } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { deflateSync } from "node:zlib";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { listFiles, readRepository, readRepositoryFile, repositoryAddress, unpack } from "../server/utils/plugins/git";
import { gitServer, type GitServer } from "./git-server";

// Reading plugins out of a repository, against git's own server and against
// answers made to do harm.

// Every commit starts git, which takes its time on a busy computer.
vi.setConfig({ testTimeout: 30_000 });

const plugins = (path: string) => path.endsWith(".plugin.json");
let server: GitServer;
beforeAll(async () => {
  server = await gitServer();
  process.env.PLUGIN_ALLOWED_HOSTS = new URL(server.url).host;
});
afterAll(() => server.close());

describe("a repository", () => {
  it("gives the newest version of the files asked for, and nothing else", async () => {
    server.commit("one", { "a.plugin.json": "old", "gone.plugin.json": "x" });
    const commit = server.commit("one", { "a.plugin.json": "new", "deep/er/b.plugin.json": "b é", "README.md": "no", "node_modules/c.plugin.json": "no", ".github/d.plugin.json": "no", "e.plugin.json/f.txt": "no" });
    const r = await readRepository(`${server.url}/one`, plugins, 10);
    expect(r.commit).toBe(commit);
    expect(r.files.map((f) => [f.path, f.data.toString()])).toEqual([["a.plugin.json", "new"], ["deep/er/b.plugin.json", "b é"]]);
    expect((await readRepositoryFile(`${server.url}/one`, r.files[0]!.id)).toString()).toBe("new");
  });

  it("is read when the server leaves files out, and when it sends changes instead of files", async () => {
    const noise = randomBytes(30_000).toString("hex");
    const files = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`v${i}.plugin.json`, `${noise}${i}${noise.slice(i * 100)}`]));
    server.commit("big", { ...files, "photo.bin": randomBytes(200_000) });
    server.git("big", "repack", "-adfq", "--depth=50", "--window=50");
    // Some are stored as a change to another, or this would test less than it says.
    expect(server.git("big", "cat-file", "--batch-all-objects", "--batch-check=%(deltabase)")).toMatch(/^(?!0+$)[0-9a-f]{40}$/m);
    for (const filter of ["false", "true"]) {
      server.git("big", "config", "uploadpack.allowFilter", filter);
      const r = await readRepository(`${server.url}/big`, plugins, 20);
      expect(Object.fromEntries(r.files.map((f) => [f.path, f.data.toString()]))).toEqual(files);
    }
    await expect(readRepository(`${server.url}/big`, plugins, 5)).rejects.toThrow(/at most 5/);
  });

  it("says what is wrong when there is none, or it is empty", async () => {
    await expect(readRepository(`${server.url}/nothing`, plugins, 5)).rejects.toThrow(/no public git repository/);
    server.commit("void", {});
    expect((await readRepository(`${server.url}/void`, plugins, 5)).files).toEqual([]);
  });

  it("is known by one address, and only reached where Flawtrail may go", () => {
    expect(repositoryAddress("https://Code.Example/team/plugin.git/")).toBe("https://code.example/team/plugin");
    expect(repositoryAddress("https://code.example/team/plugin?tab=readme#top")).toBe("https://code.example/team/plugin");
    for (const bad of ["git@code.example:team/plugin.git", "ssh://code.example/x", "file:///etc", "http://code.example/x", "https://me:secret@code.example/x", "https://10.0.0.1/x", "https://169.254.169.254/x"]) expect(() => repositoryAddress(bad), bad).toThrow();
  });
});

// ── Packs made by hand ──

const sha = (b: Buffer | string) => createHash("sha1").update(b).digest();
const nameOf = (type: string, data: Buffer) => sha(Buffer.concat([Buffer.from(`${type} ${data.length}\0`), data])).toString("hex");
function entry(type: number, data: Buffer, base = Buffer.alloc(0), size = data.length): Buffer {
  const head = [(type << 4) | (size & 15)];
  for (let rest = Math.floor(size / 16); rest; rest = Math.floor(rest / 128)) {
    head[head.length - 1]! |= 128;
    head.push(rest & 127);
  }
  return Buffer.concat([Buffer.from(head), base, deflateSync(data)]);
}
function pack(...entries: Buffer[]): Buffer {
  const head = Buffer.from("PACK\0\0\0\x02\0\0\0\0", "latin1");
  head.writeUInt32BE(entries.length, 8);
  const body = Buffer.concat([head, ...entries]);
  return Buffer.concat([body, sha(body)]);
}

describe("an answer made to do harm", () => {
  it("can't fill the memory with pieces that are empty", async () => {
    const empty = Buffer.from("0000".repeat(500_000));
    const bad = createServer((_, res) => res.writeHead(200, { "content-type": "application/x-git-upload-pack-advertisement" }).end(empty));
    await new Promise<void>((done) => bad.listen(0, "127.0.0.1", done));
    const { port } = bad.address() as AddressInfo;
    vi.stubEnv("PLUGIN_ALLOWED_HOSTS", `127.0.0.1:${port}`);
    await expect(readRepository(`http://127.0.0.1:${port}/x`, plugins, 5)).rejects.toThrow("can't be read");
    vi.unstubAllEnvs();
    bad.close();
  });

  const hello = Buffer.from("hello");
  const named = Buffer.from(nameOf("blob", hello), "hex");

  it("is only believed when it adds up", async () => {
    const good = pack(entry(3, hello));
    expect((await unpack(good)).get(nameOf("blob", hello))?.data.toString()).toBe("hello");
    const changed = Buffer.from(good);
    changed[14]! ^= 1;
    for (const bad of [changed, good.subarray(0, 20), Buffer.alloc(0), pack(entry(0, hello)), pack(entry(3, hello, undefined, 4)), pack(entry(3, hello, undefined, 6)), pack(entry(7, Buffer.from([5, 5, 0]), named))]) await expect(unpack(bad)).rejects.toThrow();
  });

  it("can't copy from outside a file, or grow without end", async () => {
    // "Take 65536 bytes from the start", out of a file of five.
    await expect(unpack(pack(entry(3, hello), entry(7, Buffer.from([5, 5, 128]), named)))).rejects.toThrow();
    // Says it makes 5 bytes, but adds 2.
    await expect(unpack(pack(entry(3, hello), entry(7, Buffer.from([5, 5, 2, 65, 66]), named)))).rejects.toThrow();
    // Says it makes a gigabyte.
    await expect(unpack(pack(entry(3, hello), entry(7, Buffer.from([5, 128, 128, 128, 128, 4, 1, 65]), named)))).rejects.toThrow(/too large/);
    await expect(unpack(pack(...Array.from({ length: 9 }, () => entry(3, Buffer.alloc(10 * 1024 * 1024)))))).rejects.toThrow(/too large/);
  });

  it("can't hide billions of folders in a few bytes", () => {
    const objects = new Map<string, { type: string; data: Buffer }>();
    const add = (type: string, data: Buffer) => {
      const name = nameOf(type, data);
      objects.set(name, { type, data });
      return name;
    };
    let tree = add("tree", Buffer.concat([Buffer.from("100644 x.plugin.json\0"), named]));
    for (let level = 0; level < 10; level++) tree = add("tree", Buffer.concat(Array.from({ length: 10 }, (_, i) => Buffer.concat([Buffer.from(`40000 ${i}\0`), Buffer.from(tree, "hex")]))));
    const commit = add("commit", Buffer.from(`tree ${tree}\n`));
    expect(() => listFiles(objects, commit, () => false)).toThrow(/too large/);
  });
});
