export interface MissingText {
  heading: string;
  lead: string;
  home: string;
  /** The finding about the page that isn't there. */
  title: string;
  description: [string, string];
  impact: [string, string];
  steps: [string, string[]];
  evidence: string;
  /** What the answer has in it. */
  body: string;
  recommendation: [string, string];
  /** The words around the link to where one says so. */
  told: [string, string, string];
  remediation: string;
  status: Record<"open" | "accepted" | "fixed", string>;
  facts: [string, string][];
  retest: string;
  again: string;
  open: string;
  /** What each new try gives. With the last one the risk is accepted. */
  still: string[];
  same: (times: number) => string;
  here: string;
  silent: string;
}

export const MISSING_EN: MissingText = {
  heading: "You found a hole.",
  lead: "There is no page at this address. So we wrote it up, as we do with holes.",
  home: "To the front page",
  title: "A page is missing, and a visitor noticed first",
  description: ["Description", "The address leads nowhere. The page may have moved, or it was never there and somebody was hopeful."],
  impact: ["Impact", "One visitor, mildly disappointed. No data was lost, because there was none."],
  steps: ["Steps to reproduce", ["Open the address.", "See this page.", "Load it again, in case it was shy."]],
  evidence: "Evidence",
  body: "Nothing. We looked.",
  recommendation: ["Recommendation", "Start from the front page, or search for what you came for."],
  told: ["Did a link on this website send you here? Then ", "tell us", ", and it is a real finding."],
  remediation: "Remediation",
  status: { open: "Open", accepted: "Risk accepted", fixed: "Resolved" },
  facts: [["Found by", "You"], ["Being fixed by", "Nobody yet"], ["Due", "30 February"], ["Weakness", "Not CWE-404. That one is about something else."]],
  retest: "Retest",
  again: "Retest anyway",
  open: "Open the page",
  still: [
    "Still not here.",
    "Still not here. You are thorough, though.",
    "We looked under the fjord as well.",
    "Asked the server nicely. It said 404, just as nicely.",
    "Closed as a duplicate of the four above.",
    "Risk accepted. Somebody had to give up first.",
  ],
  same: (times) => `Same answer, ${times === 1 ? "once more" : `${times} times now`}.`,
  here: "It is here now. Somebody fixed it.",
  silent: "No answer at all. That is another finding.",
};

export const MISSING_NO: MissingText = {
  heading: "Du fant et hull.",
  lead: "Det er ingen side på denne adressen. Så vi skrev et funn om den, som vi pleier med hull.",
  home: "Til forsiden",
  title: "En side mangler, og en besøkende så det først",
  description: ["Beskrivelse", "Adressen fører ingen steder. Siden kan ha flyttet, eller så fantes den aldri, og noen var håpefull."],
  impact: ["Konsekvens", "Én besøkende, lett skuffet. Ingen data gikk tapt, for det var ingen der."],
  steps: ["Slik gjenskaper du det", ["Åpne adressen.", "Se denne siden.", "Last den inn på nytt, i tilfelle den var sjenert."]],
  evidence: "Bevis",
  body: "Ingenting. Vi har lett.",
  recommendation: ["Anbefaling", "Start fra forsiden, eller søk etter det du kom for."],
  told: ["Var det en lenke her på nettstedet som sendte deg hit? Da må du ", "si fra", ", så er det et ekte funn."],
  remediation: "Utbedring",
  status: { open: "Åpent", accepted: "Risiko akseptert", fixed: "Løst" },
  facts: [["Funnet av", "Deg"], ["Rettes av", "Ingen ennå"], ["Frist", "30. februar"], ["Svakhet", "Ikke CWE-404. Den handler om noe annet."]],
  retest: "Test på nytt",
  again: "Test på nytt likevel",
  open: "Åpne siden",
  still: [
    "Fortsatt ikke her.",
    "Fortsatt ikke her. Men grundig er du.",
    "Vi lette under fjorden også.",
    "Spurte serveren pent. Den svarte 404, like pent.",
    "Lukket som duplikat av de fire over.",
    "Risikoen er akseptert. Noen måtte gi seg først.",
  ],
  same: (times) => (times === 1 ? "Samme svar en gang til." : `Samme svar, ${times} ganger nå.`),
  here: "Nå er den her. Noen har rettet det.",
  silent: "Fikk ikke noe svar. Det er et annet funn.",
};
