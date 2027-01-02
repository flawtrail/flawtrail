import { beforeAll, describe, expect, it, vi } from "vitest";
import * as inventory from "../app/utils/inventory";
import * as filters from "../app/utils/inventory-filters";
import { viewNameFor } from "../app/utils/inventory-views";

// What a saved view is called by its filters, with the texts as people read them.

const all = (tab: inventory.ListTab = "hosts") => filters.listFilters(tab, { fields: [{ key: "rack", label: "Rack", type: "text", filterable: true }], owner: true, environment: true, inside: true });
const named = (q: inventory.ListQuery, o: { tab?: inventory.ListTab; place?: string; called?: Record<string, string> } = {}) => viewNameFor(q, { tab: o.tab ?? "hosts", place: o.place ?? "", filters: all(o.tab), called: o.called ?? {} });

describe("the name of a view", () => {
  beforeAll(() => {
    for (const from of [inventory, filters]) for (const [name, value] of Object.entries(from)) vi.stubGlobal(name, value);
    vi.stubGlobal("appLocale", () => "en");
    vi.stubGlobal("formatList", (words: string[]) => new Intl.ListFormat("en").format(words));
  });

  it("says where they are, by the names of the countries", () => {
    expect(named({ country: "FR" })).toBe("Servers in France");
    expect(named({ country: "FR,CA" })).toBe("Servers in France and Canada");
    expect(named({ country: "!FR" })).toBe("Servers, not France");
    expect(named({ country: "FR" }, { tab: "domains" })).toBe("Domains in France");
    expect(named({ regions: "eu-north-1", hosting: "aws" })).toBe("Servers in eu-north-1 at Amazon AWS");
  });

  it("says what is on them, and how they can be reached", () => {
    expect(named({ exposure: "exposed" })).toBe("Internet exposed servers");
    expect(named({ exposure: "exposed", software: "nginx", port: "443" })).toBe("Internet exposed servers with nginx and port 443");
    expect(named({ port: "80,443" })).toBe("Servers with ports 80 and 443");
    expect(named({ software: "nginx<1.25.4" })).toBe("Servers with nginx before 1.25.4");
    expect(named({ finding: "critical", country: "NO" })).toBe("Servers with critical findings in Norway");
    expect(named({ screenshot: "any" })).toBe("Servers with screenshots");
    expect(named({ screenshot: "none" })).toBe("Servers, without screenshots");
  });

  it("says whose they are, and everything else after that", () => {
    expect(named({ tag: "PCI", owner: "user:u1" }, { called: { "user:u1": "Kari Nordmann" } })).toBe("Servers, owned by Kari Nordmann, tagged PCI");
    expect(named({ environment: "Production" })).toBe("Servers, Production");
    expect(named({ fields: '{"rack":["A3"]}' })).toBe("Servers, rack A3");
    expect(named({ q: "web" })).toBe("Servers, “web”");
    expect(named({ country: "FR" }, { place: "Amazon AWS" })).toBe("Servers in France in Amazon AWS");
  });

  it("is empty without a filter, and never longer than a name can be", () => {
    expect(named({})).toBe("");
    const long = named({ country: "FR,CA,NO,SE,DK", tag: "PCI,Edge,Office", software: "nginx,PHP,Jetty,PostgreSQL", environment: "Production", owner: "name:A department with a rather long name" });
    expect(long.length).toBeLessThanOrEqual(80);
    expect(long).toMatch(/^Servers with nginx, PHP,? and 2 more in France, Canada,? and 3 more/);
    expect(long).not.toMatch(/, $/);
  });
});
