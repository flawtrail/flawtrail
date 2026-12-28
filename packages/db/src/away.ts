import { AWAY_KEPT_DAYS } from "@flawtrail/core";
import type { Db } from "./client";
import { dayOf } from "./query";

/** Drops time away that is long over: nobody plans with it any more. */
export async function tidyAway(db: Db): Promise<void> {
  await db.TimeAway.where((a) => a.endDate.lt(dayOf(new Date(Date.now() - AWAY_KEPT_DAYS * 86_400_000)))).deleteAndCount();
}
