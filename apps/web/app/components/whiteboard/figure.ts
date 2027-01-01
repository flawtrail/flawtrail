import { endpoint, exportDrawing, type Board } from "./drawing";

export async function boardFigure(boardId: string, engagementId: string) {
  const board = await $fetch<Board & { engagementId: string }>(endpoint + "/" + boardId);
  if (board.engagementId !== engagementId) throw new Error($t('plugins.boards.choose'));
  const blob = await exportDrawing(board.content, "png");
  const file = new File([blob], board.title + ".png", { type: "image/png" });
  const { id } = await uploadAsset(file, "image", engagementId);
  return { assetId: id, alt: board.title, caption: board.title, boardId };
}
