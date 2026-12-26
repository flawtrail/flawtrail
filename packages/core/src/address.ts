/**
 * An address, a host or a path in the parts it may be broken between: after a / or a
 * dot, and not in the middle of a word. Together they are the text as it was.
 */
export const addressParts = (text: string): string[] => text.split(/(?<=[/?&=.,:;@_-])(?=[^/?&=.,:;@_\s-])/);
