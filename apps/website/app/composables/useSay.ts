/** Words of the frame and of what several pages share, in the language of the page. What only one page says is in app/texts. */
export function useSay() {
  const route = useRoute();
  return (english: string, norwegian: string) => (isNorwegian(route.path) ? norwegian : english);
}
