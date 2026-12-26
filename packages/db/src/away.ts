import { AWAY_KEPT_DAYS } from "@flawtrail/core";
import type { PrismaClient } from "./generated/client";

/** Drops time away that is long over: nobody plans with it any more. */
export async function tidyAway(prisma: PrismaClient): Promise<void> {
  await prisma.timeAway.deleteMany({ where: { endDate: { lt: new Date(Date.now() - AWAY_KEPT_DAYS * 86_400_000) } } });
}
