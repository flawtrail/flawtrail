import { COMPANY, SITE } from "#about";

type Item = { title: string; text: string };

export interface AboutText {
  title: string;
  description: string;
  name: string;
  heading: string;
  lead: string[];
  write: string;
  subject: string;
  /** Daniel's own website, in the same language. */
  home: string;
  portrait: string;
  rest: { title: string; more: (Item & { link: string; to: string })[] };
  news: string;
  company: { title: string; name: string; address: string; country: string; in: string; mail: string; holes: string; how: string; agreements: [string, string, string] };
  helped: { alone: Item; several: { title: string; text: (people: number) => string }; link: string };
  end: Item & { report: string; how: string };
}

const TIKTOK = "https://www.tiktok.com/@bobtheshoplifter";

export const ABOUT_EN: AboutText = {
  title: "Who makes it: Daniel Christensen, ethical hacker",
  description: `${SITE.name} is made in Norway by Daniel Christensen, an ethical hacker who breaks into systems for a living, through the company ${COMPANY.name}.`,
  name: "Who makes it",
  heading: "Made by somebody who breaks\u00a0in for\u00a0a\u00a0living",
  lead: [
    `Behind ${SITE.name} is Daniel Christensen, an ethical hacker from Trondheim who lives in Oslo. Companies ask Daniel to break into their websites, APIs and networks, and to write down how it was done, so that the holes are closed before somebody else finds them.`,
    "The writing down, and what happens after it, is what this is for.",
  ],
  write: "Write to Daniel",
  subject: `About ${SITE.name}`,
  home: "https://danielchristensen.no/en",
  portrait: "Daniel Christensen, with fair hair and a beard, in a light blue jumper",
  rest: {
    title: "What Daniel does the rest of the time",
    more: [
      { title: "Pentests", text: "Websites, APIs, networks, cloud and people, the way a criminal would and with permission. At a fixed price, and with the retest included.", link: "Have something tested", to: "https://danielchristensen.no/en/pentest" },
      { title: "Talks", text: "More than 200 since 2018, for schools, companies and conferences. No slide without a reason, no jargon without an explanation.", link: "Book a talk", to: "https://danielchristensen.no/en/talks" },
      { title: "BobTheShoplifter", text: "Security tricks and scams taken apart, for more than 130,000 people on TikTok.", link: "Watch on TikTok", to: TIKTOK },
    ],
  },
  news: "In the news",
  company: { title: "The company", name: "Name", address: "Address", country: "Country", in: COMPANY.country, mail: "Mail", holes: "Security holes", how: "How to tell us", agreements: ["Agreements for ", "hosting and help", " are with this company."] },
  helped: {
    alone: { title: "There is room for more", text: "Daniel has made it alone so far, but anybody can send a change to the code, a plugin, a report theme or a better guide." },
    several: { title: "It isn't only Daniel", text: (people) => `${people.toLocaleString("en-GB")} people have sent code, plugins, report themes, guides or bug reports that led to a fix.` },
    link: "Everybody who helped, and what you can do",
  },
  end: { title: "Try to break it", text: `${SITE.name} holds lists of open vulnerabilities, so it should stand up to people who look for them. The code is open. If you find a hole, tell us before you tell others.`, report: "Report a vulnerability", how: "How it is protected" },
};

export const ABOUT_NO: AboutText = {
  title: "Hvem lager det: Daniel Christensen, etisk hacker",
  description: `${SITE.name} lages i Norge av Daniel Christensen, en etisk hacker som lever av å bryte seg inn i systemer, gjennom selskapet ${COMPANY.name}.`,
  name: "Hvem lager det",
  heading: "Laget av en som lever av å bryte seg inn",
  lead: [
    `Bak ${SITE.name} står Daniel Christensen, en etisk hacker fra Trondheim som bor i Oslo. Bedrifter ber Daniel bryte seg inn i nettsidene, API-ene og nettverkene deres og skrive ned hvordan det gikk til, så hullene tettes før noen andre finner dem.`,
    "Det å skrive det ned, og alt som skjer etterpå, er det dette er til for.",
  ],
  write: "Skriv til Daniel",
  subject: `Om ${SITE.name}`,
  home: "https://danielchristensen.no",
  portrait: "Daniel Christensen, med lyst hår og skjegg, i en lyseblå genser",
  rest: {
    title: "Det Daniel gjør resten av tiden",
    more: [
      { title: "Pentester", text: "Nettsider, API-er, nettverk, sky og mennesker, slik en kriminell ville gjort det, men med tillatelse. Til fast pris, og med ny test etterpå inkludert.", link: "Få noe testet", to: "https://danielchristensen.no/pentest" },
      { title: "Foredrag", text: "Mer enn 200 siden 2018, for skoler, bedrifter og konferanser. Ingen lysbilder uten grunn, ingen fagord uten forklaring.", link: "Bestill et foredrag", to: "https://danielchristensen.no/foredrag" },
      { title: "BobTheShoplifter", text: "Sikkerhetstriks og svindel plukket fra hverandre, for mer enn 130 000 mennesker på TikTok.", link: "Se på TikTok", to: TIKTOK },
    ],
  },
  news: "I mediene",
  company: { title: "Selskapet", name: "Navn", address: "Adresse", country: "Land", in: "Norge", mail: "E-post", holes: "Sikkerhetshull", how: "Slik sier du fra", agreements: ["Avtaler om ", "drift og hjelp", " er med dette selskapet."] },
  helped: {
    alone: { title: "Det er plass til flere", text: "Daniel har laget det alene så langt, men alle kan sende inn en endring i koden, en plugin, et rapporttema eller en bedre guide." },
    several: { title: "Det er ikke bare Daniel", text: (people) => `${people.toLocaleString("nb-NO")} mennesker har sendt inn kode, plugins, rapporttemaer, guider eller feil som ble rettet.` },
    link: "Alle som har hjulpet til, og hva du kan gjøre",
  },
  end: { title: "Prøv å knekke det", text: `${SITE.name} tar vare på lister over åpne sårbarheter, så det bør tåle folk som leter etter dem. Koden er åpen. Finner du et hull, så si fra til oss før du sier det til andre.`, report: "Meld fra om et hull", how: "Slik er det beskyttet" },
};
