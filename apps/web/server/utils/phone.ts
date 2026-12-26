import { z } from "zod";

/** As people write it, with a + and spaces if they like. Empty takes it away. */
export const phoneSchema = z.string().trim().max(40).regex(/^(?:\+?[\d\s().-]{4,})?$/, "Write a phone number, like +47 000 00 000.");
