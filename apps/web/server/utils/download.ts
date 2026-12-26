/** The header that names a file, whatever is in the name: older programs get it without the letters they can't read. */
export const contentDisposition = (name: string, how: "attachment" | "inline" = "attachment") =>
  `${how}; filename="${name.replace(/[^\x20-\x7e]|["\\%]/g, "_")}"; filename*=UTF-8''${encodeURIComponent(name.toWellFormed()).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16)}`)}`;
