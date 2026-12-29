/** Something the person at the keyboard can do something about. Shown without where in the code it came from. */
export class Problem extends Error {
  /** 1: something is wrong with the theme. 2: used wrongly, or it can't be done on this computer. */
  code: 1 | 2;
  constructor(message: string, code: 1 | 2 = 2) {
    super(message);
    this.name = "Problem";
    this.code = code;
  }
}

/** Without what a terminal would act on, such as clearing the screen: a theme from somebody else can have that in its texts. */
const plain = (lines: string[]): string => `${lines.join("\n")}\n`.replace(/[^\P{Cc}\n\t]|[\u202a-\u202e\u2066-\u2069]/gu, "");

export const say = (...lines: string[]): void => void process.stdout.write(plain(lines));
/** What isn't the answer: with --json that goes on its own. */
export const tell = (...lines: string[]): void => void process.stderr.write(plain(lines));

export const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;
/** "templates/cover.vue:12" */
export const place = (p: { file: string; line?: number }): string => (p.line ? `${p.file}:${p.line}` : p.file);
