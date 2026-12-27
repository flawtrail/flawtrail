import file from "../../sponsors.json";
import { eveningPicture } from "../../app/utils/evening";
import type { Sponsors } from "../../app/utils/sponsors";

// Who sponsors the work, as one picture, for the README. Everything is in it: a picture in
// a README can't fetch others.
export default defineEventHandler(async (event) => {
  const { goal, sponsors } = file as Sponsors;
  const pictures: Record<number, string> = {};
  for (const { id, picture } of sponsors) {
    const data = picture && (await useStorage("assets:sponsors").getItemRaw<Uint8Array>(picture));
    if (data) pictures[id] = `data:image/${picture.endsWith("jpg") ? "jpeg" : picture.split(".").at(-1)};base64,${Buffer.from(data).toString("base64")}`;
  }
  setHeader(event, "Content-Type", "image/svg+xml; charset=utf-8");
  return eveningPicture(goal, sponsors, pictures);
});
