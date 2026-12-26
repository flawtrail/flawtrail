import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Prisma } from "@flawtrail/db";
import { loadAuthProviders, scopesOf } from "../server/utils/auth-providers";

const empty = { clientId: "", clientSecret: "" };
const stored = { clientId: "ours", clientSecret: "sealed", tenant: "a-tenant", issuer: "https://typed.example", enabled: true };
const load = async (env: { microsoft?: object; oidc?: object }, row: object = stored) => {
  vi.stubGlobal("useRuntimeConfig", () => ({ oauth: { microsoft: { ...empty, tenant: "", ...env.microsoft }, oidc: { ...empty, issuer: "", label: "", ...env.oidc } } }));
  const db = { authProvider: { findMany: async () => ["microsoft", "oidc"].map((id) => ({ id, ...row })) } } as unknown as Prisma.TransactionClient;
  const [microsoft, oidc] = await loadAuthProviders(db);
  return { microsoft: microsoft!, oidc: oidc! };
};

beforeEach(() => void vi.stubGlobal("decryptSecret", (v?: string | null) => (v === "sealed" ? "from-settings" : "")));
afterEach(() => vi.unstubAllGlobals());

describe("the secret of a sign-in service", () => {
  it("goes from the environment to the issuer named there", async () => {
    const { oidc } = await load({ oidc: { clientId: "pinned", clientSecret: "from-env", issuer: "https://pinned.example" } });
    expect(oidc).toMatchObject({ issuer: "https://pinned.example", clientId: "pinned", clientSecret: "from-env", ready: true });
  });

  it("never goes from the environment to an issuer that somebody typed in Settings", async () => {
    const { oidc } = await load({ oidc: { clientSecret: "from-env" } });
    expect(oidc).toMatchObject({ issuer: "https://typed.example", clientSecret: "from-settings" });
    expect((await load({ oidc: { clientId: "pinned", clientSecret: "from-env" } }, { ...stored, clientSecret: "" })).oidc).toMatchObject({ clientSecret: "", ready: false });
  });

  it("goes to Microsoft wherever the rest of it is", async () => {
    expect((await load({ microsoft: { clientSecret: "from-env" } })).microsoft).toMatchObject({ clientSecret: "from-env", tenant: "a-tenant", ready: true });
  });
});

describe("which groups people are in", () => {
  const sync = { ...stored, groupSync: true };

  it("is read only when that is turned on, from the claim that was named", async () => {
    expect((await load({})).oidc).toMatchObject({ groupSync: false, groupsClaim: "groups" });
    expect((await load({}, { ...sync, groupsClaim: "realm.groups" })).oidc).toMatchObject({ groupSync: true, groupsClaim: "realm.groups" });
  });

  it("is never read from Microsoft when every tenant may sign in", async () => {
    expect((await load({}, sync)).microsoft.groupSync).toBe(true);
    for (const tenant of ["common", "organizations", "consumers", "Common"]) expect((await load({}, { ...sync, tenant })).microsoft.groupSync, tenant).toBe(false);
  });
});

describe("what a sign-in asks for", () => {
  it("is always enough to know who it is, and what was added", () => {
    expect(scopesOf({ id: "oidc", scopes: [] })).toEqual(["openid", "email", "profile"]);
    expect(scopesOf({ id: "oidc", scopes: ["groups", "openid"] })).toEqual(["openid", "email", "profile", "groups"]);
    expect(scopesOf({ id: "microsoft", scopes: [] })).toContain("User.Read");
  });
});
