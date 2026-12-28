import { dirname, relative } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { expect, it } from "vitest";

// A rule about rows, such as findingScope(user), is a function. Spread into an object it leaves nothing behind:
// where({ ...findingScope(user), state: "ready" }) finds the ready findings of everybody, and TypeScript has no
// objection. The same goes for a promise that nobody waits for. Rules go together with and() and allOf(), or as one
// where() after the other.
const root = fileURLToPath(new URL("../../..", import.meta.url));

/** Where a function or a promise is spread into an object, in a project and everything of ours that it imports. */
function spreadAway(tsconfig: string, added: Record<string, string> = {}): string[] {
  const { options, fileNames } = ts.parseJsonConfigFileContent(ts.readConfigFile(tsconfig, ts.sys.readFile).config, ts.sys, dirname(tsconfig));
  const host = ts.createCompilerHost(options);
  const read = host.getSourceFile;
  host.getSourceFile = (name, version, ...rest) => (added[name] ? ts.createSourceFile(name, added[name], version) : read(name, version, ...rest));
  const program = ts.createProgram([...fileNames, ...Object.keys(added)], { ...options, noEmit: true }, host);
  const types = program.getTypeChecker();
  const found: string[] = [];
  for (const file of program.getSourceFiles()) {
    if (file.isDeclarationFile || file.fileName.includes("/node_modules/")) continue;
    const look = (node: ts.Node): void => {
      if (ts.isSpreadAssignment(node)) {
        const type = types.getTypeAtLocation(node.expression);
        if ((type.isUnion() ? type.types : [type]).some((t) => t.getCallSignatures().length || t.getProperty("then")))
          found.push(`${relative(root, file.fileName).replaceAll("\\", "/")}:${file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1} ${node.getText(file)}`);
      }
      ts.forEachChild(node, look);
    };
    look(file);
  }
  return found;
}

// They read the whole program with its types, which takes a while on a small machine.
it("no rule about rows gets lost in the web server", { timeout: 180_000 }, () => {
  expect(spreadAway(`${root}apps/web/.nuxt/tsconfig.server.json`)).toEqual([]);
});

it("nor in the worker, and this test would see it", { timeout: 180_000 }, () => {
  const wrong = `${root}apps/worker/src/wrong.ts`.replaceAll("\\", "/");
  const code = `import { access, db } from "@flawtrail/db";
export const all = async (user: access.Viewer) => db.Finding.where({ ...(await access.findingScope(user)), state: "ready" }).all();
export const late = (user: access.Viewer) => ({ ...access.findingScope(user) });`;
  expect(spreadAway(`${root}apps/worker/tsconfig.json`, { [wrong]: code })).toEqual(["apps/worker/src/wrong.ts:2 ...(await access.findingScope(user))", "apps/worker/src/wrong.ts:3 ...access.findingScope(user)"]);
});
