import { attachmentName, designPicturesSchema, type DesignPicture } from "@flawtrail/core";
import type { H3Event } from "h3";
import { z } from "zod";
import type { SessionUser } from "../auth";
import { aiErrorMessage, aiStream } from "./index";
import { CodeGenerationError, type Ask } from "./code";
import { aiImage } from "./image";

/** What someone asks for, and the pictures that go with it. */
export const designRequestSchema = z.object({
  request: z.string().trim().min(3, "Describe what you want.").max(4000, "Keep the description under 4,000 characters."),
  attachments: designPicturesSchema,
});

/** All tries together. */
const MAX_MS = 10 * 60_000;

/**
 * Run a code generator for a signed-in designer: checks that they may use the
 * assistant, streams its progress, and answers with a proposal. Saving it is
 * the person's own next step. The pictures go to the provider and aren't kept.
 */
export async function streamDesign(
  event: H3Event,
  user: SessionUser,
  subject: { entityType: "theme" | "component"; entityId: string },
  attachments: DesignPicture[],
  generate: (ask: Ask, onStatus: (text: string) => void) => Promise<{ result: unknown; summary: string }>,
) {
  if (!can(user, "ai.use")) deny("Your role doesn't include the AI assistant.");
  const org = await requireAi();
  await throttle(event, `ai-code:${user.id}`, { limit: 15, windowMs: 10 * 60_000, lockMs: 60_000 });
  const images = attachments.map((a, i) => aiImage(a.image, attachmentName(i)));
  const started = Date.now();
  return sendEvents(
    event,
    async (send, signal) => {
      const limit = AbortSignal.any([signal, AbortSignal.timeout(MAX_MS)]);
      const { result, summary } = await generate(
        (prompt) => aiStream(org, { ...prompt, images, depth: "code", signal: limit }),
        (text) => send("status", { text }),
      );
      send("done", { result, summary });
      await recordActivity(event, { actor: user, action: "used_ai", ...subject, metadata: { action: "design", provider: org.aiProvider, images: images.length, ms: Date.now() - started } });
    },
    (e) => (e instanceof CodeGenerationError ? e.message : e instanceof Error && e.name === "TimeoutError" ? "The assistant took too long. Try a smaller change." : aiErrorMessage(e)),
  );
}
