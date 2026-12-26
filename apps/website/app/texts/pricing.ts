import { SITE } from "#about";
import { HOSTED_IN, PRICES, euros } from "#site/utils/prices";

type Item = { title: string; text: string };

export interface PricingText {
  title: string;
  description: string;
  name: string;
  heading: string;
  lead: string;
  ways: string;
  hosted: Item & { a: (euros: number) => string; for: (testers: number) => string; slider: string; each: string; ask: string; subject: string; trial: string };
  own: Item & { free: string; for: string; how: string; help: string; helpText: string; helpSubject: string; write: string };
  plugin: Item & { link: string };
  template: Item & { link: string };
  who: Item & { same: string[]; own: string; ours: string; rows: { what: string; own: string; ours: string }[] };
  asked: string;
  questions: Item[];
  /** The words around the links to the terms, the data processing agreement and who makes it. */
  written: [string, string, string, string, string, string, string];
  end: { title: string; demo: string; try: string; trail: string; follow: string; own: string };
}

export const PRICING_EN: PricingText = {
  title: "Pricing: free on your own server, or hosted for you",
  description: `${SITE.name} is free to run yourself, with everything in it. Or we host it for you in ${HOSTED_IN.en}: ${euros(PRICES.tester)} a month for each tester. System owners and AI agents are free.`,
  name: "Pricing",
  heading: "Run it yourself, or leave that to us",
  lead: `It is the same ${SITE.name} either way. On your own server it is free, with everything in it. If you would rather not look after a server, we do that for you.`,
  ways: "The two ways",
  hosted: {
    title: "We host it",
    text: `An installation of your own in ${HOSTED_IN.en}, ready the same day. We see to updates, backups and the server.`,
    a: euros,
    for: (testers) => `a month for ${testers} testers`,
    slider: "People who write findings",
    each: `${euros(PRICES.tester)} for each, from ${PRICES.least} testers, without VAT. System owners, customers and AI agents are free.`,
    ask: "Ask for one",
    subject: `A hosted ${SITE.name}`,
    trial: "30 days free, and no card until then.",
  },
  own: {
    title: "You host it",
    text: "Three steps with Docker, or a Helm chart for Kubernetes.",
    free: "Free",
    for: "for any number of people",
    how: "How to install it",
    help: "With somebody to ask",
    helpText: `Help with installing, updates and trouble, answered by the next working day: ${euros(PRICES.help)} a year.`,
    helpSubject: `Help with ${SITE.name}`,
    write: "Write to us",
  },
  plugin: { title: "Something that only you need?", text: `We write a plugin for it, from ${euros(PRICES.plugin)}, paid once. It works in both, and the code is yours. It is often cheaper if others may use it too.`, link: "Custom plugins" },
  template: { title: "A report that looks like you?", text: `Every theme is free, and so is putting your logo and colours on it. If you want one designed for you, we make it from ${euros(PRICES.template)}, paid once.`, link: "Custom report template" },
  who: {
    title: "Who does what",
    text: "The software is the same, so this is all that differs. In both you have:",
    same: ["Findings, evidence, retests and deadlines", "Every report theme, as PDF and Word", "Customers, each behind a wall of their own", "The API, webhooks and all plugins", "AI agents over MCP", "Your own sign-in"],
    own: "You host it",
    ours: "We host it",
    rows: [
      { what: "The server", own: "You, with Docker or Kubernetes", ours: `Us, in ${HOSTED_IN.en}` },
      { what: "Updates", own: "You, one command each", ours: "Us, at a time you choose" },
      { what: "Backups", own: "You switch them on and say where they go", ours: "Every night, kept for 30 days. Ask, and you get one" },
      { what: "Your data", own: "On your server", ours: "In a database and storage of your own, shared with nobody" },
      { what: "The key to the files", own: "Yours", ours: "Made for you, and handed over when you leave" },
      { what: "AI", own: "Your provider, or none", ours: "Your provider, or none. We don't choose one for you" },
      { what: "When something breaks", own: "You, with the guides and an issue on GitHub", ours: "Us. You write, and a person answers the same working day" },
    ],
  },
  asked: "Before you ask",
  questions: [
    { title: "Who counts as a tester?", text: "Whoever writes findings: pentesters, leads and hired consultants. System owners, customers, viewers and AI agents are free, however many you have." },
    { title: "Where is it, and who can read it?", text: `In a data centre in ${HOSTED_IN.en}, under the GDPR. We open your installation only when you ask for help with it. The data processing agreement says how it is protected, and who else is involved.` },
    { title: "Somebody is hired for two weeks", text: "They count for the month they were there. The bill follows the people you have, up and down." },
    { title: "Can we move out again?", text: "Any day. You get a backup with everything in it and the key, and start it on your own server. It is the same software." },
    { title: "Can we move in?", text: "Yes, the same way: send us a backup of your own installation. Findings from SysReptor and Ghostwriter come along too." },
    { title: "Is anything only in the paid one?", text: "No. What you pay for is the work around it, not a part of the software." },
    { title: "The licence doesn't suit us", text: "It is free software under the AGPL. If your company can't use that, write to us about other terms." },
  ],
  written: ["All of it in writing: the ", "terms", " and the ", "data processing agreement", ". And ", "who you would be dealing with", "."],
  end: {
    title: "See it first",
    demo: "Walk into the demo as a pentester or a system owner, without signing up. Or start it with example data on your own computer.",
    try: "Try the demo",
    trail: "Play through one finding right here, or start it with example data on your own computer.",
    follow: "Follow one finding",
    own: "Run it on your computer",
  },
};

const euro = (n: number) => `${n.toLocaleString("nb-NO")} euro`;

export const PRICING_NO: PricingText = {
  title: "Priser: gratis på egen server, eller driftet av oss",
  description: `${SITE.name} er gratis å kjøre selv, med alt i. Eller vi drifter det for dere i ${HOSTED_IN.no}, for ${euro(PRICES.tester)} i måneden for hver tester. Systemeiere og AI-agenter er gratis.`,
  name: "Priser",
  heading: "Kjør det selv, eller overlat det til oss",
  lead: `Det er det samme ${SITE.name} uansett. På deres egen server er det gratis, med alt i. Vil dere slippe å passe på en server, gjør vi det for dere.`,
  ways: "De to måtene",
  hosted: {
    title: "Vi drifter det",
    text: `Deres egen installasjon i ${HOSTED_IN.no}, klar samme dag. Vi tar oss av oppdateringer, sikkerhetskopier og serveren.`,
    a: euro,
    for: (testers) => `i måneden for ${testers} testere`,
    slider: "Personer som skriver funn",
    each: `${euro(PRICES.tester)} for hver, fra ${PRICES.least} testere, uten mva. Systemeiere, kunder og AI-agenter er gratis.`,
    ask: "Be om en installasjon",
    subject: `Et driftet ${SITE.name}`,
    trial: "Gratis i 30 dager, uten at dere oppgir noe kort.",
  },
  own: {
    title: "Dere drifter det",
    text: "Tre steg med Docker, eller et Helm chart for Kubernetes.",
    free: "Gratis",
    for: "for så mange dere vil",
    how: "Slik installerer dere det",
    help: "Med noen å spørre",
    helpText: `Hjelp med installasjon, oppdateringer og trøbbel, med svar innen neste arbeidsdag: ${euro(PRICES.help)} i året.`,
    helpSubject: `Hjelp med ${SITE.name}`,
    write: "Skriv til oss",
  },
  plugin: { title: "Noe som bare dere trenger?", text: `Vi skriver en plugin til det, fra ${euro(PRICES.plugin)}, betalt én gang. Den virker begge steder, og koden er deres. Det blir ofte billigere hvis andre også får bruke den.`, link: "Plugins på bestilling" },
  template: { title: "En rapport som ligner dere?", text: `Alle temaene er gratis, og det er det også å sette egen logo og egne farger på dem. Vil dere ha en rapportmal tegnet til dere, lager vi den fra ${euro(PRICES.template)}, betalt én gang.`, link: "Rapportmal på bestilling" },
  who: {
    title: "Hvem gjør hva",
    text: "Programmet er det samme, så dette er hele forskjellen. Begge steder får dere:",
    same: ["Funn, bevis, nye tester og frister", "Alle rapporttemaer, som PDF og Word", "Kunder, hver bak sin egen vegg", "API-et, webhooks og alle plugins", "AI-agenter over MCP", "Deres egen pålogging"],
    own: "Dere drifter det",
    ours: "Vi drifter det",
    rows: [
      { what: "Serveren", own: "Dere, med Docker eller Kubernetes", ours: `Vi, i ${HOSTED_IN.no}` },
      { what: "Oppdateringer", own: "Dere, med én kommando for hver", ours: "Vi, når det passer dere" },
      { what: "Sikkerhetskopier", own: "Dere slår dem på og sier hvor de skal", ours: "Hver natt, og de tas vare på i 30 dager. Spør, så får dere en" },
      { what: "Dataene deres", own: "På deres server", ours: "I en egen database og et eget lager, som ingen andre deler" },
      { what: "Nøkkelen til filene", own: "Deres", ours: "Laget til dere, og utlevert når dere flytter ut" },
      { what: "AI", own: "Deres leverandør, eller ingen", ours: "Deres leverandør, eller ingen. Vi velger ikke for dere" },
      { what: "Når noe går galt", own: "Dere, med guidene og en sak på GitHub", ours: "Vi. Dere skriver, og et menneske svarer samme arbeidsdag" },
    ],
  },
  asked: "Før dere spør",
  questions: [
    { title: "Hvem teller som tester?", text: "De som skriver funn: pentestere, ledere og innleide konsulenter. Systemeiere, kunder, lesere og AI-agenter er gratis, uansett hvor mange dere har." },
    { title: "Hvor står det, og hvem kan lese det?", text: `I et datasenter i ${HOSTED_IN.no}, under GDPR. Vi åpner installasjonen deres bare når dere ber om hjelp med den. I databehandleravtalen står det hvordan den er beskyttet, og hvem andre som er med.` },
    { title: "Noen er leid inn i to uker", text: "De teller den måneden de var der. Regningen følger folkene dere har, opp og ned." },
    { title: "Kan vi flytte ut igjen?", text: "Når som helst. Dere får en sikkerhetskopi med alt i og nøkkelen, og starter den på egen server. Det er det samme programmet." },
    { title: "Kan vi flytte inn?", text: "Ja, på samme måte: Send oss en sikkerhetskopi av deres egen installasjon. Funn fra SysReptor og Ghostwriter kan også være med." },
    { title: "Er det noe som bare finnes i den betalte?", text: "Nei. Det dere betaler for, er arbeidet rundt, ikke en del av programmet." },
    { title: "Lisensen passer ikke for oss", text: "Det er fri programvare under AGPL. Kan ikke firmaet deres bruke det, så skriv til oss om andre vilkår." },
  ],
  written: ["Alt sammen skriftlig: ", "vilkårene", " og ", "databehandleravtalen", ", begge på engelsk. Og ", "hvem dere får med å gjøre", "."],
  end: {
    title: "Se på det først",
    demo: "Gå rett inn i demoen som pentester eller systemeier, uten å registrere deg. Eller start det med eksempeldata på din egen maskin.",
    try: "Prøv demoen",
    trail: "Følg ett funn her på siden, eller start det med eksempeldata på din egen maskin.",
    follow: "Følg ett funn",
    own: "Kjør det på din maskin",
  },
};
