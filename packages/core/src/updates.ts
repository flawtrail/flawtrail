import { z } from "zod";

/** Which new versions administrators want to hear about. Each takes those before it along. */
export const UPDATE_CHANNELS = ["stable", "beta", "alpha"] as const;
export type UpdateChannel = (typeof UPDATE_CHANNELS)[number];
export const updateChannelSchema = z.enum(UPDATE_CHANNELS);
/** What the database holds, or "stable". */
export const updateChannelOf = (kept: string): UpdateChannel => updateChannelSchema.catch("stable").parse(kept);
