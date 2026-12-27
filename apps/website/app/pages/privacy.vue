<script setup lang="ts">
import { COMPANY, SITE } from "#about";

const SECTIONS = [
  { id: "who", text: "Who is responsible" },
  { id: "website", text: "This website" },
  { id: "contributors", text: "When you help us" },
  { id: "mail", text: "When you write to us" },
  { id: "demo", text: "The public demo" },
  { id: "hosted", text: "Installations we host" },
  { id: "yours", text: "Your own installation" },
  { id: "rights", text: "What you can ask for" },
];

usePage({
  title: "Privacy: what we know about you",
  description: `What this website, the public demo and mail to us store about you, for how long, and what you can ask for. No cookies, no tracking, and a ${SITE.name} on your own server tells us nothing.`,
  name: "Privacy",
});
</script>

<template>
  <PlainPage title="What we know about you" :sections="SECTIONS">
    <p>Very little. This website sets no cookies, has no accounts and follows nobody. Here is the rest.</p>

    <h2 id="who">Who is responsible</h2>
    <p>{{ COMPANY.name }}, Org.nr. {{ COMPANY.number }} MVA, {{ COMPANY.address || COMPANY.country }}. Write to <a :href="writeTo('Privacy')">{{ SITE.mail }}</a>, and a person answers.</p>

    <h2 id="website">This website</h2>
    <ul>
      <li><strong>Your browser remembers</strong> whether you chose light or dark. That stays with you.</li>
      <li><strong>The server writes a log</strong> of what was asked for, when, and from which IP address. We use it to find faults and stop attacks, which is our legitimate interest, and it is gone after 14 days.</li>
      <li><strong>Cloudflare stands in front</strong> and passes the pages on, so it sees your IP address too. When it thinks that you are a robot, it may set a cookie of its own for a short time.</li>
    </ul>
    <p>There are no advertisements, no analytics, and no fonts, films or buttons from other companies on these pages.</p>

    <h2 id="contributors">When you help us</h2>
    <p>To thank everybody by name, <NuxtLink to="/contributors">a page</NuxtLink> shows who sent us a change or a bug report that led to a fix: your name, your login and your picture on GitHub, and how much you did. All of that is public on GitHub, and thanking you is our legitimate interest. We keep a copy of it, so whoever reads the page asks GitHub for nothing, and we don't copy your email address.</p>
    <p>If you <NuxtLink to="/sponsors">sponsor the work</NuxtLink> on GitHub and chose there to be seen, your name, your login and your picture are on that page too, and in the picture of it that the code on GitHub shows. GitHub handles the payment, and we never see your card. Make the sponsorship private on GitHub, and you are gone from both the next time this website is made.</p>
    <p>If you would rather not be there, write to <a :href="writeTo('Contributors')">{{ SITE.mail }}</a>, and we take you off.</p>

    <h2 id="mail">When you write to us</h2>
    <p>We keep your letter, your name and your address for as long as we need them to answer you, and for two years after that in case you come back. If you become a customer, the law makes us keep invoices for five years after the year they are from.</p>
    <p>We don't pass your address on, and you won't be on a mailing list.</p>

    <h2 id="demo">The public demo</h2>
    <p>The demo is one installation that everybody shares, with made-up companies in it. You come in without a name, a password or an email address. What you write there can be read by everyone else, so <strong>don't write anything real</strong>. All of it is wiped every night.</p>
    <p>The demo sets one cookie, which keeps you signed in until then. It doesn't store your IP address, but the log of the server does, as it does for this website.</p>

    <h2 id="hosted">Installations we host</h2>
    <p>The company that uses an installation decides what is in it and who may see it. We only look after it, on that company's instructions. How we do that is in the <NuxtLink to="/data-processing">data processing agreement</NuxtLink>. Do you want to know what a company has stored about you? Then ask that company, and we help them find it.</p>
    <p>For the agreement itself we keep the name, email address and phone number of the people we talk to there, and how many testers there were each month. That is what the bill is made from.</p>

    <h2 id="yours">Your own installation</h2>
    <p>If you run {{ SITE.name }} yourself, nothing in it comes to us. While an administrator has the settings open, it asks GitHub whether there is a newer version. Usually that is twice a day. Every six hours it also reads the list of plugins from GitHub, to see whether there are newer versions. Neither says who asks, which version you run or which plugins you have, but GitHub sees the IP address the question comes from. You can turn both off.</p>

    <h2 id="rights">What you can ask for</h2>
    <p>You can ask us what we have about you, get a copy, have it corrected or deleted, and object to how we use it. Write to <a :href="writeTo('Privacy')">{{ SITE.mail }}</a>. You get an answer within a month, usually sooner.</p>
    <p>If you think that we do this wrong, you can complain to <a href="https://www.datatilsynet.no/en/">Datatilsynet</a>, the data protection authority in Norway, or to the one where you live.</p>
    <p class="text-muted">Last changed on 27 December 2026.</p>
  </PlainPage>
</template>
