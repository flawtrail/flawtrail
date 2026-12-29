// pnpm theme …, in a copy of the source. pnpm runs it in this package's folder; the
// paths are from where it was typed.
process.chdir(process.env.INIT_CWD ?? ".");
await import("./cli");

export {};
