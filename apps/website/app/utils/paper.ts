import { SITE } from "../../site.ts";

/** The report themes shown on the front page, and in scripts/pictures.ts which draws them. */
export const PAPER_THEMES = [
  { key: "nordic", name: "Nordic", says: "Serif body, grotesk headings, fjord blue. The default.", norwegian: "Brødtekst med seriffer, groteske overskrifter, fjordblått. Den du får fra start.", cover: "minimal" },
  { key: "corporate", name: "Corporate", says: "All-sans, band cover, grid tables. Safe for any brand.", norwegian: "Uten seriffer, fargefelt på forsiden, tabeller med rutenett. Trygg for ethvert merke.", cover: "band" },
  { key: "editorial", name: "Editorial", says: "Typographic cover, display serif, generous margins.", norwegian: "Forside av skrift, store overskrifter med seriffer, luftige marger.", cover: "typographic" },
  { key: "technical", name: "Technical", says: "Plex family, numbered everything, striped tables.", norwegian: "Plex-familien, nummer på alt, stripete tabeller.", cover: "split" },
  { key: "assurance", name: "Assurance", says: "Its own layout, written as code: findings on the cover, rating blocks, a contact page.", norwegian: "Et helt eget oppsett, skrevet som kode: funnene på forsiden, felt for vurderingen, en side med kontakter.", cover: "minimal" },
  { key: "fathom", name: "Fathom", says: "A sea chart of the findings: the deeper, the more serious. Attack paths are drawn as courses, scores are put in words.", norwegian: "Et sjøkart over funnene: jo dypere, jo mer alvorlig. Angrepsveier tegnes som kurser, og poeng settes i ord.", cover: "minimal" },
  { key: "perimeter", name: "Perimeter", says: "For firms that test others: a floor plan with every finding as an open door, how you got in, and a statement the customer can show.", norwegian: "For firmaer som tester andre: en plantegning med hvert funn som en åpen dør, veien dere kom inn, og en erklæring kunden kan vise fram.", cover: "minimal" },
  { key: "stripes", name: "Stripes", says: "A stripe for each finding, as wide as it is serious. What is fixed is cut short, so the next report looks better than this one.", norwegian: "En stripe for hvert funn, så bred som det er alvorlig. Det som er rettet, kuttes av, så neste rapport ser bedre ut enn denne.", cover: "minimal" },
  { key: "monogram", name: "Monogram", says: "Your initial, as large as the page and cut off by it. Every section opens with its number the same way.", norwegian: "Forbokstaven deres, så stor som siden og kuttet av den. Hver del åpner med nummeret sitt på samme måte.", cover: "minimal" },
  { key: "mosaic", name: "Mosaic", says: "Your name in squares, and after it a dot for each finding, as large as it is serious. A ring is one that is fixed.", norwegian: "Navnet deres i ruter, og etter det en prikk for hvert funn, så stor som det er alvorlig. En ring er et som er rettet.", cover: "minimal" },
  { key: "flawtrail", name: SITE.name, says: "The product's own look: every finding is a dot on the logo's trail, red until somebody works on it and green when it is fixed.", norwegian: "Vårt eget uttrykk: hvert funn er en prikk på sporet i logoen, rød til noen jobber med det og grønn når det er rettet.", cover: "minimal" },
] as const;

/** The pages shown of each. `says` finds the page. */
export const SHEETS = [
  { key: "cover", name: "Cover", norwegian: "Forsiden" },
  { key: "finding", name: "A finding", norwegian: "Et funn", says: "Steps to reproduce" },
] as const;
/** Pages that only one of them has. `story` is the report they are from, if it isn't the sample. */
export const OWN_SHEETS = [
  { of: "flawtrail", key: "retested", says: "Every dot is a finding", story: "after-the-retest" },
  { of: "flawtrail", key: "far", says: "How far each finding has come", story: "after-the-retest" },
  { of: "flawtrail", key: "fixed", says: "Retested 3 December", story: "after-the-retest" },
  { of: "stripes", key: "retested", says: "Customer portal", story: "after-the-retest" },
  { of: "mosaic", key: "retested", says: "Customer portal", story: "after-the-retest" },
  { of: "fathom", key: "glance", says: "Fix these first" },
  { of: "perimeter", key: "way", says: "Close these doors first" },
  { of: "perimeter", key: "statement", says: "Statement about a security test" },
] as const;

/** A cover to choose a theme by, twice as large as it is shown. */
export const THUMB = { width: 160, height: 226 };
