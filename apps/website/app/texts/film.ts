import type { SceneName } from "#film";

/** The chapters of the film in Norwegian. The English ones are in the film itself (apps/video/film/time.ts). */
export const FILM_IN_NORWEGIAN: Record<Exclude<SceneName, "nomore" | "ending">, [title: string, text: string]> = {
  pile: ["Slik det var før", "En rapport blir lagret med nytt navn åtte ganger på én kveld og natt, fra report.docx klokken 16:12 til report_ok_really_final_now.docx klokken 03:14. Så blir alle åtte merket og feid bort."],
  agent: ["En agent finner det", "En AI-agent prøver strømmåleren til en annen kunde. Fire forespørsler blir avvist. Den femte går gjennom, og slår av strømmen hjemme hos noen andre."],
  triage: ["Et menneske sjekker det", "Det agenten fant, venter i en kø. En tester leser det, helt ned til forespørselen og svaret som beviser det, og godtar det."],
  report: ["Teamet rapporterer det", "Aisha, Jonas og Ingrid skriver i det samme funnet samtidig, hver med navnet sitt ved markøren. Funnet står i rapporten, som kan lastes ned som PDF eller Word. Sider i sju temaer glir forbi."],
  owner: ["Eieren retter det", "Eieren av målerne sier fra at arbeidet er i gang, skriver hva som er endret, og ber om en ny test."],
  retest: ["En tester bekrefter det", "Testeren sender den samme forespørselen en gang til og noterer at det er rettet."],
  fixed: ["Rettingen holder", "Forespørselen som gikk gjennom, blir avvist nå."],
  recap: ["Prøv det selv", "De fem stegene en gang til, fra agenten til testeren. Slutt på report_final_FINAL.docx: det blir strøket over. Så navnet, og adressen til demoen."],
};
