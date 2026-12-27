import { z } from "zod";
import { said } from "./validate";

/** As people write it, with a + and spaces if they like. Empty takes it away. */
export const phoneSchema = z.string().trim().max(40).regex(/^(?:\+?[\d\s().-]{4,})?$/, said("validation.phone"));
