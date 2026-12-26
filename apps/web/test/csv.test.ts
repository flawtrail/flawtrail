import { describe, expect, it } from "vitest";
import { csvCell, toCsv } from "../server/utils/csv";

describe("CSV export", () => {
  it("quotes cells with separators, quotes and line breaks", () => {
    expect(csvCell("plain")).toBe("plain");
    expect(csvCell("a, b")).toBe('"a, b"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell("two\nlines")).toBe('"two\nlines"');
    expect(csvCell("semi;colon")).toBe('"semi;colon"');
  });

  it("stops spreadsheets from running text as a formula", () => {
    expect(csvCell("=HYPERLINK(\"x\")")).toBe(`"'=HYPERLINK(""x"")"`);
    expect(csvCell("+47 900 00 000")).toBe("'+47 900 00 000");
    expect(csvCell("@user")).toBe("'@user");
    expect(csvCell("-1+1")).toBe("'-1+1");
  });

  it("keeps numbers as numbers, negative ones too", () => {
    expect(csvCell(-12.5)).toBe("-12.5");
    expect(csvCell(0)).toBe("0");
  });

  it("writes dates as ISO, objects as JSON and nothing for empty values", () => {
    expect(csvCell(new Date("2026-12-17T08:00:00Z"))).toBe("2026-12-17T08:00:00.000Z");
    expect(csvCell({ a: 1 })).toBe('"{""a"":1}"');
    expect(csvCell(null)).toBe("");
    expect(csvCell(undefined)).toBe("");
  });

  it("starts with a byte order mark and uses CRLF line endings", () => {
    const csv = toCsv(["name", "value"], [["Bærekraft", 3], ["Ola", -1]]);
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    expect(csv.slice(1)).toBe("name,value\r\nBærekraft,3\r\nOla,-1\r\n");
  });
});
