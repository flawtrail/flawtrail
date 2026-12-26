import { expect, it, vi } from "vitest";

it("leaves an engagement out of the menu that is deleted while it is read", async () => {
  const there = { id: "e1", code: "PT-1", title: "Still there", status: "active" };
  for (const [name, value] of Object.entries({
    defineEventHandler: (f: unknown) => f,
    requireUser: async () => ({ id: "ann" }),
    queryValid: () => ({ counts: "1" }),
    waitingFor: async () => ({ counts: async () => ({ inbox: 2 }) }),
    engagementScope: async () => ({}),
    prisma: { engagementView: { findMany: async () => [{ engagement: null }, { engagement: there }] } },
  })) vi.stubGlobal(name, value);
  const { default: home } = (await import("../server/api/home.get")) as unknown as { default: (e: unknown) => Promise<unknown> };
  expect(await home({})).toEqual({ counts: { inbox: 2 }, recent: [there] });
  vi.unstubAllGlobals();
});
