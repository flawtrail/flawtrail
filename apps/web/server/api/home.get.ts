import { isOwnWidget, readLayout, standardLayout, widgetsFor, widgetsIn } from "@flawtrail/core";
import { z } from "zod";

// Home: the widgets this person chose, or the standard view of their kind of
// work, with what is in them. ?counts=1 returns only the numbers and the last
// engagements for the menu, ?widgets=due,months only what those show, while
// somebody arranges the page. The widgets of plugins fetch what they show
// themselves, after the page (PluginWidget.vue).
const query = z.object({ counts: z.enum(["1"]).optional(), widgets: z.string().max(500).optional() });

export default defineEventHandler(async (event) => {
  const user = await requireUser(event);
  const q = queryValid(event, query);
  const waiting = await waitingFor(user);
  if (q.counts) {
    // Only what they may still open.
    const visited = { userId: user.id, engagement: await engagementScope(user) };
    const recent = await prisma.engagementView.findMany({ where: visited, orderBy: { openedAt: "desc" }, take: 5, select: { engagement: { select: { id: true, code: true, title: true, status: true } } } });
    // One that is deleted right now can come back as null, and the menu is on every page.
    return { counts: await waiting.counts(), recent: recent.flatMap((r) => r.engagement ?? []) };
  }

  const reader = await dashboardReader(waiting);
  const offered = widgetsFor(reader);
  if (q.widgets !== undefined) {
    const asked = q.widgets.split(",");
    return { widgets: await loadWidgets(waiting, offered.filter(isOwnWidget).filter((id) => asked.includes(id))) };
  }

  const own = readLayout(await keptLayout(event, user), offered);
  const standard = standardLayout(reader);
  const layout = own ?? standard;
  const [counts, mine, widgets] = await Promise.all([waiting.counts(), waiting.tester ? waiting.engagements() : [], loadWidgets(waiting, widgetsIn(layout).filter(isOwnWidget))]);
  return { counts, submissions: mine.reduce((n, e) => n + e.findings.triage, 0), layout, standard, offered, widgets };
});
