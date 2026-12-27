// What the choices of a language are made of. Everybody chooses one for themselves.
export default defineEventHandler(async (event) => {
  await requireUser(event);
  return {
    languages: languages(),
    offeredFrom: OFFERED_FROM,
    /** Pages whose texts can't be translated yet: they are in English for everybody. */
    pagesInEnglish: Number(process.env.FLAWTRAIL_PAGES_IN_ENGLISH) || 0,
  };
});
