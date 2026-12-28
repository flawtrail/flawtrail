import { allOf, everything, lacks, or, type Where } from "@flawtrail/db";

export default defineEventHandler(async (event) => {
  const id = param(event);
  const a = await requireEngagement(event, id);
  // An import is one line there. That its findings were created is in their own history.
  const { systemIds } = a;
  const shown: Where<"ActivityEvent"> = a.view === "full" ? (e) => or(e.action.neq("created_finding"), lacks(e.metadata, "import")) : systemIds ? (e) => or(e.systemId.in(systemIds), e.action.eq("delivered_report")) : everything;
  return { items: await feed(allOf((e) => e.engagementId.eq(id), shown), a) };
});
