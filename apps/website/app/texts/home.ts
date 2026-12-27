import { SITE } from "#about";
import type { Question } from "#site/composables/useQuestions";
import type { Who } from "#site/demo/story";

type Item = { title: string; text: string };

/** What the front page says. Written twice, so a sentence that is missing in one language is a type error. */
export interface HomeText {
  title: string;
  description: string;
  heading: string;
  lead: string;
  demo: string;
  run: string;
  source: string;
  film: string;
  trail: { title: string; text: string[]; link: string; stops: Record<Extract<Who, "agent" | "pentester" | "owner" | "consultant">, Item> };
  report: { title: string; text: string[] };
  sources: { title: string; text: string; link: string; from: Item[] };
  hosting: { title: string; text: string; points: Item[] };
  asked: string;
  questions: Question[];
  end: Item & { why: string };
}

export const HOME_EN: HomeText = {
  title: SITE.what,
  description: SITE.description,
  heading: "One workspace for pentesting, reporting and remediation",
  lead: "Bring human testers and AI agents together. Review findings, deliver professional reports and verify fixes. Open source and self-hosted.",
  demo: "Try the demo",
  run: "Run it yourself",
  source: "Read the source",
  film: "The product film",
  trail: {
    title: "Agents and people, on the same finding",
    text: ["An agent never gets a report of its own, and nobody copies what it found from one tool to another. There is one finding, and everybody does their part on it.", "Your AI tool signs in like you do. You choose what it can reach, and for how long."],
    link: "How to connect an agent",
    stops: {
      agent: { title: "An agent finds something", text: "It tests beside the team and hands in what it found, with proof. That is all it can do: it can't release a finding, or read an engagement it isn't on." },
      pentester: { title: "Aisha decides whether it's real", text: "It waits for her in triage. She tries it herself and accepts it, and a colleague writes it up with her, in the same text at the same time. Reviewed, it's in the report." },
      owner: { title: "Erik gets it fixed", text: "He owns the system, so he sees the finding and when it's due, and none of the team's notes. He decides who fixes it, and asks for a retest when it's done." },
      consultant: { title: "Lars tries it again", text: "Nothing is closed because somebody says so. The one who tests the fix records what happened, on the finding itself." },
    },
  },
  report: {
    title: "Open source pentest reporting, straight from the findings",
    text: ["Nobody copies findings into a document. Those that passed review are in the report already, next to the summary and scope your team writes. Deliver it, and that version is frozen, numbered and made into a PDF.", "Set your colours, fonts and logo, or write the whole layout as code."],
  },
  sources: {
    title: "Findings come from everywhere",
    text: "What a machine sends waits in triage until a person has accepted it. If the finding is there already, the new targets are added to it, so ten scans don't make ten copies.",
    link: "Everything it can do",
    from: [
      { title: "Scanners", text: "Burp Suite, Nessus, Nuclei, ZAP, and anything that writes SARIF. With a plugin also Nmap, Qualys, Nikto, Prowler, BloodHound and more." },
      { title: "Bug bounty", text: "Reports from HackerOne and Bugcrowd arrive by themselves, and the fix goes through the same retest as everything else." },
      { title: "AI agents", text: "Over MCP or REST. Each has its own identity and a token that lets it propose, and nothing more." },
      { title: "Other reporting tools", text: "Findings and finding templates from SysReptor and Ghostwriter, pictures included." },
      { title: "Files", text: "Markdown, as single files, a folder or a ZIP with screenshots. Findings go out the same way." },
      { title: "People", text: "Write it, start from a template in your library, or drop in the proof and let the AI assistant draft it." },
    ],
  },
  hosting: {
    title: "A list of your weak spots belongs on your own server",
    text: "There is no account to make, and it sends nothing home about you. Until you connect it to something, all it asks the outside is whether GitHub has a newer version of it or of your plugins. You can turn that off too.",
    points: [
      { title: "Docker or Kubernetes", text: "One compose file or a Helm chart. It needs about 4 GB of memory, on Intel or ARM." },
      { title: "Encrypted", text: "Evidence and reports are encrypted before they are stored, on a disk or in S3. The nightly backups are too." },
      { title: "Your sign-in", text: "Entra ID, OpenID Connect or passkeys. Passwords can ask for a second step." },
      { title: "Everyone sees their own", text: "Owners see released findings for their systems. Consultants see the engagements they are on." },
      { title: "Risky parts shut in", text: "Plugins and the browser that makes the PDFs run without internet, and can't reach your database." },
      { title: "In your Grafana", text: "Traces and metrics over OpenTelemetry, with a dashboard to import. The audit log says who did what." },
    ],
  },
  asked: "Questions people ask",
  questions: [
    { ask: "What does a pentest reporting tool do?", answer: `It keeps the findings of a penetration test and everything around them: scope, evidence, severity, review and the report. ${SITE.name} also follows each finding after the report, until somebody has tested the fix.` },
    { ask: "Is it really open source?", answer: `Yes. Everything on this website is free software under ${SITE.licence.name}. If you change it and let others use it over a network, they have a right to your changes. The plugin kit is under the MIT licence, so a plugin can have any licence you like.` },
    { ask: "Do we have to use AI?", answer: "No. The assistant and the agents are off until you set them up. The assistant uses your own account at Anthropic, OpenAI or Azure, shows every change before it is saved, and can be kept away from single engagements, and from classifications you choose." },
    { ask: "We test for customers. Can they sign in?", answer: "Yes. Each customer has systems, engagements and people of its own, with a wall around them. Its people see what you delivered to them, follow the fixes and ask for retests. They never see that you have other customers.", more: { label: "Testing for customers", to: "/features/customers" } },
    { ask: "Can consultants we hire use it?", answer: "Yes. They get an account that opens only the engagements they are on. What they write goes through the same review as everything else, and it stays with you when they leave." },
    { ask: "Can we bring what we already have?", answer: "Findings and templates come along from SysReptor and Ghostwriter, and from Markdown files. You see everything before it is saved.", more: { label: "How moving works", to: "/docs/importing" } },
    { ask: "Is it ready for real work?", answer: "It is young, at version 0.1. It has backups, a safe way to update and a large set of tests, but it hasn't been in use for long. Try it on one engagement first." },
  ],
  end: { title: "Try it on your next pentest", text: "It takes a few minutes to start, and there is example data to look around in.", why: `Why ${SITE.name}` },
};

export const HOME_NO: HomeText = {
  title: "Pentestrapporter med åpen kildekode",
  description: "Pentestrapportering med åpen kildekode, på din egen server. Pentestere, konsulenter, AI-agenter og systemeiere jobber med det samme funnet, fra første skann til rettingen er testet.",
  heading: "Pentesting, rapportering og retting på ett sted",
  lead: "La testere og AI-agenter jobbe sammen. Kvalitetssikre funnene, lever proffe rapporter og test at rettingene holder. Åpen kildekode, på din egen server.",
  demo: "Prøv demoen",
  run: "Kjør det selv",
  source: "Les kildekoden",
  film: "Produktfilmen",
  trail: {
    title: "Agenter og mennesker, på det samme funnet",
    text: ["En agent får aldri sin egen rapport, og ingen kopierer det den fant fra ett verktøy til et annet. Det er ett funn, og alle gjør sin del på det.", "AI-verktøyet ditt logger inn slik du gjør. Du velger hva det får se, og hvor lenge."],
    link: "Slik kobler du til en agent",
    stops: {
      agent: { title: "En agent finner noe", text: "Den tester ved siden av teamet og leverer det den fant, med bevis. Mer kan den ikke gjøre: Den kan ikke frigi et funn, eller lese et oppdrag den ikke er med på." },
      pentester: { title: "Aisha avgjør om det er ekte", text: "Funnet venter på henne i triagen. Hun prøver det selv og godtar det, og en kollega skriver det ut sammen med henne, i samme tekst samtidig. Når det er kvalitetssikret, står det i rapporten." },
      owner: { title: "Erik får det rettet", text: "Han eier systemet, så han ser funnet og fristen, men ikke teamets egne notater. Han bestemmer hvem som skal rette det, og ber om en ny test når det er gjort." },
      consultant: { title: "Lars prøver igjen", text: "Ingenting lukkes fordi noen sier at det er fikset. Den som tester rettingen, skriver ned hva som skjedde, på selve funnet." },
    },
  },
  report: {
    title: "Pentestrapportering med åpen kildekode, rett fra funnene",
    text: ["Ingen kopierer funn inn i et dokument. De som er kvalitetssikret, står allerede i rapporten, sammen med sammendraget og omfanget teamet skriver. Lever den, og den versjonen låses, får et nummer og blir til en PDF.", "Velg farger, skrifter og logo, eller skriv hele oppsettet som kode."],
  },
  sources: {
    title: "Funnene kommer fra alle kanter",
    text: "Det en maskin sender, venter i triagen til et menneske har godtatt det. Finnes funnet fra før, legges de nye målene til der, så ti skann ikke blir ti kopier.",
    link: "Alt det kan gjøre",
    from: [
      { title: "Skannere", text: "Burp Suite, Nessus, Nuclei, ZAP og alt som skriver SARIF. Med en plugin også Nmap, Qualys, Nikto, Prowler, BloodHound og flere." },
      { title: "Bug bounty", text: "Rapporter fra HackerOne og Bugcrowd kommer inn av seg selv, og rettingen går gjennom samme nye test som alt annet." },
      { title: "AI-agenter", text: "Over MCP eller REST. Hver av dem har sin egen identitet og et token som lar den foreslå, og ikke noe mer." },
      { title: "Andre rapportverktøy", text: "Funn og funnmaler fra SysReptor og Ghostwriter, med bilder." },
      { title: "Filer", text: "Markdown, som enkeltfiler, en mappe eller en ZIP med skjermbilder. Funn kan hentes ut på samme måte." },
      { title: "Mennesker", text: "Skriv det selv, begynn med en mal fra biblioteket, eller slipp inn beviset og la AI-assistenten lage et utkast." },
    ],
  },
  hosting: {
    title: "En liste over svakhetene dine hører hjemme på din egen server",
    text: "Du trenger ingen konto hos oss, og det sender ingenting hjem om deg. Til du kobler det til noe, spør det bare GitHub om det finnes en nyere versjon av det eller av pluginene dine. Det kan du også slå av.",
    points: [
      { title: "Docker eller Kubernetes", text: "Én compose-fil eller et Helm chart. Det trenger rundt 4 GB minne, på Intel eller ARM." },
      { title: "Kryptert", text: "Bevis og rapporter krypteres før de lagres, på en disk eller i S3. Det gjør også sikkerhetskopiene hver natt." },
      { title: "Din egen pålogging", text: "Entra ID, OpenID Connect eller passnøkler. Med passord kan du kreve et ekstra steg." },
      { title: "Alle ser sitt", text: "Systemeiere ser frigitte funn i sine egne systemer. Konsulenter ser oppdragene de er med på." },
      { title: "Risikoen er stengt inne", text: "Plugins og nettleseren som lager PDF-ene, kjører uten internett og når ikke databasen din." },
      { title: "I din egen Grafana", text: "Sporing og målinger over OpenTelemetry, med et ferdig dashbord. Revisjonsloggen viser hvem som gjorde hva." },
    ],
  },
  asked: "Det folk spør om",
  questions: [
    { ask: "Hva gjør et verktøy for pentestrapportering?", answer: `Det holder orden på funnene fra en penetrasjonstest og alt rundt dem: omfang, bevis, alvorlighet, kvalitetssikring og rapporten. ${SITE.name} følger også hvert funn etter rapporten, til noen har testet rettingen.` },
    { ask: "Er det virkelig åpen kildekode?", answer: `Ja. Alt på dette nettstedet er fri programvare under ${SITE.licence.name}. Endrer du det og lar andre bruke det over et nettverk, har de rett til å få endringene dine. Verktøyene for å lage plugins har MIT-lisens, så en plugin kan ha den lisensen du vil.` },
    { ask: "Må vi bruke AI?", answer: "Nei. Assistenten og agentene er av til dere setter dem opp. Assistenten bruker deres egen konto hos Anthropic, OpenAI eller Azure, viser hver endring før den lagres, og kan holdes unna enkelte oppdrag og graderinger dere velger." },
    { ask: "Vi tester for kunder. Kan de logge inn?", answer: "Ja. Hver kunde har sine egne systemer, oppdrag og folk, med en vegg rundt. Folkene der ser det dere har levert til dem, følger opp rettingene og ber om nye tester. De ser aldri at dere har andre kunder.", more: { label: "Testing for kunder", to: "/features/customers" } },
    { ask: "Kan innleide konsulenter bruke det?", answer: "Ja. De får en konto som bare åpner oppdragene de er med på. Det de skriver, kvalitetssikres som alt annet, og blir hos dere når de drar." },
    { ask: "Kan vi ta med det vi har fra før?", answer: "Funn og maler kan flyttes fra SysReptor og Ghostwriter, og fra Markdown-filer. Dere ser alt før det lagres.", more: { label: "Slik flytter dere", to: "/docs/importing" } },
    { ask: "Er selve programmet på norsk?", answer: "Rapportene kan være det, med norske overskrifter hele veien, og AI-assistenten skriver og oversetter norsk. Knappene og guidene er på engelsk. Stavekontrollen på serveren kan bare engelsk, så norske tekster bruker den i nettleseren." },
    { ask: "Er det klart for ordentlig arbeid?", answer: "Det er ungt, i versjon 0.1. Det har sikkerhetskopier, en trygg måte å oppdatere på og mange tester, men har ikke vært lenge i bruk. Prøv det på ett oppdrag først." },
  ],
  end: { title: "Prøv det på neste pentest", text: "Det tar noen minutter å starte, og det følger med eksempeldata å se seg rundt i.", why: `Hvorfor ${SITE.name}` },
};
