import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Prisma } from "@flawtrail/db";
import { loadAuthProviders } from "../server/utils/auth-providers";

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
