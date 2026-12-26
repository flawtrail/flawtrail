import { describe, expect, it } from "vitest";
import { colorBeside, colorFor } from "../app/composables/collab";

// Everybody in a text has a colour that nobody else there has, and each browser works
// its own out from what it sees of the others.

const person = (id: string, color = colorFor(id)) => ({ id, name: id, color });
/** Lets everybody look around until nobody changes any more. */
function settle(people: ReturnType<typeof person>[]) {
  for (let round = 0; round < 50; round++) {
    // All at the same moment, as on a slow line.
    const next = people.map((p) => ({ ...p, color: colorBeside(p, people.filter((o) => o.id !== p.id)) }));
    if (next.every((p, i) => p.color === people[i]!.color)) return people;
    people = next;
  }
  throw new Error("They never agreed.");
}

describe("the colours of those who write together", () => {
  it("stay as they are when nobody shares one", () => {
    const [a, b] = [person("a", "#1f6fd6"), person("b", "#c23028")];
    expect(settle([a, b])).toEqual([a, b]);
  });

  it("are different for everybody, also when all had the same", () => {
    const all = settle(["d", "a", "c", "b", "f", "e"].map((id) => person(id, "#1f6fd6")));
    expect(new Set(all.map((p) => p.color)).size).toBe(6);
    // Whoever comes first keeps it.
    expect(all.find((p) => p.id === "a")!.color).toBe("#1f6fd6");
  });

  it("come to rest when there are more people than colours", () => {
    const all = settle(Array.from({ length: 14 }, (_, i) => person(`p${String(i).padStart(2, "0")}`)));
    expect(new Set(all.map((p) => p.color)).size).toBe(7);
  });
});
