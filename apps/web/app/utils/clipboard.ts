import { toast } from "@flawtrail/ui";

/** Copies and says so. False when the browser doesn't allow it. */
export async function copyText(text: string, said = "Copied"): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    if (said) toast.success(said);
    return true;
  } catch {
    toast.error("Couldn't copy", { description: "Select the text and copy it by hand." });
    return false;
  }
}
