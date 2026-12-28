/** The column a page is in, with the room beside it on small screens. */
export const PAGE_COLUMN = "mx-auto w-full px-4 sm:px-6 xl:px-9";

/**
 * How wide it gets. md is for reading and for forms, lg for shorter lists, xl for
 * what has columns: that uses nearly all of a wide screen, until a row gets too
 * long to follow with the eyes.
 */
export const PAGE_WIDTH = { md: "max-w-3xl", lg: "max-w-[80rem]", xl: "max-w-[120rem]" } as const;
