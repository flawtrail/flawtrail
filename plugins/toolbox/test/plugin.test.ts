import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { buildPlugin } from "@flawtrail/plugin-kit/build";

it("asks for nothing, contacts nothing and has no code on the server", async () => {
  const { manifest, server, views } = JSON.parse((await buildPlugin(fileURLToPath(new URL("..", import.meta.url)))).text);
  expect({ permissions: manifest.permissions ?? [], hosts: manifest.hosts ?? [], calls: manifest.calls ?? [], settings: manifest.settings ?? [], server }).toEqual({ permissions: [], hosts: [], calls: [], settings: [], server: "" });
  expect(views.toolbox.script).not.toMatch(/innerHTML|insertAdjacentHTML|fetch\(|localStorage/);
});
