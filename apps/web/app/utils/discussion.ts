import type { FindingThread, ThreadComment } from "./finding-types";

// The discussion of a finding is one line through all its conversations, in the
// order things were said. Who may read a comment, and what an answer belongs to,
// is still up to its conversation.

export interface Said {
  thread: FindingThread;
  comment: ThreadComment;
  answers: ThreadComment | null;
  /** It doesn't stand right below what it answers, so it has to say so. */
  apart: boolean;
  /** It began its conversation. */
  first: boolean;
  /** Nothing was answered to it yet: the place to do so. */
  last: boolean;
}

/** `all` are the ones that aren't shown too: something can answer them. */
export function inOneLine(threads: FindingThread[], all = threads): Said[] {
  const known = new Map(all.flatMap((t) => t.comments.map((c) => [c.id, c])));
  const line = threads.flatMap((thread) =>
    thread.comments.map((comment, i, said) => ({ thread, comment, answers: (comment.answersId && known.get(comment.answersId)) || said[i - 1] || null, first: i === 0, last: i === said.length - 1 })),
  );
  // Times of one server, all written the same way. What was said at once keeps its order.
  line.sort((a, b) => (a.comment.createdAt < b.comment.createdAt ? -1 : a.comment.createdAt > b.comment.createdAt ? 1 : 0));
  return line.map((s, i) => ({ ...s, apart: !!s.answers && line[i - 1]?.comment.id !== s.answers.id }));
}

/** Who wrote it. A plugin says "mira, on HackerOne" for somebody elsewhere: the name, and where. */
export function writer(c: Pick<ThreadComment, "from" | "author">): { name: string; place: string } {
  if (!c.from) return { name: c.author.name, place: "" };
  const [, name, place] = /^(.+), (on .+)$/s.exec(c.from) ?? [];
  return { name: name ?? c.from, place: [place, `through ${c.author.name}`].filter(Boolean).join(", ") };
}

/** A text in its paragraphs. Several empty lines are one gap. */
export const paragraphs = (text: string) => text.trim().split(/\r?\n(?:[^\S\n]*\r?\n)+/);
