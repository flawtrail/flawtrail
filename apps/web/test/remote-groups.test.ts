import { afterEach, describe, expect, it, vi } from "vitest";
import { claimedGroups, microsoftGroups } from "../server/utils/remote-groups";

const token = (claims: object) => `x.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.x`;
const ids = (groups: { id: string }[] | null) => groups && groups.map((g) => g.id);

describe("the groups in what a sign-in service says", () => {
  it("come from the claim, by its name or by a path to it", () => {
    expect(claimedGroups("groups", { sub: "1", groups: ["web", " payments ", "web", "", 7] })).toEqual([{ id: "web", name: "" }, { id: "payments", name: "" }]);
    expect(ids(claimedGroups("realm_access.roles", { realm_access: { roles: ["web"] } }))).toEqual(["web"]);
    expect(ids(claimedGroups("https://example.com/groups", { "https://example.com/groups": ["web"] }))).toEqual(["web"]);
    expect(ids(claimedGroups("group", { group: "only-one" }))).toEqual(["only-one"]);
  });

  it("come from the ID token when the rest doesn't have them, and only when it is about the same person", () => {
    expect(ids(claimedGroups("groups", { sub: "1" }, token({ sub: "1", groups: ["web"] })))).toEqual(["web"]);
    expect(ids(claimedGroups("groups", { sub: "1" }, token({ sub: "2", groups: ["web"] })))).toEqual([]);
    expect(ids(claimedGroups("groups", { sub: "1", groups: [] }, token({ sub: "1", groups: ["web"] })))).toEqual([]);
    for (const broken of ["", "a.b.c", `x.${Buffer.from("[]").toString("base64url")}.x`]) expect(claimedGroups("groups", { sub: "1" }, broken)).toEqual([]);
  });

  it("are unknown, not none, when there were too many to say", () => {
    expect(claimedGroups("groups", { sub: "1" })).toEqual([]);
    expect(claimedGroups("groups", { sub: "1", _claim_names: { groups: "src1" } })).toBeNull();
    expect(claimedGroups("groups", { sub: "1" }, token({ sub: "1", hasgroups: true }))).toBeNull();
    expect(claimedGroups("groups", { groups: Array.from({ length: 5001 }, (_, i) => `g${i}`) })).toBeNull();
  });

  it("never come from what every object has", () => {
    expect(claimedGroups("constructor.name", { sub: "1" })).toEqual([]);
    expect(claimedGroups("__proto__", { sub: "1" })).toEqual([]);
  });
});

describe("the groups Microsoft gives", () => {
  afterEach(() => vi.restoreAllMocks());
  const group = (id: string, displayName: string | null = null) => ({ "@odata.type": "#microsoft.graph.group", id, displayName });
  const next = "https://graph.microsoft.com/v1.0/me/transitiveMemberOf?$skiptoken=x";

  it("come from every page, without roles and other things somebody can be in", async () => {
    const get = vi.fn(async (url: string) => (url === next ? { value: [group("C", "Payments")] } : { value: [group("AB"), { "@odata.type": "#microsoft.graph.directoryRole", id: "role" }], "@odata.nextLink": next }));
    expect(await microsoftGroups("t", get)).toEqual([{ id: "ab", name: "" }, { id: "c", name: "Payments" }]);
    expect(get).toHaveBeenCalledTimes(2);
  });

  it("are unknown when a page fails, or when there is no end to them", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await microsoftGroups("t", async (url) => (url === next ? Promise.reject(new Error("503")) : { value: [group("a")], "@odata.nextLink": next }))).toBeNull();
    expect(await microsoftGroups("t", async () => ({ value: [group("a")], "@odata.nextLink": next }))).toBeNull();
  });

  it("are asked for at Microsoft and nowhere else", async () => {
    const get = vi.fn(async () => ({ value: [group("a")], "@odata.nextLink": "https://graph.microsoft.com.evil.example/" }));
    expect(await microsoftGroups("t", get)).toBeNull();
    expect(get).toHaveBeenCalledTimes(1);
  });
});
