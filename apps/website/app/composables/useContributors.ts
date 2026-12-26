import type { Contributors } from "#site/utils/contributors";
import file from "../../contributors.json";

/** Everybody who helped, most commits first, and the day GitHub said so (scripts/contributors.ts). */
export const CONTRIBUTORS = file as Contributors;
