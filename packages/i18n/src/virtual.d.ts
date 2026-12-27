// The modules vite.ts makes (#texts/<language>/<area> are only ever fetched through "#texts/load").
declare module "#texts/all" {
  const all: Record<string, Record<string, import("./index.ts").Texts>>;
  export default all;
}
declare module "#texts/load" {
  const load: Record<string, () => Promise<{ default: import("./index.ts").Texts }>>;
  export default load;
}
