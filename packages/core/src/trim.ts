/**
 * Without these characters at its end. A regular expression like /[ \t]+$/ does
 * the same, but starts over at each of them in the middle of the text: a line of
 * 60,000 spaces with a letter after it takes seconds, and everybody waits.
 */
export function trimEndOf(text: string, characters: string): string {
  let end = text.length;
  while (end && characters.includes(text[end - 1]!)) end--;
  return text.slice(0, end);
}

/**
 * A line with its longest runs of space cut to 100. They mean the same in
 * Markdown, and a pattern that looks for space takes much longer over long ones.
 */
export const shortSpaces = (line: string): string => line.replace(/\s{100,}/g, (run) => run.slice(0, 100));

/** On one line: a space for each line break and the space around it. */
export const oneLine = (text: string): string =>
  text
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .join(" ");
