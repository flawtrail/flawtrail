import { describe, expect, it } from "vitest";
import { addressParts } from "../src/index";

describe("where an address may be broken", () => {
  it("is after a sign, never in a word", () => {
    expect(addressParts("https://minside.nordlys.example/api/v3")).toEqual(["https://", "minside.", "nordlys.", "example/", "api/", "v3"]);
    expect(addressParts("GET /api/v3/invoices/{id}")).toEqual(["GET /", "api/", "v3/", "invoices/", "{id}"]);
    expect(addressParts("Controllers and RTUs")).toEqual(["Controllers and RTUs"]);
    expect(addressParts("")).toEqual([""]);
  });

  it("keeps every character", () => {
    for (const t of ["*.payments-provider.example", "a..b//c?d=e&&f", "10.80.12.0/24", "-x- "]) expect(addressParts(t).join("")).toBe(t);
  });
});
