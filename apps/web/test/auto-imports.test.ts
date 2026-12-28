import { readFileSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import ts from "typescript";
import { expect, it } from "vitest";

// Nuxt imports what is in server/utils by itself, and it finds the names by skimming the text of a file. A name it
// misses is no error in the type check or the build: the server throws when somebody gets there. So this asks Nuxt's
// own reader which names it finds, and compares them with the names that the file really uses.
const web = new URL("..", import.meta.url);
type Reader = { injectImports: (code: string) => Promise<{ imports: { name: string }[] }> };
const fromNuxt = createRequire(createRequire(import.meta.url).resolve("nuxt/package.json"));

/** The names a file uses without declaring or importing them. */
function used(code: string, file: string): Set<string> {
  const own = new Set<string>(), names = new Set<string>();
  const source = ts.createSourceFile(file, code, ts.ScriptTarget.ESNext, true);
  const look = (node: ts.Node): void => {
    if (ts.isTypeNode(node) || ts.isTypeAliasDeclaration(node) || ts.isInterfaceDeclaration(node)) return;
    if (ts.isExportDeclaration(node) && node.moduleSpecifier) return; // passes on what another file has
    if (ts.isIdentifier(node)) {
      const at = node.parent;
      const declares = (ts.isVariableDeclaration(at) || ts.isFunctionDeclaration(at) || ts.isClassDeclaration(at) || ts.isParameter(at) || ts.isBindingElement(at)) && at.name === node;
      const label = (ts.isPropertyAccessExpression(at) || ts.isPropertyAssignment(at) || ts.isMethodDeclaration(at)) && at.name === node;
      if (declares || ts.isImportSpecifier(at) || ts.isImportClause(at) || ts.isNamespaceImport(at)) own.add(node.text);
      else if (!label && !(ts.isBindingElement(at) && at.propertyName === node)) names.add(node.text);
    }
    ts.forEachChild(node, look);
  };
  look(source);
  return names.difference(own);
}

it("Nuxt finds every name that a file of the server uses without importing it", async () => {
  const known = [...readFileSync(new URL(".nuxt/types/nitro-imports.d.ts", web), "utf8").matchAll(/^\s*const (\w+): typeof import/gm)].map((m) => m[1]!);
  expect(known).toContain("requirePermission");
  const { createUnimport } = (await import(pathToFileURL(fromNuxt.resolve("unimport")).href)) as { createUnimport: (o: { imports: { name: string; from: string }[] }) => Reader };
  const reader = createUnimport({ imports: known.map((name) => ({ name, from: "server/utils" })) });
  const missed: string[] = [];
  for (const file of readdirSync(new URL("server", web), { recursive: true, encoding: "utf8" })) {
    if (!file.endsWith(".ts")) continue;
    const code = readFileSync(new URL(`server/${file.replaceAll("\\", "/")}`, web), "utf8");
    const names = used(code, file);
    const found = new Set((await reader.injectImports(code)).imports.map((i) => i.name));
    for (const name of known) if (names.has(name) && !found.has(name)) missed.push(`${file}: ${name}`);
  }
  expect(missed, "import these by hand").toEqual([]);
});
