<script setup lang="ts">
import { COMPANY, HELPERS, SITE } from "#about";

const SECTIONS = [
  { id: "roles", text: "Who decides" },
  { id: "what", text: "What it is about" },
  { id: "we", text: "What we promise" },
  { id: "security", text: "How it is protected" },
  { id: "helpers", text: "Who helps us" },
  { id: "breach", text: "If something leaks" },
  { id: "check", text: "Checking on us" },
  { id: "end", text: "When it ends" },
];
const ABOUT = [
  { what: "Why", text: `So that you can use ${SITE.name} without a server of your own: storing, showing, backing up and restoring what you put in` },
  { what: "How long", text: "For as long as we host for you, and until it is deleted afterwards" },
  { what: "About whom", text: "Your testers and colleagues, system owners, people at your customers, and anyone who turns up in evidence" },
  { what: "Which data", text: "Names, email addresses, job titles, roles, what somebody did and when, IP addresses and browsers of those who sign in, and whatever is in findings, screenshots and logs" },
  { what: "Special kinds", text: "None are needed. Black out health data, passwords and the like in evidence before you upload it, or with the tool in the app" },
];

usePage({
  title: "Data processing agreement for hosted installations",
  description: `What ${COMPANY.name} does with personal data in a ${SITE.name} it hosts for you: on whose word, how it is protected, who helps, and what happens when you leave.`,
  name: "Data processing",
});
</script>

<template>
  <PlainPage title="Data processing agreement" :sections="SECTIONS" agreement>
    <p>This is the agreement that article 28 of the GDPR asks for. It is part of the <NuxtLink to="/terms">terms</NuxtLink> when we host {{ SITE.name }} for you. If you run it yourself, we process nothing for you and you don't need it.</p>

    <h2 id="roles">Who decides</h2>
    <p>You are the controller: you decide what goes into the installation, who sees it and for how long. When you test for others, your customer may be the controller and you the processor. Then we are your sub-processor, and the same holds. We, {{ COMPANY.name }}, are the processor.</p>
    <p>We do only what you tell us to. This agreement, the terms and what you write to us are your instructions. If we think that one of them breaks the law, we say so before we follow it.</p>

    <h2 id="what">What it is about</h2>
    <table>
      <tbody>
        <tr v-for="a in ABOUT" :key="a.what"><th scope="row">{{ a.what }}</th><td>{{ a.text }}</td></tr>
      </tbody>
    </table>

    <h2 id="we">What we promise</h2>
    <ul>
      <li>Only people who need it to look after your installation can get to it, and they have promised in writing to keep quiet about it.</li>
      <li>We open it when you ask us to, or when we have to so that it keeps running. In the app, that is in your audit log.</li>
      <li>If somebody asks you what you know about them, or wants it corrected or deleted, we help you with what you can't do in the app yourself. If they ask us, we send them on to you.</li>
      <li>We help you with an assessment of the risks, or when an authority asks, with what we know.</li>
      <li>We don't hand anything to the authorities of any country unless a court or the law makes us. Then we tell you first, if we may.</li>
    </ul>

    <h2 id="security">How it is protected</h2>
    <ul>
      <li>Your installation has a database, storage and a key of its own. It can't reach that of another customer over the network.</li>
      <li>The disk with your data is encrypted. Evidence and reports are encrypted once more, with your key, before they are stored.</li>
      <li>Everything travels encrypted, and straight to the server. No other company stands in between and reads along.</li>
      <li>Backups are encrypted with your key on the server, and then kept with another provider. The server can add backups but not delete them.</li>
      <li>You can require passkeys, two-factor authentication or your own sign-in for everyone.</li>
      <li>Security updates are put in when they come out. The installation is watched day and night.</li>
    </ul>
    <p>What the software does is on the page about <NuxtLink to="/security">security</NuxtLink>. We may change how we protect it, but not to something weaker.</p>

    <h2 id="helpers">Who helps us</h2>
    <div class="sk-scroll overflow-x-auto" tabindex="0" role="group" aria-label="Who helps us"><table>
      <thead><tr><th scope="col">Who</th><th scope="col">What for</th><th scope="col">Where</th></tr></thead>
      <tbody>
        <tr v-for="h in HELPERS" :key="h.name"><td class="text-ink">{{ h.name }}</td><td>{{ h.does }}</td><td>{{ h.where }}</td></tr>
      </tbody>
    </table></div>
    <p>You agree to these. They have promised us what we promise you here, and if one of them fails, that is on us. Before we take on another one, you get a mail 30 days ahead. If you have a good reason to say no and we find no other way, you can leave before it starts.</p>
    <p>Your data stays in the EEA. What you connect yourself, such as an AI provider, a mail server or Jira, you have your own agreement with. Without you, nothing goes there.</p>

    <h2 id="breach">If something leaks</h2>
    <p>If personal data of yours has been lost, changed or seen by somebody who shouldn't have, we tell you without delay, and within 48 hours after we found out. You learn what happened, whose data it was, what may come of it and what we have done. You decide whether Datatilsynet and the people themselves have to know, and we help you with it.</p>

    <h2 id="check">Checking on us</h2>
    <p>Ask us what you want to know, and you get what you need to see that we keep to this. Once a year you, or somebody independent who keeps quiet about it, can come and look, or test your own installation. Tell us 30 days ahead. The code is open, so much of it you can check on any day.</p>

    <h2 id="end">When it ends</h2>
    <p>You get a backup with everything in it, and your key. After 30 days we delete the installation, and within 30 days after that its backups. You get a mail when it is done. We keep only what the law tells us to, such as bills.</p>
    <p>While we host for you: what you delete is gone from the app at once, and from the nightly backups within 38 days. An encrypted copy of a deleted picture can stay with the backups for up to three months, unless you ask us to remove it sooner.</p>
    <p>Do you need a signed copy? Write to <a :href="writeTo('Data processing agreement')">{{ SITE.mail }}</a>.</p>
  </PlainPage>
</template>
