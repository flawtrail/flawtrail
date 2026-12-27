<script setup lang="ts">
import { COMPANY, SITE } from "#about";

// The same as pages/privacy.vue, in Norwegian. What changes there, changes here.
const SECTIONS = [
  { id: "hvem", text: "Hvem som har ansvaret" },
  { id: "nettstedet", text: "Dette nettstedet" },
  { id: "bidrag", text: "Når du hjelper oss" },
  { id: "e-post", text: "Når du skriver til oss" },
  { id: "demo", text: "Den åpne demoen" },
  { id: "drift", text: "Installasjoner vi drifter" },
  { id: "egen", text: "Din egen installasjon" },
  { id: "rettigheter", text: "Det du kan be om" },
];

usePage({
  title: "Personvern: det vi vet om deg",
  description: `Hva dette nettstedet, den åpne demoen og e-post til oss lagrer om deg, hvor lenge, og hva du kan be om. Ingen informasjonskapsler, ingen sporing, og et ${SITE.name} på din egen server forteller oss ingenting.`,
  name: "Personvern",
});
</script>

<template>
  <PlainPage title="Det vi vet om deg" :sections="SECTIONS">
    <p>Veldig lite. Dette nettstedet setter ingen informasjonskapsler, har ingen kontoer og følger ikke etter noen. Her er resten.</p>

    <h2 id="hvem">Hvem som har ansvaret</h2>
    <p>{{ COMPANY.name }}, org.nr. {{ COMPANY.number }} MVA, {{ COMPANY.address || "Norge" }}. Skriv til <a :href="writeTo('Personvern')">{{ SITE.mail }}</a>, så svarer et menneske.</p>

    <h2 id="nettstedet">Dette nettstedet</h2>
    <ul>
      <li><strong>Nettleseren din husker</strong> om du valgte lyst eller mørkt. Det blir hos deg.</li>
      <li><strong>Serveren fører en logg</strong> over hva noen ba om, når, og fra hvilken IP-adresse. Vi bruker den til å finne feil og stoppe angrep, som er vår berettigede interesse, og den er borte etter 14 dager.</li>
      <li><strong>Cloudflare står foran</strong> og sender sidene videre, så de ser også IP-adressen din. Tror de at du er en robot, kan de sette en egen informasjonskapsel en kort stund.</li>
    </ul>
    <p>Det er ingen reklame, ingen statistikkverktøy, og ingen skrifter, filmer eller knapper fra andre selskaper på disse sidene.</p>

    <h2 id="bidrag">Når du hjelper oss</h2>
    <p>For å takke alle ved navn viser <NuxtLink to="/contributors">en egen side</NuxtLink> hvem som har sendt oss en endring, eller meldt fra om en feil som ble rettet: navnet ditt, brukernavnet og bildet ditt på GitHub, og hvor mye du har gjort. Alt det er åpent på GitHub, og det å takke deg er vår berettigede interesse. Vi har en egen kopi, så den som leser siden, spør ikke GitHub om noe, og vi kopierer ikke e-postadressen din.</p>
    <p>Er du <NuxtLink to="/sponsors">sponsor</NuxtLink> på GitHub og har valgt å være synlig der, står navnet, brukernavnet og bildet ditt på den siden også, og på bildet av den som vises sammen med koden på GitHub. GitHub tar seg av betalingen, og vi ser aldri kortet ditt. Gjør sponsingen privat på GitHub, så er du borte begge steder neste gang nettstedet blir laget.</p>
    <p>Vil du helst ikke stå der, så skriv til <a :href="writeTo('Bidragsytere')">{{ SITE.mail }}</a>, så tar vi deg bort.</p>

    <h2 id="e-post">Når du skriver til oss</h2>
    <p>Vi tar vare på brevet, navnet og adressen din så lenge vi trenger dem for å svare deg, og i to år etter det i tilfelle du kommer tilbake. Blir du kunde, krever loven at vi tar vare på fakturaer i fem år etter året de er fra.</p>
    <p>Vi gir ikke adressen din videre, og du havner ikke på noen e-postliste.</p>

    <h2 id="demo">Den åpne demoen</h2>
    <p>Demoen er én installasjon som alle deler, med oppdiktede bedrifter i. Du går inn uten navn, passord eller e-postadresse. Det du skriver der, kan alle andre lese, så <strong>ikke skriv noe ekte</strong>. Alt blir slettet hver natt.</p>
    <p>Demoen setter én informasjonskapsel, som holder deg logget inn til da. Den lagrer ikke IP-adressen din, men det gjør loggen på serveren, som for dette nettstedet.</p>

    <h2 id="drift">Installasjoner vi drifter</h2>
    <p>Bedriften som bruker en installasjon, bestemmer hva som er i den og hvem som får se det. Vi bare passer på den, slik bedriften ber oss om. Hvordan vi gjør det, står i <NuxtLink to="/data-processing">databehandleravtalen</NuxtLink>, som er på engelsk. Vil du vite hva en bedrift har lagret om deg, så spør bedriften, og vi hjelper dem med å finne det.</p>
    <p>Til selve avtalen har vi navn, e-postadresse og telefonnummer til dem vi snakker med der, og hvor mange testere det var hver måned. Det er det regningen lages av.</p>

    <h2 id="egen">Din egen installasjon</h2>
    <p>Kjører du {{ SITE.name }} selv, kommer ingenting i det til oss. Mens en administrator har innstillingene åpne, spør det GitHub om det finnes en nyere versjon. Det skjer som regel to ganger om dagen. Hver sjette time leser det også listen over plugins fra GitHub, for å se om noen av dem har en nyere versjon. Ingen av delene sier hvem som spør, hvilken versjon du kjører eller hvilke plugins du har, men GitHub ser IP-adressen spørsmålet kommer fra. Du kan slå av begge.</p>

    <h2 id="rettigheter">Det du kan be om</h2>
    <p>Du kan spørre oss hva vi har om deg, få en kopi, få det rettet eller slettet, og protestere mot hvordan vi bruker det. Skriv til <a :href="writeTo('Personvern')">{{ SITE.mail }}</a>. Du får svar innen en måned, som regel før.</p>
    <p>Mener du at vi gjør dette feil, kan du klage til <a href="https://www.datatilsynet.no/">Datatilsynet</a>.</p>
    <p class="text-muted">Sist endret 27. desember 2026.</p>
  </PlainPage>
</template>
