import type { SceneName } from "#film";

/** The chapters of the film in Norwegian. The English ones are in the film itself (apps/video/film/time.ts). */
export const FILM_IN_NORWEGIAN: Record<Exclude<SceneName, "nomore" | "ending">, [title: string, text: string]> = {
  pile: ["Slik det var før", "En rapport blir lagret med nytt navn åtte ganger på én kveld og natt, fra report.docx klokken 16:12 til report_ok_really_final_now.docx klokken 03:14. Så blir alle åtte merket og feid bort."],
  agent: ["En agent finner det", "En AI-agent prøver strømmåleren til en annen kunde. Fire forespørsler blir avvist. Den femte går gjennom, og slår av strømmen hjemme hos noen andre."],
  triage: ["Et menneske sjekker det", "Det agenten fant, venter i en kø. En tester leser det, helt ned til forespørselen og svaret som beviser det, og godtar det."],
  report: ["Teamet rapporterer det", "Aisha, Jonas og Ingrid skriver i det samme funnet samtidig, hver med navnet sitt ved markøren. Funnet står i rapporten, som kan lastes ned som PDF eller Word."],
  plugins: ["Det finnes en plugin for det", "Ikonene til sytten plugins kommer fram, blant dem Slack, GitHub og ServiceNow. Administratoren finner den for Jira, leser hva den får gjøre og hva AI-agenter får bruke den til, og installerer den."],
  tool: ["Agenter bruker dem også", "Agenten ber pluginen om en sak i Jira. Ingenting blir sendt før et menneske har lest det. Eieren av målerne sier ja, og saken SEC-142 står på funnet."],
  owner: ["Eieren retter det", "Eieren sier fra at arbeidet er i gang, skriver hva som er endret, og ber om en ny test."],
  retest: ["En tester bekrefter det", "Testeren sender den samme forespørselen en gang til og noterer at det er rettet."],
  fixed: ["Rettingen holder", "Forespørselen som gikk gjennom, blir avvist nå."],
  themes: ["I deres eget design", "Én rapport i alle de elleve temaene, delt ut som kort, raskere og raskere, til de står side om side. Slutt på report_final_FINAL.docx: det blir strøket over. Så navnet, og adressen til demoen."],
};
