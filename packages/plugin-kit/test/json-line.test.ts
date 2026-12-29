import { expect, it } from "vitest";
import { jsonLine } from "../src/json-line";

const text = `{
  "name": "Kelpie, \\"the {first}\\"",
  "values": { "colors": {
      "primary": "red",
      "palette": ["#fff",
        "#000", 7]
    }
  },
  "assets": [
    { "id": "a" },
    {
      "id": "b", "file": null
    }
  ]
}`;

it("finds the line of a value, and of what a missing one would be in", () => {
  expect(jsonLine(text, [])).toBe(1);
  expect(jsonLine(text, ["name"])).toBe(2);
  expect(jsonLine(text, ["values", "colors", "primary"])).toBe(4);
  expect(jsonLine(text, ["values", "colors", "palette", 0])).toBe(5);
  expect(jsonLine(text, ["values", "colors", "palette", 1])).toBe(6);
  expect(jsonLine(text, ["assets", 0, "name"])).toBe(10);
  expect(jsonLine(text, ["assets", 1])).toBe(11);
  expect(jsonLine(text, ["assets", 1, "file"])).toBe(12);
  expect(jsonLine(text, ["values", "fonts", "body"])).toBe(3);
  expect(jsonLine(text, ["nothing"])).toBe(1);
  expect(jsonLine(text.replaceAll("\n", "\r\n"), ["assets", 1, "file"])).toBe(12);
  expect(jsonLine("[]", [3, "a"])).toBe(1);
});
