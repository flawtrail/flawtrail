import { b, callout, cmp, code, doc, link, p, ul } from "./build";
import { defaultMeta, type DocNode, type DocumentMeta } from "./document";
import { roleIn, testTypeIn, reportSubtitle } from "./labels";
import type { ReportAttackPath, ReportData, ReportFinding, ReportSectionInput, SectionRole } from "./report";
import { scoreCvss, type CvssVersion } from "./security/cvss";
import { DEFAULT_SLA_DAYS, findingRef } from "./security/finding";
import { bySeverity, countBySeverity, severityFromScore, type Severity } from "./security/severity";

// Made-up reports of the sizes that a theme or a component has to be able to
// take: one without findings, an ordinary one, a long one and a very long one.
// Made by code from a fixed start, so the same size is the same report each
// time, and only the texts depend on the language.

export const SAMPLE_SIZES = [0, 5, 50, 200] as const;
export type SampleSize = (typeof SAMPLE_SIZES)[number];
/** A draft, one that was delivered, and the delivery after the retest. */
export const SAMPLE_STAGES = ["draft", "final", "retest"] as const;
export type SampleStage = (typeof SAMPLE_STAGES)[number];

/** English, and the same in Norwegian. Other languages get the English. */
type Two = [en: string, nb: string];

/** Where a weakness can be. No two are the same, so neither are the titles. */
const PLACES: { system: Two; host: string; path: string; things: Two }[] = [
  { system: ["Customer portal", "Kundeportalen"], host: "portal.mossgate.example", path: "/api/v3/invoices", things: ["invoices", "fakturaer"] },
  { system: ["Mobile API", "Mobil-API-et"], host: "mobile.mossgate.example", path: "/v2/cards", things: ["cards", "kort"] },
  { system: ["Partner API", "Partner-API-et"], host: "partner.mossgate.example", path: "/v1/settlements", things: ["settlements", "oppgjør"] },
  { system: ["Admin console", "Administrasjonsverktøyet"], host: "admin.mossgate.example", path: "/users", things: ["user accounts", "brukerkontoer"] },
  { system: ["Identity service", "Identitetstjenesten"], host: "login.mossgate.example", path: "/oauth/clients", things: ["client registrations", "klientregistreringer"] },
  { system: ["Document archive", "Dokumentarkivet"], host: "archive.mossgate.example", path: "/files", things: ["contracts", "kontrakter"] },
  { system: ["Booking service", "Bestillingstjenesten"], host: "booking.mossgate.example", path: "/api/orders", things: ["orders", "bestillinger"] },
  { system: ["Payment gateway", "Betalingsløsningen"], host: "pay.mossgate.example", path: "/v1/refunds", things: ["refunds", "tilbakebetalinger"] },
  { system: ["Data warehouse", "Datavarehuset"], host: "dw.int.mossgate.example", path: "/query", things: ["reports", "rapporter"] },
  { system: ["Support desk", "Kundestøtten"], host: "support.mossgate.example", path: "/tickets", things: ["support cases", "henvendelser"] },
  { system: ["Newsletter service", "Nyhetsbrevtjenesten"], host: "news.mossgate.example", path: "/subscribers", things: ["subscribers", "abonnenter"] },
  { system: ["Meter gateway", "Målerløsningen"], host: "meter.mossgate.example", path: "/readings", things: ["readings", "avlesninger"] },
  { system: ["Recruitment site", "Rekrutteringssiden"], host: "jobs.mossgate.example", path: "/applications", things: ["applications", "søknader"] },
  { system: ["Supplier portal", "Leverandørportalen"], host: "suppliers.mossgate.example", path: "/api/offers", things: ["offers", "tilbud"] },
  { system: ["Field service app", "Feltserviceappen"], host: "field.mossgate.example", path: "/v1/jobs", things: ["work orders", "arbeidsordrer"] },
  { system: ["Loyalty programme", "Kundeprogrammet"], host: "club.mossgate.example", path: "/members", things: ["memberships", "medlemskap"] },
  { system: ["Test environment", "Testmiljøet"], host: "test.mossgate.example", path: "/api/v3/profile", things: ["profiles", "profiler"] },
  { system: ["Build server", "Byggeserveren"], host: "ci.int.mossgate.example", path: "/job/release", things: ["build logs", "bygglogger"] },
  { system: ["Intranet", "Intranettet"], host: "intranet.int.mossgate.example", path: "/pages", things: ["pages", "sider"] },
  { system: ["Time registration", "Timeregistreringen"], host: "hours.int.mossgate.example", path: "/entries", things: ["time sheets", "timelister"] },
];
type Place = { system: string; host: string; path: string; things: string };

interface Weakness {
  /** Without one it is only an observation. */
  vector: string;
  /** When the testers rated it otherwise than its score does. */
  severity?: Severity;
  cwe: string;
  owasp: string;
  title: Two;
  description: Two;
  impact: Two;
  steps: Two;
  fix: Two[];
  request?: string;
  response?: string;
  output?: string;
  link?: string;
}
// {system}, {host}, {path} and {things} are of the place it was found.
const WEAKNESSES: Weakness[] = [
  {
    vector: "CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H", cwe: "89", owasp: "A03:2021",
    title: ["SQL injection in the search for {things} in {system}", "SQL-injeksjon i søket etter {things} i {system}"],
    description: ["The search field for {things} is put into the database query as it is. Anybody who can open the page can run queries of their own, without signing in.", "Søkefeltet for {things} settes rett inn i databasespørringen. Alle som kan åpne siden, kan kjøre egne spørringer uten å logge inn."],
    impact: ["The whole database can be read and changed, with {things}, password hashes and personal data of every customer.", "Hele databasen kan leses og endres, med {things}, passordhasher og personopplysninger om alle kunder."],
    steps: ["Open the search and add a condition that is always true. The answer holds all rows:", "Åpne søket og legg til en betingelse som alltid er sann. Svaret inneholder alle rader:"],
    fix: [["Use parameterised queries for everything that comes from outside.", "Bruk parameteriserte spørringer for alt som kommer utenfra."], ["Give the application a database account that only reaches the tables it needs.", "Gi applikasjonen en databasekonto som bare når tabellene den trenger."], ["Go through the logs for queries that came in this way.", "Gå gjennom loggene etter spørringer som kom inn på denne måten."]],
    request: "GET {path}?q=x%27%20OR%201%3D1-- HTTP/1.1\nHost: {host}\nAccept: application/json",
    response: 'HTTP/1.1 200 OK\nContent-Type: application/json\n\n{"total": 48213, "items": [{"id": 1, "email": "a.lind@example.com"}, …]}',
    link: "https://owasp.org/Top10/A03_2021-Injection/",
  },
  {
    vector: "CVSS:3.1/AV:N/AC:L/PR:L/UI:N/S:C/C:H/I:H/A:H", cwe: "434", owasp: "A04:2021",
    title: ["Files uploaded to {system} are run by the server", "Filer som lastes opp i {system}, kjøres av serveren"],
    description: ["The upload for {things} looks at the file name in the browser only. A script that is sent past that check is stored in a folder that the web server runs scripts from.", "Opplastingen av {things} kontrollerer filnavnet bare i nettleseren. Et skript som sendes utenom kontrollen, lagres i en mappe webserveren kjører skript fra."],
    impact: ["Any signed-in user can take over the server, and from there reach other systems on the same network.", "Enhver innlogget bruker kan ta over serveren og derfra nå andre systemer i samme nett."],
    steps: ["Upload a small script as an attachment and open its address:", "Last opp et lite skript som vedlegg, og åpne adressen til det:"],
    fix: [["Store uploads outside the web root, under names that the server makes.", "Lagre opplastinger utenfor webroten, med navn serveren lager selv."], ["Check the content of the file on the server, and allow only the types that are needed.", "Kontroller innholdet i filen på serveren, og tillat bare typene som trengs."]],
    output: "$ curl https://{host}/uploads/a.php?c=id\nuid=33(www-data) gid=33(www-data) groups=33(www-data)",
  },
  {
    vector: "CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H", cwe: "1392", owasp: "A07:2021",
    title: ["{system} still has the administrator password it came with", "{system} har fortsatt administratorpassordet det ble levert med"],
    description: ["The built-in administrator account has the password from the supplier's manual. The sign-in page can be reached from the internet.", "Den innebygde administratorkontoen har passordet fra leverandørens håndbok. Innloggingssiden er åpen fra internett."],
    impact: ["Whoever finds the page has full control over {system} and everything in it.", "Den som finner siden, har full kontroll over {system} og alt som ligger der."],
    steps: ["Open https://{host} and sign in as admin with the password from the manual.", "Åpne https://{host} og logg inn som admin med passordet fra håndboken."],
    fix: [["Change the password today, and look for sign-ins that nobody can explain.", "Bytt passordet i dag, og se etter innlogginger ingen kan forklare."], ["Close the administration pages to the internet.", "Steng administrasjonssidene mot internett."]],
  },
  {
    vector: "CVSS:3.1/AV:N/AC:L/PR:L/UI:N/S:U/C:H/I:H/A:N", cwe: "639", owasp: "A01:2021",
    title: ["Other customers' {things} can be read and changed in {system} by counting up the id", "Andre kunders {things} kan leses og endres i {system} ved å telle opp id-en"],
    description: ["The server checks that the caller is signed in, but not that what is asked for belongs to them. The ids are numbers in sequence.", "Serveren kontrollerer at brukeren er logget inn, men ikke at det som hentes, tilhører brukeren. Id-ene er løpende nummer."],
    impact: ["One signed-in customer can collect the {things} of everybody else in a few hours, and change them.", "Én innlogget kunde kan hente {things} for alle andre på noen timer, og endre dem."],
    steps: ["Sign in as test customer A and ask for the next number:", "Logg inn som testkunde A og be om neste nummer:"],
    fix: [["Look things up through the signed-in customer, never by id alone.", "Slå opp via den innloggede kunden, aldri bare med id-en."], ["Answer 404 for what belongs to others, so that ids can't be tried out.", "Svar 404 for det som tilhører andre, så id-er ikke kan prøves ut."], ["Add a test for every address that takes an id.", "Lag en test for hver adresse som tar imot en id."]],
    request: "GET {path}/88123412 HTTP/1.1\nHost: {host}\nAuthorization: Bearer <customer A>",
    response: 'HTTP/1.1 200 OK\nContent-Type: application/json\n\n{"id": 88123412, "customer": "B", "amount": "1249.00"}',
    link: "https://owasp.org/Top10/A01_2021-Broken_Access_Control/",
  },
  {
    vector: "CVSS:3.1/AV:N/AC:L/PR:L/UI:N/S:C/C:H/I:N/A:N", cwe: "918", owasp: "A10:2021",
    title: ["{system} fetches internal addresses for whoever asks", "{system} henter interne adresser for den som spør"],
    description: ["The import of {things} takes an address and fetches it from the server. Addresses on the internal network are not refused.", "Importen av {things} tar imot en adresse og henter den fra serveren. Adresser i det interne nettet blir ikke avvist."],
    impact: ["Services that are only meant for the inside can be read from the outside, among them the one that hands out the server's cloud credentials.", "Tjenester som bare er ment for innsiden, kan leses utenfra, blant dem den som deler ut serverens skylegitimasjon."],
    steps: ["Start an import with an internal address. What it answers is in the error message.", "Start en import med en intern adresse. Svaret står i feilmeldingen."],
    fix: [["Allow only the addresses that the import needs.", "Tillat bare adressene importen trenger."], ["Refuse private and link-local addresses after the name has been looked up, not before.", "Avvis private og lokale adresser etter at navnet er slått opp, ikke før."]],
    request: 'POST {path}/import HTTP/1.1\nHost: {host}\nContent-Type: application/json\n\n{"url": "http://169.254.169.254/latest/meta-data/"}',
    response: "HTTP/1.1 422 Unprocessable Content\n\nami-id\nhostname\niam/\ninstance-id",
  },
  {
    vector: "CVSS:4.0/AV:N/AC:L/AT:N/PR:L/UI:N/VC:N/VI:H/VA:N/SC:N/SI:N/SA:N", cwe: "915", owasp: "API3:2023",
    title: ["Users of {system} can make themselves administrators", "Brukere av {system} kan gjøre seg selv til administratorer"],
    description: ["When somebody saves their profile, the server stores every field that is sent, also the ones that the page doesn't show. One of them is the role.", "Når noen lagrer profilen sin, lagrer serveren alle felt som sendes, også dem siden ikke viser. Ett av dem er rollen."],
    impact: ["An ordinary user gets the rights of an administrator and can read and change all {things}.", "En vanlig bruker får rettighetene til en administrator og kan lese og endre alle {things}."],
    steps: ["Save the profile and add the field:", "Lagre profilen og legg til feltet:"],
    fix: [["List the fields that people can change themselves, and ignore all others.", "List opp feltene folk kan endre selv, og se bort fra alle andre."]],
    request: 'PATCH /me HTTP/1.1\nHost: {host}\nContent-Type: application/json\n\n{"displayName": "Test", "role": "admin"}',
    response: 'HTTP/1.1 200 OK\n\n{"displayName": "Test", "role": "admin"}',
  },
  {
    vector: "CVSS:3.1/AV:N/AC:L/PR:L/UI:N/S:U/C:H/I:N/A:N", severity: "high", cwe: "798", owasp: "A05:2021",
    title: ["The source code of {system} holds passwords that work", "Kildekoden til {system} inneholder passord som virker"],
    description: ["The repository can be read by everybody in the company, and an older version of a settings file has the password for the production database. It was removed later, but it is still in the history and still works.", "Kodelageret kan leses av alle i virksomheten, og en eldre versjon av en innstillingsfil har passordet til produksjonsdatabasen. Det ble fjernet senere, men ligger fortsatt i historikken og virker fortsatt."],
    impact: ["Everybody who has or gets access to the source code can read the {things} in production.", "Alle som har eller får tilgang til kildekoden, kan lese {things} i produksjon."],
    steps: ["Search the history of the repository for the word password, and connect with what is found.", "Søk etter ordet password i historikken til kodelageret, og koble til med det som finnes."],
    fix: [["Replace the password. Removing it from the history isn't enough.", "Bytt passordet. Det holder ikke å fjerne det fra historikken."], ["Keep passwords in a vault, and scan for them in every change.", "Oppbevar passord i et hvelv, og let etter dem i hver endring."]],
    output: '$ git log -p -S"password" -- config/settings.yml\n-  password: "winter-2024-••••••"\n+  password: ${DB_PASSWORD}',
  },
  {
    vector: "CVSS:3.1/AV:N/AC:H/PR:N/UI:R/S:U/C:H/I:H/A:N", cwe: "640", owasp: "A07:2021",
    title: ["Links for a new password in {system} never expire", "Lenker for nytt passord i {system} utløper aldri"],
    description: ["A link stays valid until it is used, also after the password has been changed another way or a newer link was asked for.", "En lenke er gyldig til den blir brukt, også etter at passordet er endret på en annen måte eller en nyere lenke er bestilt."],
    impact: ["An email that is forwarded or found in an archive gives access to the account weeks later.", "En e-post som blir videresendt eller funnet i et arkiv, gir tilgang til kontoen flere uker senere."],
    steps: ["Ask for a link, wait 30 days, change the password in the profile, and open the old link.", "Bestill en lenke, vent 30 dager, endre passordet i profilen, og åpne den gamle lenken."],
    fix: [["Let links expire after 30 minutes, when they are used, and when the password changes.", "La lenker utløpe etter 30 minutter, når de blir brukt, og når passordet endres."]],
  },
  {
    vector: "CVSS:3.1/AV:N/AC:L/PR:L/UI:R/S:C/C:L/I:L/A:N", cwe: "79", owasp: "A03:2021",
    title: ["Text that others wrote in {system} runs as code in the browser", "Tekst andre har skrevet i {system}, kjøres som kode i nettleseren"],
    description: ["Comments on {things} are shown without escaping. A script in a comment runs for everybody who opens the page.", "Kommentarer på {things} vises uten å bli kodet. Et skript i en kommentar kjøres hos alle som åpner siden."],
    impact: ["The script acts as the person who opened the page: it can read what they see and send forms in their name.", "Skriptet opptrer som den som åpnet siden: Det kan lese det personen ser, og sende skjemaer i vedkommendes navn."],
    steps: ["Write this as a comment, save it, and open the page as somebody else:", "Skriv dette som en kommentar, lagre, og åpne siden som en annen bruker:"],
    fix: [["Escape text where it is written into the page.", "Kod teksten der den skrives inn i siden."], ["Add a Content-Security-Policy that doesn't allow inline scripts.", "Legg til en Content-Security-Policy som ikke tillater skript i siden."]],
    output: '<img src=x onerror="fetch(`/me`).then(r => r.text()).then(alert)">',
  },
  {
    vector: "CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:L/I:N/A:N", cwe: "307", owasp: "A07:2021",
    title: ["{system} lets anybody guess passwords without a limit", "{system} lar hvem som helst gjette passord uten grense"],
    description: ["10 000 attempts for one account from one address were answered as fast as the first. Nothing was locked and nobody was told.", "10 000 forsøk på én konto fra én adresse ble besvart like raskt som det første. Ingenting ble låst, og ingen ble varslet."],
    impact: ["Accounts with a common or a leaked password can be taken over.", "Kontoer med et vanlig eller lekket passord kan bli tatt over."],
    steps: ["Send a list of common passwords for a test account, and look at the answers.", "Send en liste med vanlige passord for en testkonto, og se på svarene."],
    fix: [["Slow down after a few attempts, for each account and for each address.", "Senk farten etter noen få forsøk, per konto og per adresse."], ["Offer a second step at sign-in.", "Tilby et ekstra trinn ved innlogging."]],
    output: "attempts   10 000\nanswered   10 000\nblocked         0\ntime     4 min 12 s",
  },
  {
    vector: "CVSS:3.1/AV:A/AC:H/PR:N/UI:N/S:U/C:H/I:N/A:N", cwe: "300", owasp: "",
    title: ["Traffic to {system} can be passed on without anybody noticing", "Trafikk til {system} kan sendes videre uten at noen merker det"],
    description: ["The servers don't ask for signed messages. Somebody on the same network can pass a sign-in on to another server and act as the person who signed in.", "Serverne krever ikke signerte meldinger. En som er i samme nett, kan sende en innlogging videre til en annen server og opptre som den som logget inn."],
    impact: ["With a place on the internal network, {things} can be read as somebody else.", "Med en plass i det interne nettet kan {things} leses som en annen person."],
    steps: ["Start the relay, wait for a sign-in, and list the shares of the other server.", "Start videresendingen, vent på en innlogging, og list opp de delte mappene på den andre serveren."],
    fix: [["Require signing on all servers and clients.", "Krev signering på alle servere og klienter."]],
    output: "[*] SMB signing: not required\n[*] Authenticating against smb://10.20.4.17 as MOSSGATE/svc-backup SUCCEED",
  },
  {
    vector: "CVSS:3.1/AV:N/AC:H/PR:N/UI:N/S:U/C:L/I:N/A:N", cwe: "327", owasp: "A02:2021",
    title: ["{system} accepts old and weak encryption", "{system} godtar gammel og svak kryptering"],
    description: ["The server still speaks TLS 1.0 and 1.1, with ciphers that are no longer considered safe.", "Serveren snakker fortsatt TLS 1.0 og 1.1, med algoritmer som ikke lenger regnes som trygge."],
    impact: ["Somebody who can listen in for a long time may be able to read parts of the traffic.", "En som kan lytte lenge, kan i noen tilfeller lese deler av trafikken."],
    steps: ["Connect with an old version and look at what the server chooses.", "Koble til med en gammel versjon, og se hva serveren velger."],
    fix: [["Turn off everything older than TLS 1.2.", "Slå av alt som er eldre enn TLS 1.2."]],
    output: "$ openssl s_client -connect {host}:443 -tls1\nProtocol  : TLSv1\nCipher    : ECDHE-RSA-AES128-SHA",
  },
  {
    vector: "CVSS:3.1/AV:N/AC:H/PR:N/UI:R/S:U/C:N/I:L/A:N", cwe: "1275", owasp: "A05:2021",
    title: ["The session cookie of {system} has no SameSite attribute", "Øktkapselen til {system} mangler SameSite"],
    description: ["The cookie is Secure and HttpOnly, but older browsers send it along with requests from other sites.", "Kapselen er Secure og HttpOnly, men eldre nettlesere sender den med forespørsler fra andre nettsteder."],
    impact: ["Makes other weaknesses that depend on requests from another site more serious.", "Gjør andre svakheter som bygger på forespørsler fra andre nettsteder, mer alvorlige."],
    steps: ["Sign in and look at the Set-Cookie header.", "Logg inn og se på Set-Cookie-hodet."],
    fix: [["Set SameSite=Lax on the cookie.", "Sett SameSite=Lax på kapselen."]],
  },
  {
    vector: "CVSS:3.1/AV:N/AC:H/PR:L/UI:N/S:U/C:L/I:N/A:N", cwe: "209", owasp: "A05:2021",
    title: ["Error messages in {system} tell how it is built inside", "Feilmeldinger i {system} forteller hvordan løsningen er bygget"],
    description: ["A malformed request is answered with a stack trace that has file paths, versions and the name of the database.", "En feilformet forespørsel blir besvart med et kallspor som viser filstier, versjoner og navnet på databasen."],
    impact: ["Saves an attacker time. Nothing can be read or changed with it alone.", "Sparer en angriper for tid. Ingenting kan leses eller endres med dette alene."],
    steps: ["Send a letter where a number is expected.", "Send en bokstav der det ventes et tall."],
    fix: [["Show a general message with a number to look up, and keep the details in the log.", "Vis en generell melding med et nummer å slå opp, og behold detaljene i loggen."]],
    output: "NumberFormatException: For input string: \"x\"\n    at no.mossgate.api.Lookup.byId(Lookup.java:88)\n    at org.postgresql.Driver 42.2.5",
  },
  {
    vector: "", cwe: "778", owasp: "A09:2021",
    title: ["Nobody was alerted while {system} was tested", "Ingen ble varslet mens {system} ble testet"],
    description: ["The test made thousands of errors in a short time. They are in the logs, but nothing raised an alarm.", "Testen ga tusenvis av feil på kort tid. De ligger i loggene, men ingenting utløste en alarm."],
    impact: ["", ""],
    steps: ["", ""],
    fix: [["Decide what is unusual for {system}, and send an alert when it happens.", "Avgjør hva som er uvanlig for {system}, og send et varsel når det skjer."]],
  },
  {
    vector: "", cwe: "", owasp: "A05:2021",
    title: ["{system} could ask the browser for more protection", "{system} kan be nettleseren om mer beskyttelse"],
    description: ["The answers have no Content-Security-Policy, Referrer-Policy or Permissions-Policy.", "Svarene mangler Content-Security-Policy, Referrer-Policy og Permissions-Policy."],
    impact: ["", ""],
    steps: ["", ""],
    fix: [["Add the three headers, and begin with a policy that only reports.", "Legg til de tre hodene, og begynn med regler som bare rapporterer."]],
  },
];

/** How many of each, most severe first. */
const MIX: Record<SampleSize, [critical: number, high: number, medium: number, low: number, info: number]> = { 0: [0, 0, 0, 0, 0], 5: [1, 1, 1, 1, 1], 50: [3, 11, 17, 13, 6], 200: [8, 42, 70, 55, 25] };

/** Numbers between 0 and 1 that look random and are the same each time. */
function dice(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function shuffled<T>(list: T[], next: () => number): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

const scored = WEAKNESSES.map((w) => {
  const cvss = scoreCvss(w.vector);
  return { ...w, cvss: cvss && { version: (w.vector.startsWith("CVSS:4.0/") ? "4.0" : "3.1") as CvssVersion, vector: w.vector, score: cvss.score }, severity: w.severity ?? severityFromScore(cvss?.score ?? 0)! };
});

const TESTERS = ["Kari Nordmann", "Jonas Berg", "Aisha Rahman"];

/** A made-up report with this many findings, most severe first. The same each time. */
export function sampleReportWith(count: SampleSize, lang = "en"): ReportData {
  const say = (two: Two) => two[lang === "nb" ? 1 : 0];
  const next = dice(20_261 + count);
  const places = PLACES.map((x): Place => ({ system: say(x.system), host: x.host, path: x.path, things: say(x.things) }));

  const picked = (["critical", "high", "medium", "low", "info"] as const).flatMap((severity, i) => {
    const all = scored.filter((w) => w.severity === severity).flatMap((w) => places.map((place) => ({ w, place })));
    // An ordinary report is about few systems, and its first findings are the ones people know.
    return (count === 5 ? all : shuffled(all, next)).slice(0, MIX[count][i]);
  });
  // The more there are, the more seldom they were found in order of how serious they are.
  const numbers = count > 5 ? shuffled(picked.map((_, i) => i + 1), next) : picked.map((_, i) => i + 1);

  const findings = picked.map(({ w, place }, i): ReportFinding => {
    const fill = (two: Two) => {
      const text = say(two).replace(/\{(system|host|path|things)\}/g, (_, k: keyof Place) => place[k]);
      return text.charAt(0).toUpperCase() + text.slice(1);
    };
    const raw = (text = "") => text.replace(/\{(host|path)\}/g, (_, k: "host" | "path") => place[k]);
    const written = (two: Two, ...more: DocNode[]) => (say(two) ? doc(p(fill(two)), ...more) : null);
    // Now and then one that was found on many machines.
    const hosts = next() < 0.06 ? 14 : 1 + Math.floor(next() * 3);
    const affected = hosts > 3 ? Array.from({ length: hosts }, (_, n) => `10.20.${4 + (n % 3)}.${17 + n * 9}`) : [`https://${place.host}${place.path}`, `https://${place.host}/login`, `https://test-${place.host}${place.path}`].slice(0, hosts);
    const n = numbers[i]!;
    return {
      id: `sample-${n}`,
      ref: findingRef(n),
      number: n,
      title: fill(w.title),
      severity: w.severity,
      cvss: w.cvss,
      cwe: w.cwe,
      owasp: w.owasp,
      system: place.system,
      affected,
      description: written(w.description),
      impact: written(w.impact),
      steps: written(w.steps, ...(w.request ? [code("http", raw(w.request))] : [])),
      recommendation: doc(ul(...w.fix.map(fill))),
      references: w.link ? [w.link] : [],
      evidence: w.request
        ? [{ id: `sample-${n}-e`, kind: "http", caption: say(["The request and what the server answered", "Forespørselen og svaret fra serveren"]), assetId: null, request: raw(w.request), response: raw(w.response), body: "" }]
        : w.output
          ? [{ id: `sample-${n}-e`, kind: "text", caption: say(["What the tool said", "Det verktøyet svarte"]), assetId: null, request: "", response: "", body: raw(w.output) }]
          : [],
      status: null,
      retest: null,
    };
  });
  findings.sort((a, z) => bySeverity(a, z) || a.number - z.number);

  const systems = [...new Set(findings.map((f) => f.system))];
  const tested = places.filter((x) => (count ? systems.includes(x.system) : x === places[0]));
  const path = attackPath(findings, say);
  return {
    engagement: {
      code: "PT-26-042",
      title: say(["Customer platform", "Kundeplattformen"]),
      type: testTypeIn(lang, "web_app"),
      startDate: "2026-11-02",
      endDate: count > 5 ? "2026-12-04" : "2026-11-13",
      vendor: "",
      lead: TESTERS[0]!,
      customer: "Mossgate",
    },
    team: TESTERS.map((name, i) => ({ name, role: roleIn(lang, i ? "tester" : "lead"), organisation: say(["Security team", "Sikkerhetsteamet"]) })),
    systems: tested.map((x, i) => ({ key: x.host.split(".")[0]!.toUpperCase(), name: x.system, criticality: (["high", "critical", "medium", "low"] as const)[i % 4]!, owner: ["Maria Haugen", "Erik Dahl", "Sofie Lien"][i % 3]! })),
    scope: [
      ...tested.map((x) => ({ kind: x.path.includes("/v") ? ("api" as const) : ("url" as const), value: `https://${x.host}`, notes: say(["Production, with two test accounts", "Produksjon, med to testkontoer"]), inScope: true, system: x.system })),
      { kind: "domain", value: "*.payments.example", notes: say(["Belongs to the payment provider", "Tilhører betalingsleverandøren"]), inScope: false, system: "" },
    ],
    findings,
    attackPaths: path ? [path] : [],
    sla: DEFAULT_SLA_DAYS,
    activity: {
      entries: count
        ? [
            { start: "2026-11-02T08:10:00Z", end: "2026-11-02T09:05:00Z", who: TESTERS[2]!, tool: "nmap", target: "portal.mossgate.example", source: "203.0.113.24", outcome: say(["443 only", "Bare 443"]), command: "nmap -sV -Pn portal.mossgate.example", tags: [] },
            { start: "2026-11-04T09:15:00Z", end: null, who: TESTERS[1]!, tool: "Burp Repeater", target: "https://portal.mossgate.example/api/v3/invoices", source: "203.0.113.25", outcome: say(["Invoices of others", "Andres fakturaer"]), command: "GET /api/v3/invoices/88123412 HTTP/1.1", tags: [] },
          ]
        : [],
      more: 0,
    },
  };
}

function attackPath(findings: ReportFinding[], say: (two: Two) => string): ReportAttackPath | null {
  const [first, second] = findings;
  if (!first || !second) return null;
  return {
    id: "sample-path",
    title: say(["From an open page to every customer's data", "Fra en åpen side til alle kunders data"]),
    severity: "critical",
    outcome: say(["Names, addresses and payments of all 48 213 customers", "Navn, adresser og betalinger for alle 48 213 kunder"]),
    steps: [
      { title: "", text: say(["No account was needed for this. It gave a list of the people who work with the system.", "Dette krevde ingen konto. Det ga en liste over dem som arbeider med systemet."]), findingId: first.id },
      { title: say(["Sign in as one of them", "Logg inn som en av dem"]), text: say(["Two of them had a password that had leaked elsewhere.", "To av dem hadde et passord som var lekket et annet sted."]), findingId: null },
      { title: "", text: say(["From that one account the rest could be fetched. No alarm went off.", "Fra den ene kontoen kunne resten hentes. Ingen alarm gikk."]), findingId: second.id },
    ],
  };
}

/** The same report after the retest: most is fixed, some isn't, and the risk of a few was accepted. */
export function retested(data: ReportData, lang = "en"): ReportData {
  const say = (two: Two) => two[lang === "nb" ? 1 : 0];
  const results = [
    { status: "resolved", result: "passed", note: ["The same steps no longer work.", "De samme stegene virker ikke lenger."] },
    { status: "resolved", result: "passed", note: ["Fixed as recommended, and there is a test for it now.", "Utbedret som anbefalt, og det finnes nå en test for det."] },
    { status: "in_progress", result: "failed", note: ["Fixed on the page, but the address behind it still answers.", "Utbedret på siden, men adressen bak svarer fortsatt."] },
    { status: "risk_accepted", result: null, note: ["", ""] },
  ] as const;
  return {
    ...data,
    findings: data.findings.map((f, i) => {
      const r = results[i % results.length]!;
      return { ...f, status: r.status, retest: r.result && { result: r.result, date: "2027-01-19", note: doc(p(say([...r.note]))), tester: TESTERS[i % TESTERS.length]! } };
    }),
  };
}

/** What is on the cover of such a report. */
export function sampleMetaOf(data: ReportData, { lang = "en", stage = "final" as SampleStage } = {}): DocumentMeta {
  return defaultMeta({
    title: data.engagement.title,
    subtitle: reportSubtitle("web_app", lang),
    reference: data.engagement.code,
    versionLabel: { draft: "0.9", final: "1.0", retest: "1.1" }[stage],
    author: data.team[0]?.organisation ?? "",
    customer: data.engagement.customer,
    date: stage === "retest" ? "2027-01-22" : "2026-12-11",
    label: "confidential",
    language: lang,
    status: stage === "draft" ? "draft" : "final",
  });
}

/** What was written for such a report, around the parts that are made from its data. */
export function sampleSectionsOf(data: ReportData, lang = "en"): ReportSectionInput[] {
  const say = (two: Two) => two[lang === "nb" ? 1 : 0];
  const n = countBySeverity(data.findings);
  const urgent = n.critical + n.high;
  const summary: Two = !data.findings.length
    ? ["The test found nothing that has to be fixed. The parts that were in scope are well protected, and attempts to get past the sign-in were stopped and logged.", "Testen avdekket ingenting som må utbedres. Delene som var innenfor omfanget, er godt beskyttet, og forsøk på å komme forbi innloggingen ble stoppet og logget."]
    : [`The customer platform needs work before it can be called safe. The test found ${data.findings.length} weaknesses, and ${urgent} of them should be fixed first.`, `Kundeplattformen trenger arbeid før den kan kalles trygg. Testen avdekket ${data.findings.length} svakheter, og ${urgent} av dem bør utbedres først.`];
  const role = (role: SectionRole | "", title: Two, content: DocNode): ReportSectionInput => ({ id: role || title[0], title: say(title), content, role });
  return [
    role("executive-summary", ["Executive summary", "Sammendrag"], doc(
      p(say(summary)),
      ...(data.findings.length ? [p(b(say(["The most serious one needs no account at all.", "Den mest alvorlige krever ingen konto."])), " ", say(["It should be fixed this week, and the logs should be checked for signs that somebody has used it.", "Den bør utbedres denne uken, og loggene bør gjennomgås for tegn på at noen har brukt den."]))] : []),
      cmp("severity-summary"),
      callout("info", say(["The testers had two ordinary customer accounts and no knowledge of the source code.", "Testerne hadde to vanlige kundekontoer og ingen kjennskap til kildekoden."])),
    )),
    role("scope", ["Scope and approach", "Omfang og fremgangsmåte"], doc(
      p(say(["The test followed the ", "Testen fulgte "]), link("OWASP Web Security Testing Guide", "https://owasp.org/www-project-web-security-testing-guide/"), say([" and was done against production.", " og ble utført mot produksjon."])),
      cmp("scope-table"),
    )),
    role("", ["Summary of findings", "Oversikt over funn"], doc(cmp("findings-table"))),
    role("", ["Attack paths", "Angrepsveier"], doc(cmp("attack-paths"))),
    role("findings", ["Findings", "Funn"], doc(cmp("finding-details"))),
    role("appendix", ["Severity ratings", "Alvorlighetsgrader"], doc(cmp("severity-scale"))),
  ];
}
