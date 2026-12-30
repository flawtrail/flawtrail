import { describe, expect, it } from "vitest";
import { placesIn } from "../src/inventory";

const at = (line: string) => placesIn(line).map((p) => `${p.kind} ${p.key}${p.port === null ? "" : ` ${p.port}`}`);

describe("the places in a line of what a finding affects", () => {
  it.each([
    ["https://portal.aster.example/reset?token=1", ["domain portal.aster.example 443"]],
    ["http://10.42.16.24:8080/admin", ["ip 10.42.16.24 8080"]],
    ["10.42.16.24:8443", ["ip 10.42.16.24 8443"]],
    ["portal.aster.example 10.42.16.24", ["domain portal.aster.example", "ip 10.42.16.24"]],
    ["10.42.16.0/24", ["network 10.42.16.0/24"]],
    ["[2001:db8::24]:443", ["ip 2001:db8::24 443"]],
    ["2001:db8::24", ["ip 2001:db8::24"]],
    ["(portal.aster.example),", ["domain portal.aster.example"]],
    ["PORTAL.Aster.Example.", ["domain portal.aster.example"]],
  ])("reads %s", (line, places) => expect(at(line)).toEqual(places));

  it.each(["", "login.php", "POST /api/reset", "the reset form", "version 1.24", "10.42.16.300", "a@b", "Report.pdf", "e.g. this", "/etc/passwd"])("finds nothing in %s", (line) => expect(at(line)).toEqual([]));
});
