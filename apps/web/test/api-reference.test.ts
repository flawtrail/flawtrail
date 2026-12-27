import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { describe, expect, it } from "vitest";
import { API_ENDPOINTS, openApiDocument } from "../server/utils/api-reference";

const V1 = join(import.meta.dirname, "../server/api/v1");
const files = readdirSync(V1, { withFileTypes: true, recursive: true }).filter((e) => e.isFile()).map((e) => join(e.parentPath, e.name));

/** engagements/[id]/findings.post.ts → post /api/v1/engagements/{id}/findings */
function routeOf(file: string): string {
  const [, path, method] = /^(.*)\.(get|post|put|patch|delete)\.ts$/.exec(relative(V1, file).split(sep).join("/"))!;
  return `${method} /api/v1/${path!.replace(/\[(\w+)\]/g, "{$1}").replace(/(^|\/)index$/, "")}`.replace(/\/$/, "");
}

describe("the API reference", () => {
  it("describes every route of /api/v1 and nothing else", () => {
    expect(API_ENDPOINTS.map((e) => `${e.method} ${e.path}`).sort()).toEqual(files.map(routeOf).sort());
  });

  it("names what each route asks of a token", () => {
    for (const f of files) {
      const e = API_ENDPOINTS.find((x) => `${x.method} ${x.path}` === routeOf(f))!;
      expect(readFileSync(f, "utf8"), e.path).toContain(`requireApiToken(event, "${e.needs}")`);
    }
  });

  it("is a complete OpenAPI document", () => {
    const doc = openApiDocument("Flawtrail", "https://flawtrail.example");
    const submit = doc.paths["/api/v1/engagements/{id}/findings"]!.post as { requestBody: { content: Record<string, { schema: { required: string[]; properties: object } }> }; parameters: unknown[] };
    const schema = submit.requestBody.content["application/json"]!.schema;
    expect(schema.required).toEqual(["title"]);
    expect(schema.properties).toHaveProperty("cvssVector");
    expect(submit.parameters).toEqual([expect.objectContaining({ name: "id", in: "path", required: true })]);
    expect(JSON.stringify(doc)).not.toContain("$schema");
  });
});
