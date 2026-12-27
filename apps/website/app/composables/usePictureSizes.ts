/**
 * The files of a picture in the sizes that screens need, the largest last. The build makes the
 * sizes that are asked for while it makes the pages, and no others: a page that shows a picture
 * only once somebody chooses it has to ask for it before that.
 */
export function usePictureSizes() {
  const image = useImage();
  return (src: string, dots: number) => widthsOf(dots).map((width) => ({ width, to: image(src, { format: "webp", quality: PICTURE_QUALITY, width }) }));
}
