// The components of every theme in use: its own and the built-in ones it draws
// its own way. What was published counts; a theme nobody has published yet shows its draft's.
export default defineEventHandler(async (event) => {
  const user = await requireLibraryRead(event);
  return themesWithComponents(user);
});
