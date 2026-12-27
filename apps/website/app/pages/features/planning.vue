<script setup lang="ts">
const NUMBERS = [
  { title: "Open risk", text: "By severity and by system, so you see where the next test should be." },
  { title: "Deadlines", text: "How many were kept, how many were missed, and what is overdue today." },
  { title: "Time to fix", text: "How long a finding of each severity stays open, and how many fixes hold in the retest." },
];

usePage({
  title: "Plan pentests and see if security improves",
  description: "A time line of who tests what, with holidays, conferences and double bookings, checklists for the method, and numbers on open risk, deadlines and time to fix. All tables export as CSV.",
  name: "Planning and numbers", under: { name: "Features", path: "/features" }, picture: "planner",
});
</script>

<template>
  <div>
    <section class="site-wide pb-10 pt-12 lg:pb-14 lg:pt-20">
      <h1 class="site-h1 max-w-[18ch]">See who has time, and if it helps</h1>
      <p class="mt-6 max-w-[60ch] text-lead text-ink-2">Before a test you need people, also when somebody <NuxtLink to="/features/asking" class="site-link">asks for one</NuxtLink>. After a year of tests somebody asks what they were good for. Both answers come from what the team does anyway.</p>
    </section>
    <section class="site-wide pb-20 lg:pb-28">
      <LazyAppPicture hydrate-never name="planner" alt="The planner: who tests what over the next months, who is away, and a warning that somebody is booked then" />
      <div class="mt-10 grid gap-x-14 gap-y-8 md:grid-cols-2">
        <p class="max-w-[58ch] text-body text-ink-2">Engagements and testers over the next months. Assign someone right there: the calendar is red on the days they are away or on something else.</p>
        <p class="max-w-[58ch] text-body text-ink-2">People add holidays, conferences and training themselves. There is no place to write why, and it is deleted a month later. A plugin can bring it from your HR system. The planner is <NuxtLink to="/plugins/planner" class="site-link">a plugin</NuxtLink> too.</p>
      </div>
    </section>

    <section class="border-y border-line bg-panel" aria-labelledby="numbers">
      <div class="site-wide py-20 lg:py-28">
        <h2 id="numbers" class="site-h2">Know if it gets better</h2>
        <LazyAppPicture hydrate-never class="mt-8" name="insights" alt="Insights: open findings by severity, the systems with the most risk, and engagements by status" />
        <FeatureList class="mt-12" :items="NUMBERS" />
        <p class="mt-10 max-w-[68ch] text-body text-ink-2">Every table goes out as CSV, for the slides somebody will ask you for.</p>
      </div>
    </section>

    <section class="site-wide py-20 lg:py-28">
      <h2 class="site-h2">Nothing forgotten</h2>
      <p class="mt-4 max-w-[64ch] text-body text-ink-2">Each engagement has its scope, its rules and its checklists: what has been tried, what was found, and what didn't apply. The journal keeps the rest, in the words of the people and agents who did it.</p>
    </section>
    <FeatureNext />
  </div>
</template>
