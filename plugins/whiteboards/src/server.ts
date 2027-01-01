import { definePlugin } from "@flawtrail/plugin-kit";

function links(rows: { id: string; title: string; revision: number }[]) {
  return { boards: rows.map(row => ({ ...row, href: "/plugins/whiteboards/boards?at=" + encodeURIComponent(row.id) })) };
}

export default definePlugin({
  tools: {
    async list_boards({ engagement }, api) {
      return links(await api.documents.list("default", { engagement }));
    },
    async finding_boards({ finding }, api) {
      return links(await api.documents.list("default", { finding }));
    },
  },
});
