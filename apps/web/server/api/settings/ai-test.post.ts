// Check the saved provider settings with a tiny request. Sends no document text.
export default defineEventHandler(async (event) => {
  const user = await requirePermission(event, "settings.manage");
  await throttle(event, `ai-test:${user.id}`, { limit: 6, windowMs: 60_000, lockMs: 60_000 });
  const o = await orgSettings();
  if (!aiConfigured(o)) throw createError({ statusCode: 409, statusMessage: "Add the provider's key (and endpoint) first." });
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 30_000);
  const t0 = Date.now();
  try {
    let text = "";
    for await (const d of aiStream(o, { system: "You are a connectivity check. Reply with the single word: ready", user: "Are you there?", depth: "passage", signal: ctrl.signal })) {
      text += d;
      if (text.length > 40) break;
    }
    return { ok: true, ms: Date.now() - t0, reply: text.trim().slice(0, 40) };
  } catch (e) {
    return { ok: false, ms: Date.now() - t0, error: aiErrorMessage(e) };
  } finally {
    clearTimeout(timer);
    ctrl.abort();
  }
});
