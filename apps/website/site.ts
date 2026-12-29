// What the website is about. A new name, address or home for the code is changed
// here, and nowhere else.
//
// For a preview, build with an empty address (SITE_URL= pnpm --filter @flawtrail/website
// build): its pages ask search engines to stay away.
const env = globalThis.process?.env ?? {};

export const SITE = {
  name: "Flawtrail",
  /** What people search for. In the title, the description and a heading of the front page. */
  what: "Open source pentest reporting",
  description: "Open source pentest reporting you host yourself. Pentesters, consultants, AI agents and system owners work on the same finding, from the first scan to the verified fix.",
  /** Without a slash at the end. */
  url: (env.SITE_URL ?? "https://flawtrail.com").replace(/\/+$/, ""),
  repository: (env.SITE_REPOSITORY ?? "https://github.com/flawtrail/flawtrail").replace(/\/+$/, ""),
  /** Who answers questions about hosting, help and plugins made to order. */
  mail: "hello@flawtrail.com",
  /** The public demo (docs/OPERATIONS.md). While it is empty, no page links to it. */
  demo: "https://demo.flawtrail.com",
  /** From when the terms and the data processing agreement hold, such as "1 February 2027". While it is empty, both say that they are drafts. */
  agreedFrom: "",
  licence: { name: "AGPL-3.0", url: "https://www.gnu.org/licenses/agpl-3.0.html" },
};

/** Who makes it, and who customers make an agreement with. A Norwegian company has to say this on its website. */
export const COMPANY = {
  name: "WebSecured AS",
  number: "926 188 755",
  /** As the register of companies has it. The country comes after it, in the language of the page. */
  address: "Seilduksgata 28A, 0553 Oslo",
  country: "Norway",
  url: "https://websecured.io",
};

/** Who helps us with what customers trust us with. A new one is announced before it starts (/data-processing). */
export const HELPERS = [
  { name: "Gigahost AS", does: "The data centre where the server stands. It has no key to the disks", where: "Sandefjord, Norway" },
  { name: "A storage provider", does: "Keeps the nightly backups, away from the server. They are encrypted before they get there, and it has no key", where: "In the EEA" },
];

/** Where people help, and what the folders there are about. For /contributors, by scripts/contributors.ts. */
export const REPOSITORIES = [
  { name: "flawtrail/flawtrail", parts: { app: ["apps/web", "apps/worker", "apps/plugin-host", "packages"], plugins: ["plugins"], guides: ["docs"], website: ["apps/website"] } },
  { name: "flawtrail/plugins", parts: { plugins: ["plugins"], themes: ["themes"] } },
];

/** Who isn't on that page or /sponsors: tools that GitHub takes for people, and people who asked us to take them off. */
export const LEFT_OUT = ["actions-user", "claude", "cursoragent", "dependabot", "github-actions", "renovate", "renovate-bot", "web-flow"];

/** Whose page on GitHub Sponsors pays for the work. For /sponsors, by scripts/sponsors.ts. */
export const SPONSORING = { login: "BobTheShoplifter", url: "https://github.com/sponsors/BobTheShoplifter" };

/** Where releases put the images and the chart. Names are in small letters there. */
export const IMAGES = SITE.repository.toLowerCase().replace(/^https:\/\/[^/]+/, "ghcr.io");

/** The Helm chart, next to the images of the same owner. */
export const CHART = `oci://${IMAGES.split("/").slice(0, 2).join("/")}/charts/flawtrail`;

/** A file or folder in the repository. */
export const inRepository = (path: string) => `${SITE.repository}/blob/main/${path}`;
