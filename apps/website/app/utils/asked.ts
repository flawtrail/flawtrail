/** What people ask around a test, on the front page. Each is called after the picture that shows the answer, and `to` says more about it. */
export const ASKED = [
  { name: "asking", to: "/features/asking", focus: "80% top" },
  { name: "triage", to: "/features/agents", focus: "60% top" },
  { name: "together", to: "/features/findings", focus: "30% top" },
  { name: "paths", to: "/features/findings#paths", focus: "30% top" },
  { name: "share", to: "/features/report-security", focus: "center top" },
  { name: "owner", to: "/features/retests", focus: "35% top" },
  { name: "customers", to: "/features/customers", focus: "left top" },
  { name: "insights", to: "/features/planning#numbers", focus: "left top" },
] as const;
