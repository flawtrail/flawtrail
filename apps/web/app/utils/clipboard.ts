import { toast } from "@flawtrail/ui";

/** Copies and says so. When the browser doesn't allow it, such as at an address without HTTPS, it says how to do it by hand. */
export async function copyText(text: string, said = "Copied", byHand = $t("account.apps.copyByHand")): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    if (said) toast.success(said);
    return true;
  } catch {
    toast.error($t("app.common.copyFailed"), { description: byHand });
    return false;
  }
}

/** Puts a picture on the clipboard, to paste in a form somewhere else. Browsers only take PNG there. */
export async function copyPicture(address: string): Promise<boolean> {
  const png = async () => {
    const picture = await createImageBitmap(await $fetch<Blob>(address, { responseType: "blob" }));
    const canvas = new OffscreenCanvas(picture.width, picture.height);
    canvas.getContext("2d")!.drawImage(picture, 0, 0);
    return canvas.convertToBlob({ type: "image/png" });
  };
  try {
    // Given as a promise, because Safari wants the clipboard asked for in the click itself.
    await navigator.clipboard.write([new ClipboardItem({ "image/png": png() })]);
    toast.success("Picture copied");
    return true;
  } catch {
    toast.error("Couldn't copy the picture", { description: "Save it instead and add the file." });
    return false;
  }
}
