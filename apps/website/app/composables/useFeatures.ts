/** When in the life of a test something is used. */
export const TIMES = [
  { key: "before", label: "Before the test" },
  { key: "during", label: "While you test" },
  { key: "delivery", label: "When you deliver" },
  { key: "after", label: "And afterwards" },
] as const;
export type Time = (typeof TIMES)[number]["key"];

/** The pages under Features, in the order of a test. */
export const FEATURES = [
  { to: "/features/asking", when: "before", label: "Asking for a test", says: "Whoever has a system asks for the test, and you plan it from what they wrote." },
  { to: "/features/planning", when: "before", label: "Planning and numbers", says: "Who tests what, who is away, and whether it gets better." },
  { to: "/features/agents", when: "during", label: "Scanners and AI agents", says: "They propose, a person decides, and ten scans don't make ten copies." },
  { to: "/features/findings", when: "during", label: "Writing findings", says: "Write together, with proof that can be read and a severity you can defend." },
  { to: "/features/activity-log", when: "during", label: "The activity log", says: "Who ran what, from where and when. You can tell a customer whether it was you." },
  { to: "/features/your-own-tools", when: "during", label: "Your own tools", says: "Log, submit and look things up from your terminal, Burp Suite, Python or Go." },
  { to: "/features/reports", when: "delivery", label: "Reports", says: "Laid out by your theme, frozen when delivered, and never formatted by hand." },
  { to: "/features/report-security", when: "delivery", label: "Keeping reports safe", says: "A password on the PDF, links that expire, and locked engagements." },
  { to: "/features/retests", when: "after", label: "Fixes and retests", says: "Owners see what is due, and nothing is closed before a tester has tried again." },
  { to: "/features/customers", when: "after", label: "Testing for customers", says: "Many customers in one place, and none of them sees that the others exist." },
] as const satisfies { to: string; when: Time; label: string; says: string }[];
