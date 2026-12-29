import { painterOn, type Painter } from "@flawtrail/print";
import { withPage } from "./pdf";

/** Pictures drawn by Chrome, on a page that loads nothing else meanwhile. */
export const withPainter = <T>(work: (paint: Painter) => Promise<T>): Promise<T> =>
  withPage(
    () => false,
    async (page) => work(await painterOn(page)),
  );
