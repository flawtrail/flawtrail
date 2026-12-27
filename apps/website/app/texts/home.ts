import type { LogAnswer } from "@flawtrail/core";
import { SITE } from "#about";
import type { Question } from "#site/composables/useQuestions";
import type { Who } from "#site/demo/story";

type Item = { title: string; text: string };
type More = { label: string; to: string };
type Picture = { name: string; alt: string; focus?: string };

/** Something somebody asks around a test, and where the answer is. */
export interface Asked { who: string; ask: string; answer: string; more: More; picture: Picture }

/** What the front page says. Written twice, so a sentence that is missing in one language is a type error. */
export interface HomeText {
  title: string;
  description: string;
  heading: string;
  lead: string;
  demo: string;
  run: string;
  source: string;
  trail: { title: string; text: string[]; link: string; stops: Record<Extract<Who, "agent" | "pentester" | "owner" | "consultant">, Item> };
  report: { title: string; text: string[] };
  around: { title: string; text: string; link: string; asked: Asked[] };
  /** `said` has {time} and {zone} where they are chosen. */
  log: { title: string; text: string; link: string; said: string; at: string; zone: string; zones: { oslo: string; utc: string }; track: string; answers: Record<LogAnswer["verdict"], Item> };
  plugins: {
    title: string;
    text: string;
    link: string;
    /** By the plugin's id. The names are their own. */
    seen: Record<"bounty" | "attack" | "jira" | "scanners", { text: string; alt: string }>;
    all: string;
    may: Item & { alt: string; points: Item[]; link: string };
    write: { title: string; text: string; notes: Record<"secrets" | "fetch" | "comments", string>; link: string; made: string };
    tools: Item & { links: More[] };
  };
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
    text: ["Nobody copies findings into a document. Those that passed review are in the report already, next to the summary and scope your team writes. Deliver it, and that version is frozen, numbered and made into a PDF, or a Word file for whoever has to go on writing in it.", "Set your colours, fonts and logo, or write the whole layout as code."],
  },
  around: {
    title: "Every test comes with questions",
    text: "Somebody asks before it, somebody during it, and somebody long after. Choose a question to see where the answer is.",
    link: "Everything it can do",
    asked: [
      {
        who: "The product team",
        ask: "Can you test our new app in March?",
        answer: "They ask on the page of their system, and say what is new and what worries them. You see who has time, and plan the test from what they wrote.",
        more: { label: "Asking for a test", to: "/features/asking" },
        picture: { name: "asking", alt: "Three tests that people have asked for. The one from Maria Haugen is open: what worries her, when she needs it, and that five findings from last time are still open", focus: "80% top" },
      },
      {
        who: "The testers",
        ask: "What do we do with all these scan results?",
        answer: "They wait in triage, next to what your AI agents found. Repeats are put together, and nothing becomes a finding before a person has accepted it.",
        more: { label: "Scanners and AI agents", to: "/features/agents" },
        picture: { name: "triage", alt: "Triage: results from AI agents and scanners, one marked as a repeat of a finding that is there already", focus: "60% top" },
      },
      {
        who: "A colleague",
        ask: "Can you read this before it goes out?",
        answer: "Open the finding and write in it at the same time. Comments stay with the words they are about, and nothing gets into the report before somebody else has read it.",
        more: { label: "Writing findings", to: "/features/findings" },
        picture: { name: "together", alt: "A finding that two people write in at the same time, with the other one's cursor in the text", focus: "30% top" },
      },
      {
        who: "The security lead",
        ask: "How far could somebody get?",
        answer: "An attack path puts the findings in the order somebody would use them, and says what each step gives. Two medium ones can be one very bad day.",
        more: { label: "Attack paths", to: "/features/findings#paths" },
        picture: { name: "paths", alt: "An attack path in three steps, from an unpaid order to money in the bank, with the findings it uses", focus: "30% top" },
      },
      {
        who: "The customer",
        ask: "Can our auditor have the report?",
        answer: "Send a link that opens this one report, with a password and a last day. You see when it is downloaded, and can end it whenever you want.",
        more: { label: "Keeping reports safe", to: "/features/report-security" },
        picture: { name: "share", alt: "A link to a delivered report, made for one person: its address, its password and when it ends", focus: "center top" },
      },
      {
        who: "Management",
        ask: "When is it fixed?",
        answer: "Whoever owns the system sees its findings and when each is due, and asks for a retest when the fix is out. A finding is closed when a tester has tried it again.",
        more: { label: "Fixes and retests", to: "/features/retests" },
        picture: { name: "owner", alt: "A system owner's home: open findings with deadlines, their systems and the latest activity", focus: "35% top" },
      },
      {
        who: "Another customer",
        ask: "Who else can see our findings?",
        answer: "Your team and their own people. Each customer is behind a wall that the server keeps, and can't even tell that there are others.",
        more: { label: "Testing for customers", to: "/features/customers" },
        picture: { name: "customers", alt: "The page of one customer: its engagements, open findings by severity, its systems and who works there", focus: "left top" },
      },
      {
        who: "The board",
        ask: "Are we getting better?",
        answer: "See the open risk of each system, which deadlines were kept and how long fixes take, over all your tests. Every table can be saved as CSV.",
        more: { label: "The numbers", to: "/features/planning#numbers" },
        picture: { name: "insights", alt: "Insights: open findings by severity, the systems with the most risk, and engagements by status", focus: "left top" },
      },
    ],
  },
  log: {
    title: "“Was that you?”",
    text: "An alarm goes off at the customer, and they call. The activity log knows what your people and agents ran, against what, when and from which address. So you can answer while they are still on the phone.",
    link: "How the activity log works",
    said: "“Something hit our meter API at {time}, {zone}.”",
    at: "What time they say it was",
    zone: "Whose clock that is",
    zones: { oslo: "Oslo time", utc: "UTC" },
    track: "What the log has for 8 December, in Oslo time",
    answers: {
      yes: { title: "Yes, this looks like us", text: "Something in the log is about that address, within 15 minutes of it." },
      other: { title: "We were working then, but not on that address", text: "The log only has what somebody wrote down, so ask the team before you say no." },
      working: { title: "We were working then", text: "Compare it with what the customer saw." },
      maybe: { title: "Maybe", text: "Something that started before has no end in the log, so it may still have been going on." },
      nothing: { title: "Nothing in the log then", text: "The log only has what somebody wrote down, so ask the team before you say no." },
    },
  },
  plugins: {
    title: "Plugins for the tools you already use",
    text: "They come along, and each one stays off until you install it. Here are four of them at work.",
    link: "Look at all the plugins",
    seen: {
      bounty: { text: "Every report you handed in to HackerOne and Bugcrowd: whose turn it is, whether the hole is still there, and what it paid.", alt: "The Bug bounty page: what waits for the hunter, and every report with where it stands and what it paid" },
      attack: { text: "Put techniques on the findings, and the overview is in the report.", alt: "A page of a report: the tactics of MITRE ATT&CK, their techniques and how many findings are behind each" },
      jira: { text: "One press makes a ticket, and its status shows beside the finding. When the ticket is done, a retest is asked for.", alt: "A finding with its Jira ticket: the key, the status and who has it" },
      scanners: { text: "A tool nobody has heard of? If it can save a CSV file, show one to the plugin once. After that its files are imported like any other scan.", alt: "The columns of a CSV file are matched with the parts of a finding, and beside it are the findings that come out" },
    },
    all: "All of them",
    may: {
      title: "You decide what each one may do",
      text: "This is what you see before a plugin is installed. It gets what is on the list and nothing more.",
      alt: "Before a plugin is installed: what it does, what it may read and change, what AI agents may use it for, and which address it may reach",
      points: [
        { title: "It runs shut in", text: "No files, no network and no database. When it has to call something, the app does it, and only at the addresses you allowed." },
        { title: "New versions are signed", text: "They come when they are ready, also between two versions of the app, and nothing changes before you say yes." },
      ],
      link: "How plugins are kept in check",
    },
    write: {
      title: "Anyone can write one",
      text: "This function sends a finding to an address of yours. It is from the plugin Example, as it is in the source code.",
      notes: {
        secrets: "A plugin can sign in with your token. It never gets to see it.",
        fetch: "Only to addresses you allowed when you installed it.",
        comments: "Works because it asked to comment on findings, and you said yes.",
      },
      link: "The guide to writing plugins",
      made: "Or have it made for you",
    },
    tools: {
      title: "Or use your own tools",
      text: "There is a command line tool for your terminal and your pipelines, and libraries for Python and Go. Everything else reaches the same findings over a REST API or MCP, and signed webhooks tell your systems what happened.",
      links: [{ label: "The command line, Python and Go", to: "/features/your-own-tools" }, { label: "Webhooks", to: "/docs/webhooks" }],
    },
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
  asked: "Good to know first",
  questions: [
    { ask: "What does a pentest reporting tool do?", answer: `It keeps the findings of a penetration test and everything around them: scope, evidence, severity, review and the report. ${SITE.name} also follows each finding after the report, until somebody has tested the fix.` },
    { ask: "Is it really open source?", answer: `Yes. Everything on this website is free software under ${SITE.licence.name}. If you change it and let others use it over a network, they have a right to your changes. The plugin kit is under the MIT licence, so a plugin can have any licence you like.` },
    { ask: "Do we have to use AI?", answer: "No. The assistant and the agents are off until you set them up. The assistant uses your own account at Anthropic, OpenAI or Azure, shows every change before it is saved, and can be kept away from single engagements, and from classifications you choose." },
    { ask: "We test for customers. Can they sign in?", answer: "Yes. Each customer has systems, engagements and people of its own, with a wall around them. Its people see what you delivered to them, follow the fixes and ask for retests. They never see that you have other customers.", more: { label: "Testing for customers", to: "/features/customers" } },
    { ask: "Can consultants we hire use it?", answer: "Yes. They get an account that opens only the engagements they are on. What they write goes through the same review as everything else, and it stays with you when they leave." },
    { ask: "Can we bring what we already have?", answer: "Findings and templates come along from SysReptor and Ghostwriter, and from Markdown files. You see everything before it is saved.", more: { label: "How moving works", to: "/docs/importing" } },
    { ask: "Which languages is it in?", answer: "Reports are in English or Norwegian, headings and dates included. The app is in English, and signing in, the menu, the home page and emails are in Norwegian too. The texts are in files of their own, so you can add your language without being a programmer.", more: { label: "How to translate it", to: "/docs/translating" } },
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
    text: ["Ingen kopierer funn inn i et dokument. De som er kvalitetssikret, står allerede i rapporten, sammen med sammendraget og omfanget teamet skriver. Lever den, og den versjonen låses, får et nummer og blir til en PDF, eller en Word-fil til den som skal skrive videre i den.", "Velg farger, skrifter og logo, eller skriv hele oppsettet som kode."],
  },
  around: {
    title: "Det følger alltid spørsmål med en test",
    text: "Noen spør før den, noen underveis og noen lenge etterpå. Velg et spørsmål og se hvor svaret er.",
    link: "Alt det kan gjøre",
    asked: [
      {
        who: "Produktteamet",
        ask: "Kan dere teste den nye appen i mars?",
        answer: "De spør på siden til systemet sitt, og skriver hva som er nytt og hva de er redde for. Du ser hvem som har tid, og planlegger testen ut fra det de skrev.",
        more: { label: "Å be om en test", to: "/features/asking" },
        picture: { name: "asking", alt: "Tre tester folk har bedt om. Den fra Maria Haugen er åpen: hva hun er redd for, når hun trenger testen, og at fem funn fra forrige gang fortsatt er åpne", focus: "80% top" },
      },
      {
        who: "Testerne",
        ask: "Hva gjør vi med alle skanneresultatene?",
        answer: "De venter i triagen, ved siden av det AI-agentene fant. Like resultater slås sammen, og ingenting blir et funn før et menneske har godtatt det.",
        more: { label: "Skannere og AI-agenter", to: "/features/agents" },
        picture: { name: "triage", alt: "Triagen: resultater fra AI-agenter og skannere, der ett er merket som likt et funn som finnes fra før", focus: "60% top" },
      },
      {
        who: "En kollega",
        ask: "Kan du lese dette før det går ut?",
        answer: "Åpne funnet og skriv i det samtidig. Kommentarene blir ved ordene de handler om, og ingenting kommer i rapporten før en annen har lest det.",
        more: { label: "Å skrive funn", to: "/features/findings" },
        picture: { name: "together", alt: "Et funn to personer skriver i samtidig, med den andres markør i teksten", focus: "30% top" },
      },
      {
        who: "Sikkerhetslederen",
        ask: "Hvor langt kunne noen ha kommet?",
        answer: "En angrepsvei setter funnene i den rekkefølgen noen ville brukt dem, og sier hva hvert steg gir. To middels funn kan bli én veldig dårlig dag.",
        more: { label: "Angrepsveier", to: "/features/findings#paths" },
        picture: { name: "paths", alt: "En angrepsvei i tre steg, fra en ubetalt ordre til penger på konto, med funnene den bruker", focus: "30% top" },
      },
      {
        who: "Kunden",
        ask: "Kan revisoren vår få rapporten?",
        answer: "Send en lenke som åpner akkurat denne rapporten, med passord og en siste dato. Du ser når den blir lastet ned, og kan stenge den når du vil.",
        more: { label: "Trygge rapporter", to: "/features/report-security" },
        picture: { name: "share", alt: "En lenke til en levert rapport, laget til én person: adressen, passordet og når den slutter å virke", focus: "center top" },
      },
      {
        who: "Ledelsen",
        ask: "Når er det fikset?",
        answer: "Den som eier systemet, ser funnene og fristene, og ber om en ny test når rettingen er ute. Et funn lukkes når en tester har prøvd igjen.",
        more: { label: "Retting og nye tester", to: "/features/retests" },
        picture: { name: "owner-nb", alt: "Hjemmesiden til en systemeier: åpne funn med frister, systemene og det siste som har skjedd", focus: "35% top" },
      },
      {
        who: "En annen kunde",
        ask: "Hvem andre kan se funnene våre?",
        answer: "Teamet ditt og deres egne folk. Hver kunde er bak en vegg som serveren passer på, og kan ikke engang se at det finnes andre.",
        more: { label: "Testing for kunder", to: "/features/customers" },
        picture: { name: "customers", alt: "Siden til en kunde: oppdragene, åpne funn etter alvorlighet, systemene og hvem som jobber der", focus: "left top" },
      },
      {
        who: "Styret",
        ask: "Blir vi bedre?",
        answer: "Se åpen risiko i hvert system, hvilke frister som ble holdt og hvor lang tid rettinger tar, på tvers av alle testene. Hver tabell kan lagres som CSV.",
        more: { label: "Tallene", to: "/features/planning#numbers" },
        picture: { name: "insights", alt: "Innsikt: åpne funn etter alvorlighet, systemene med mest risiko og oppdrag etter status", focus: "left top" },
      },
    ],
  },
  log: {
    title: "«Var det dere?»",
    text: "Alarmen går hos kunden, og de ringer. Aktivitetsloggen vet hva folkene og agentene dine kjørte, mot hva, når og fra hvilken adresse. Da kan du svare mens de fortsatt er på tråden.",
    link: "Slik virker aktivitetsloggen",
    said: "«Noe traff måler-API-et vårt klokka {time}, {zone}.»",
    at: "Når de sier det var",
    zone: "Hvilken klokke det er",
    zones: { oslo: "norsk tid", utc: "UTC" },
    track: "Det loggen har for 8. desember, i norsk tid",
    answers: {
      yes: { title: "Ja, dette ser ut som oss", text: "Noe i loggen handler om den adressen, innenfor et kvarter." },
      other: { title: "Vi jobbet da, men ikke mot den adressen", text: "Loggen har bare det noen har skrevet ned, så spør teamet før du sier nei." },
      working: { title: "Vi jobbet da", text: "Sammenlign med det kunden så." },
      maybe: { title: "Kanskje", text: "Noe som begynte tidligere, har ingen slutt i loggen, så det kan ha pågått fortsatt." },
      nothing: { title: "Ingenting i loggen da", text: "Loggen har bare det noen har skrevet ned, så spør teamet før du sier nei." },
    },
  },
  plugins: {
    title: "Plugins til verktøyene du alt bruker",
    text: "De følger med, og hver av dem er av til du installerer den. Her er fire av dem i arbeid.",
    link: "Se alle pluginene",
    seen: {
      bounty: { text: "Alle rapportene du har levert til HackerOne og Bugcrowd: hvem sin tur det er, om hullet fortsatt er der, og hva det ga.", alt: "Bug bounty-siden: det som venter på deg, og alle rapportene med hvor de står og hva de ga" },
      attack: { text: "Sett teknikker på funnene, så er oversikten i rapporten.", alt: "En side i en rapport: taktikkene i MITRE ATT&CK, teknikkene og hvor mange funn som står bak hver" },
      jira: { text: "Ett trykk lager en sak, og statusen står ved siden av funnet. Når saken er ferdig, bes det om en ny test.", alt: "Et funn med Jira-saken sin: nummeret, statusen og hvem som har den" },
      scanners: { text: "Et verktøy ingen har hørt om? Kan det lagre en CSV-fil, viser du pluginen en av dem én gang. Etterpå importeres filene som alle andre skann.", alt: "Kolonnene i en CSV-fil kobles til delene av et funn, og ved siden av står funnene som kommer ut" },
    },
    all: "Alle sammen",
    may: {
      title: "Du bestemmer hva hver av dem får gjøre",
      text: "Dette ser du før en plugin installeres. Den får det som står på lista, og ikke noe mer.",
      alt: "Før en plugin installeres: hva den gjør, hva den får lese og endre, hva AI-agenter får bruke den til, og hvilken adresse den når",
      points: [
        { title: "Den kjører innestengt", text: "Ingen filer, ikke noe nett og ingen database. Må den hente noe, gjør appen det for den, og bare fra adresser du har tillatt." },
        { title: "Nye versjoner er signert", text: "De kommer når de er klare, også mellom to versjoner av appen, og ingenting endres før du sier ja." },
      ],
      link: "Slik holdes plugins i sjakk",
    },
    write: {
      title: "Alle kan lage en",
      text: "Denne funksjonen sender et funn til en adresse du velger. Den er fra pluginen Example, akkurat som i kildekoden.",
      notes: {
        secrets: "En plugin kan logge inn med tokenet ditt. Den får aldri se det.",
        fetch: "Bare til adresser du tillot da du installerte den.",
        comments: "Virker fordi den ba om å få kommentere funn, og du sa ja.",
      },
      link: "Guiden til å lage plugins",
      made: "Eller få den laget",
    },
    tools: {
      title: "Eller bruk dine egne verktøy",
      text: "Det finnes et kommandolinjeverktøy til terminalen og pipelinene dine, og biblioteker for Python og Go. Alt annet når de samme funnene over et REST-API eller MCP, og signerte webhooks forteller systemene dine hva som har skjedd.",
      links: [{ label: "Kommandolinjen, Python og Go", to: "/features/your-own-tools" }, { label: "Webhooks", to: "/docs/webhooks" }],
    },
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
  asked: "Greit å vite først",
  questions: [
    { ask: "Hva gjør et verktøy for pentestrapportering?", answer: `Det holder orden på funnene fra en penetrasjonstest og alt rundt dem: omfang, bevis, alvorlighet, kvalitetssikring og rapporten. ${SITE.name} følger også hvert funn etter rapporten, til noen har testet rettingen.` },
    { ask: "Er det virkelig åpen kildekode?", answer: `Ja. Alt på dette nettstedet er fri programvare under ${SITE.licence.name}. Endrer du det og lar andre bruke det over et nettverk, har de rett til å få endringene dine. Verktøyene for å lage plugins har MIT-lisens, så en plugin kan ha den lisensen du vil.` },
    { ask: "Må vi bruke AI?", answer: "Nei. Assistenten og agentene er av til dere setter dem opp. Assistenten bruker deres egen konto hos Anthropic, OpenAI eller Azure, viser hver endring før den lagres, og kan holdes unna enkelte oppdrag og graderinger dere velger." },
    { ask: "Vi tester for kunder. Kan de logge inn?", answer: "Ja. Hver kunde har sine egne systemer, oppdrag og folk, med en vegg rundt. Folkene der ser det dere har levert til dem, følger opp rettingene og ber om nye tester. De ser aldri at dere har andre kunder.", more: { label: "Testing for kunder", to: "/features/customers" } },
    { ask: "Kan innleide konsulenter bruke det?", answer: "Ja. De får en konto som bare åpner oppdragene de er med på. Det de skriver, kvalitetssikres som alt annet, og blir hos dere når de drar." },
    { ask: "Kan vi ta med det vi har fra før?", answer: "Funn og maler kan flyttes fra SysReptor og Ghostwriter, og fra Markdown-filer. Dere ser alt før det lagres.", more: { label: "Slik flytter dere", to: "/docs/importing" } },
    { ask: "Er selve programmet på norsk?", answer: "Delvis. Pålogging, menyen, hjemmesiden, din egen konto og e-postene er på norsk, og resten er på engelsk. Rapportene kan være på norsk hele veien, og AI-assistenten skriver og oversetter norsk. Stavekontrollen på serveren kan ikke norsk, så norske tekster bruker den i nettleseren.", more: { label: "Bli med og oversett", to: "/docs/translating" } },
    { ask: "Er det klart for ordentlig arbeid?", answer: "Det er ungt, i versjon 0.1. Det har sikkerhetskopier, en trygg måte å oppdatere på og mange tester, men har ikke vært lenge i bruk. Prøv det på ett oppdrag først." },
  ],
  end: { title: "Prøv det på neste pentest", text: "Det tar noen minutter å starte, og det følger med eksempeldata å se seg rundt i.", why: `Hvorfor ${SITE.name}` },
};
