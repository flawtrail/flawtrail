import { describe, expect, it } from "vitest";
import { daysOf, likeText, readPorts, readSearch, serviceName, servicesCalled, servicesLike, writeFilter } from "../src/inventory";

describe("what somebody writes in the search of the inventory", () => {
  it("tells filters from words", () => {
    expect(readSearch('web port:443,8000-8999 -tag:"PCI DSS",Office os:debian* oslo -test')).toEqual({
      words: ["web", "oslo"],
      not: ["test"],
      filters: { port: ["443", "8000-8999"], tag: ["!PCI DSS", "!Office"], os: ["debian*"] },
      fields: {},
    });
  });

  it("knows the other names of a filter, and the fields that somebody added", () => {
    expect(readSearch("PROVIDER:aws cloud:azure team:Data Rack:B12 -rack:B13", ["rack"])).toMatchObject({ words: [], filters: { hosting: ["aws", "azure"], owner: ["Data"] }, fields: { rack: ["B12", "!B13"] } });
  });

  it("leaves addresses, and what only looks like a filter, as words", () => {
    expect(readSearch("2001:db8::1 fe80:: 10.42.0.0/16 web-01:443 rack:B12 -").words).toEqual(["2001:db8::1", "fe80::", "10.42.0.0/16", "web-01:443", "rack:B12", "-"]);
  });

  it("waits for a value, and for the end of what is in quotation marks", () => {
    expect(readSearch("tag: port:")).toEqual({ words: [], not: [], filters: {}, fields: {} });
    expect(readSearch('tag:"PCI D').filters).toEqual({ tag: ["PCI D"] });
    expect(readSearch('"data centre" oslo').words).toEqual(["data centre", "oslo"]);
  });

  it("reads a time as days, and not seen as its opposite", () => {
    expect(["7", "7d", "2w", "3m", "1y", "0", "x", "99999"].map(daysOf)).toEqual([7, 7, 14, 90, 365, null, null, null]);
    expect(readSearch("seen:7d")).toMatchObject({ filters: { seen: ["7d"] } });
    expect(readSearch("-seen:30")).toMatchObject({ filters: {}, stale: "30" });
  });

  it("reads ports", () => {
    expect(readPorts("443")).toEqual({ from: 443, to: 443, transport: null });
    expect(readPorts("8000-8999/UDP")).toEqual({ from: 8000, to: 8999, transport: "udp" });
    expect(["90-80", "70000", "https", ""].map(readPorts)).toEqual([null, null, null, null]);
  });

  it("writes what it reads", () => {
    const said = writeFilter("tag", ["PCI DSS", "Office", "!Old, unused"]);
    expect(said).toBe('tag:"PCI DSS",Office -tag:"Old, unused"');
    expect(readSearch(said).filters.tag).toEqual(["PCI DSS", "Office", "!Old, unused"]);
  });
});

it("finds a part of a text, or the whole one with a star in it", () => {
  for (const [said, text] of [["bian", "Debian 13"], ["debian*", "Debian 13"], ["*13", "Debian 13"], ["d*n*3", "Debian 13"], ["*", ""]] as const) expect(likeText(said, text), said).toBe(true);
  for (const [said, text] of [["ubuntu", "Debian 13"], ["13*", "Debian 13"], ["ab*ba", "aba"]] as const) expect(likeText(said, text), said).toBe(false);
});

it("finds a service by what the page calls it, and by what a scanner does", () => {
  for (const said of ["postgresql", "PostgreSQL"]) expect(servicesCalled(said).map(serviceName)).toContain("PostgreSQL");
  expect(servicesCalled("rdp")).toEqual(expect.arrayContaining(["rdp", "ms-wbt-server"]));
  expect(servicesCalled("something-else")).toEqual(["something-else"]);
  expect(servicesLike("postg").map(serviceName)).toEqual(["PostgreSQL"]);
  expect(servicesLike("zzz")).toEqual([]);
});
