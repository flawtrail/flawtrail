<script setup lang="ts">
import { COMPANY, SITE } from "#about";

const SECTIONS = [
  { id: "who", text: "Who and what" },
  { id: "hosting", text: "What hosting is" },
  { id: "price", text: "Price and payment" },
  { id: "yours", text: "What is yours" },
  { id: "may-not", text: "What it isn't for" },
  { id: "down", text: "When it is down" },
  { id: "leaving", text: "Leaving" },
  { id: "help", text: "Help, plugins and templates" },
  { id: "liability", text: "If something goes wrong" },
  { id: "rest", text: "The rest" },
];

usePage({
  title: "Terms for hosting, help and custom work",
  description: `What you get and what you pay when we host ${SITE.name} for you, help you with your own, or make a plugin or a report template for you. And how you leave again.`,
  name: "Terms",
});
</script>

<template>
  <PlainPage title="Terms" :sections="SECTIONS" agreement>
    <p>These are for what you buy from us: hosting, help, and plugins and report templates made to order. {{ SITE.name }} itself is free software under the <a :href="SITE.licence.url">{{ SITE.licence.name }}</a> licence, and you need no agreement with us to use it.</p>

    <h2 id="who">Who and what</h2>
    <p><strong>We</strong> are {{ COMPANY.name }}, Org.nr. {{ COMPANY.number }} MVA, {{ COMPANY.address }}, {{ COMPANY.country }}. <strong>You</strong> are the company or organisation that orders. We don't sell to consumers.</p>
    <p>There is an agreement when you have ordered by mail and we have said yes. What we agree on there comes before what is written here.</p>

    <h2 id="hosting">What hosting is</h2>
    <ul>
      <li>An installation of {{ SITE.name }} for you alone, with a database, storage and encryption key of its own. It stands in {{ HOSTED_IN }}.</li>
      <li>New versions, put in at a time that we agree on. A version that closes a serious security vulnerability may have to come sooner. We tell you first.</li>
      <li>An encrypted backup every night, kept for 30 days, away from the server. Ask, and you get one.</li>
      <li>Help by mail from a person who knows the system. We answer the same working day. A working day is Monday to Friday from 9 to 16 in Norway, without public holidays.</li>
    </ul>
    <p>You decide who gets in, and what they may do. You look after their accounts, and you tell us when somebody has got in who shouldn't have.</p>

    <h2 id="price">Price and payment</h2>
    <ul>
      <li>The first 30 days are free. If you don't want to go on, say so before they are over, and it costs nothing.</li>
      <li>After that it is {{ euros(PRICES.tester) }} a month for each tester, and for {{ PRICES.least }} testers at the least. A tester is an account that may write findings and was active in that month. System owners, customers, viewers and AI agents are free.</li>
      <li>You get a bill after each month, to pay within 14 days. Prices are without VAT.</li>
      <li>We can change the price with three months' notice. If you don't like the new one, you can leave before it starts.</li>
    </ul>

    <h2 id="yours">What is yours</h2>
    <p>Everything you put in, and every report you take out. We don't use it for anything but running your installation: not for statistics, not to train AI, not as an example.</p>
    <p>We open your installation only when you ask us to, or when we have to so that it keeps running. What we see there stays with us, also after the agreement has ended. For personal data, the <NuxtLink to="/data-processing">data processing agreement</NuxtLink> is part of these terms.</p>

    <h2 id="may-not">What it isn't for</h2>
    <ul>
      <li>Findings about systems that you had no permission to test.</li>
      <li>Selling it on, or letting other companies work in it as if it were theirs. Your customers may sign in to see what concerns them.</li>
      <li>Attacks on our servers or on other customers. You are welcome to test your own installation. Write to us first, so that nobody gets up at night.</li>
    </ul>
    <p>If something in your installation breaks the law or puts others in danger, we can shut it off. We tell you at once, and why.</p>

    <h2 id="down">When it is down</h2>
    <p>We watch the installation day and night and fix faults as soon as we can, but we don't promise a number of hours or a percentage. An update stops it for a moment, usually less than a minute.</p>
    <p>If it has been away for more than 24 hours in a month and that wasn't your doing, you don't pay for that month. Tell us within a month after that.</p>

    <h2 id="leaving">Leaving</h2>
    <ul>
      <li>You can stop at the end of any month. A mail is enough.</li>
      <li>You get a backup with everything in it, and the key. With those you can start it on a server of your own.</li>
      <li>We delete your installation 30 days after it ended, and its backups within 30 days after that. You get a mail when it is done.</li>
      <li>We can end the agreement with three months' notice. If a bill hasn't been paid 30 days after a reminder, we can shut the installation off and end it, but you still get your backup and your key.</li>
    </ul>

    <h2 id="help">Help, plugins and templates</h2>
    <p><strong>Help with your own installation</strong> costs {{ euros(PRICES.help) }} a year, paid in advance. We answer by the next working day. It is for installing, updating and finding faults. It isn't for writing something new.</p>
    <p><strong>A plugin made to order</strong> has a price and a description that we both agree on before anything is written. You pay once, when it does what the description says. The code is yours. If it turns out later that it doesn't do that, we fix it for free. When the other system changes, that is new work.</p>
    <p><strong>A report template made to order</strong> is agreed on the same way: a price and a list of the pages, before anything is drawn. You pay once, when it looks the way we agreed on. It is yours, except for fonts and pictures that somebody else has the rights to. We tell you which those are before we use them.</p>

    <h2 id="liability">If something goes wrong</h2>
    <p>If we do a bad job, we put it right. If that costs you money, we pay for your direct loss, up to what you paid us in the twelve months before. We don't pay for indirect loss, such as lost profit. These limits don't hold for what was done on purpose or with gross negligence, or where the law says otherwise.</p>
    <p>Neither of us is to blame for what neither of us can help, such as war, a power cut that lasts or a law that changes.</p>

    <h2 id="rest">The rest</h2>
    <ul>
      <li>We can change these terms with 30 days' notice by mail. If a change is worse for you, you can leave before it starts.</li>
      <li>Norwegian law holds. We try to agree first. If we can't, it goes to the court where {{ COMPANY.name }} is registered.</li>
      <li>Questions and orders: <a :href="writeTo('Terms')">{{ SITE.mail }}</a>.</li>
    </ul>
  </PlainPage>
</template>
