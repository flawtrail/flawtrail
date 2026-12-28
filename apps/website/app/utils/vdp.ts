import type { Step } from "./terminal";

/** The page for vulnerability reports has a repository of its own. */
export const VDP = "https://github.com/flawtrail/vdp";

/** What somebody writes on the page for vulnerability reports. */
export const WRITTEN = {
  title: "Anyone can read other customers’ invoices",
  asset: "portal.nordlys.example",
  severity: "high",
  text: "Sign in as any customer and open one of your invoices. Change the number at the end of the address by one, and you see the invoice of somebody else.",
};
/** The beginning of the file that its server then has. */
export const SEALED = `age-encryption.org/v1
-> mlkem768x25519 3bNbMFZaGuKWF7nR9xdWkdsin195lG5vV9rjak/BVJPwrKKtCAEn5QAv0IYGJB7LJ2Fii7MUzNsdHJNGcwZ5C53fcRdHxP7raP+lxu5SDCxYYjqyKBTGezfArQCf6hVVtLpFOFI3TYXWzUyeqcYbUp6k4GxfA/QA+1gPVtVrlT4NmM6e5oOrWx9jrw4aJS3jxwqTmK7al3QjhRoRo1KK431MOaxnoeJLN2U9+ep02DWeWrKJZ/tpBh1q4EgsfErDXATOZQipq9cVmum6DEUkucKzHRmevUUo8nbMvWPV6MaJRb2NlssIMvtnydE7i84cAF/bjeTeNZd7hEa7VRO1efwEgJprZIYKmBrVZVONf6HxfyzC1hjSuRqMxYFBhTYtBwZxNhvfyck+UcqaThUgpjxijRiNFiCRK+7xPO0LS0toUDJ0xV2imhSOq8bfYGPFxxKJxgmvS1ck5oMKyJofhGGCqCX+jKa+C14FqvbvjpMEBrl5pwc50bNHRm68lK9e6UKeW1jq`;
/** How the company reads it. The answer is the tool's own. */
export const FETCHED: Step[] = [
  {
    typed: "pnpm desk fetch",
    answer: `
NE-2026-001  new, 2026-12-08
${WRITTEN.title}
${WRITTEN.asset}, ${WRITTEN.severity}, anonymous

Sign in as any customer and open one of
your invoices. Change the number at the
end of the address by one, and you see
the invoice of somebody else.`,
  },
];
/** Three invented companies come along to look at. */
export const TRY_VDP = `git clone ${VDP} && cd vdp
pnpm install
pnpm dev nordlys`;
