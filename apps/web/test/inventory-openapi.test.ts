import { describe, expect, it } from "vitest";
import { compareApis, inspectOpenApi } from "../server/utils/inventory/openapi";

const doc = { openapi: "3.1.0", info: { title: "Payments", version: "1" }, paths: {} };
const read = (value: unknown) => inspectOpenApi(JSON.stringify(value))!.manifest;

describe("full OpenAPI versions", () => {
  it("preserves byte identity but ignores formatting and key order when comparing routes", () => {
    const yaml = "\uFEFF# Published version\r\nopenapi: 3.1.0\r\ninfo: { title: Payments, version: '1' }\r\npaths:\r\n  /pay:\r\n    post: { responses: {}, deprecated: false }\r\n";
    const a = inspectOpenApi(yaml)!;
    expect(a).toMatchObject({ format: "yaml", bytes: Buffer.byteLength(yaml), routes: 1 });
    expect(inspectOpenApi(yaml.trim())!.digest).not.toBe(a.digest);
    const b = read({ ...doc, paths: { "/pay": { post: { deprecated: false, responses: {} } } } });
    expect(compareApis(a.manifest, b, { page: 1 }).changes).toEqual([]);
  });

  it("follows local model changes through cycles without flagging other routes", () => {
    const make = (type: string) => read({ ...doc, components: { schemas: {
      A: { $ref: "#/components/schemas/B" }, B: { type, properties: { parent: { $ref: "#/components/schemas/A" } } },
    } }, paths: { "/item": { get: { responses: { "200": { $ref: "#/components/schemas/A" } } }, post: {} }, "/other": { get: {} } } });
    const diff = compareApis(make("object"), make("string"), { page: 1 });
    expect(diff.sections).toEqual(["components"]);
    expect(diff.changes).toEqual([{ method: "GET", path: "/item", kind: "changed", indirect: true }]);
  });

  it("tracks inherited security, shared path parameters and locally referenced path items", () => {
    const make = (name: string) => read({ ...doc, security: [{ auth: [] }],
      components: { securitySchemes: { auth: { type: "apiKey", name } }, pathItems: { detail: { get: { security: [], summary: name } } } },
      paths: { "/a": { get: {}, post: { security: [] } }, "/b": { parameters: [{ name }], get: { security: [] } }, "/c": { $ref: "#/components/pathItems/detail" } },
    });
    const diff = compareApis(make("a"), make("b"), { page: 1 });
    expect(diff.changes.map(c => c.path)).toEqual(["/a", "/b", "/c"]);
    expect(diff.changes[0]?.indirect).toBe(true);
  });

  it("compares a large API in pages with exact path and method filtering", () => {
    const paths = Object.fromEntries(Array.from({ length: 2500 }, (_, i) => ["/v1/" + i, { get: {}, post: {} }]));
    const a = read({ ...doc, paths }), b = read(doc);
    expect(compareApis(a, b, { page: 199 })).toMatchObject({ total: 5000, nextPage: 200 });
    expect(compareApis(a, b, { page: 200 }).nextPage).toBeNull();
    expect(compareApis(b, a, { page: 1, method: "POST", path: "/v1/10" }).counts).toEqual({ added: 1, changed: 0, removed: 0 });
  });

  it("rejects partial operations, invalid documents, aliases, unsafe paths and unresolved path items", () => {
    for (const text of ["", "paths: [", "{\"responses\":{}}", "openapi: 3.1.0\ninfo: &a {}\npaths: *a",
      JSON.stringify({ ...doc, paths: { "/path?key=unsafe": {} } }),
      JSON.stringify({ ...doc, paths: { "/r": { $ref: "https://invalid.example/item" } } })]) expect(inspectOpenApi(text)).toBeUndefined();
  });
});
