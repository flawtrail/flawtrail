import { DEMO_PEOPLE } from "@flawtrail/core";
import { demoOn, demoResetEvery } from "@flawtrail/db";

// Public: which sign-in options the login page shows.
export default defineEventHandler(async (event) => {
  const [org, providers, passkeySite] = await Promise.all([db.OrgSettings.first({ id: "org" }), loadAuthProviders(), availablePasskeySite(event)]);
  return {
    password: org?.passwordLogin ?? true,
    passkeys: !!passkeySite,
    orgName: org?.orgName ?? "",
    /** In a demo: who visitors can be, and how many minutes it lasts. */
    demo: demoOn() ? { people: DEMO_PEOPLE.map(({ email: _, ...p }) => p), every: demoResetEvery() } : null,
    providers: providers.filter((p) => p.enabled && p.ready).map((p) => ({ id: p.id, label: p.label, type: p.type })),
  };
});
