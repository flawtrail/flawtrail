export interface Question {
  ask: string;
  answer: string;
  more?: { label: string; to: string };
}

/** Questions as search engines want them. The page must show the same ones. */
export const questionsPage = (questions: Question[]) => ({
  "@type": "FAQPage",
  mainEntity: questions.map((q) => ({ "@type": "Question", name: q.ask, acceptedAnswer: { "@type": "Answer", text: q.answer } })),
});
