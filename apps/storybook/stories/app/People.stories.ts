import type { Meta } from "@storybook/vue3-vite";
import { show } from "../show";

const meta: Meta = { title: "App/People" };
export default meta;

const PEOPLE = [
  { id: "1", name: "Ingrid Solberg", kind: "human", role: "lead" },
  { id: "2", name: "Recon agent", kind: "agent", role: "agent" },
  { id: "3", name: "Jonas Berg", kind: "human", role: "tester" },
  { id: "4", name: "Kari Nordmann", kind: "human", role: "tester" },
  { id: "5", name: "Ola Hansen", kind: "human", role: "reviewer" },
  { id: "6", name: "Sara Lie", kind: "human", role: "reviewer" },
];

/** A person, an agent and a plugin. */
export const PersonAvatar = show(
  `<div class="grid gap-3"><div v-for="size in [18, 20, 24, 28]" :key="size" class="flex items-center gap-3"><PersonAvatar v-for="p in people" :key="p.name" :person="p" :size="size" /></div></div>`,
  () => ({ people: [{ name: "Ingrid Solberg" }, { name: "Recon agent", kind: "agent" }, { name: "Nessus import", kind: "plugin" }] }),
);

export const PersonName = show(
  `<div class="grid w-56 grid-cols-[minmax(0,1fr)] gap-3 text-sm">
    <PersonName v-for="p in people" :key="p.name" :person="p" />
    <PersonName :person="people[0]" :size="24" muted />
    <PersonName :person="null" />
  </div>`,
  () => ({ people: [{ name: "Ingrid Solberg" }, { name: "Recon agent", kind: "agent" }, { name: "Nessus import", kind: "plugin" }, { name: "Karoline Amundsen-Bjørnstad av Nordlys Energi" }] }),
);

/** Click a name: who it is and how to reach them. Storybook has no server, so the card says so. */
export const PersonCard = show(
  `<div class="flex w-56 flex-col items-start gap-3 text-sm">
    <PersonCard :person="people[0]" />
    <PersonCard :person="people[1]" />
    <span class="flex items-center gap-1"><PersonName :person="people[0]" /><PersonCard :person="people[0]" icon /></span>
  </div>`,
  () => ({ people: PEOPLE }),
);

/** How to reach somebody: on their card and on their page. A long address goes on in the next line after a dot or the @. */
export const PersonReach = show(
  `<div class="flex flex-wrap items-start gap-6"><div v-for="r in reach" :key="r.email" class="sk-card w-80 p-2"><PersonReach :reach="r" /></div></div>`,
  () => ({ reach: [{ email: "nina.pedersen@nordlys.example", phone: "+47 00 00 00 14" }, { email: "karoline.amundsen-bjornstad@industrikontroll.nordlys-energi.example", phone: "" }] }),
);

/** A long address, in a narrow place and a wide one. */
export const TechText = show(
  `<div class="grid gap-3 font-mono text-xs"><p v-for="w in ['8rem', '14rem', '40rem']" :key="w" :style="{ maxWidth: w }" class="bg-sunken p-2"><TechText text="POST https://meter-api.nordlys.example/api/v3/auth/reset?user=kari.nordmann&channel=sms" /></p></div>`,
);

export const EngTeamStack = show(`<div class="flex flex-wrap items-center gap-8"><EngTeamStack :people="PEOPLE.slice(0, 3)" /><EngTeamStack :people="PEOPLE" /><EngTeamStack :people="PEOPLE" :max="6" :size="28" /></div>`, () => ({ PEOPLE }));
