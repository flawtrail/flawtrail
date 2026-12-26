import { toast } from "@flawtrail/ui";

/** Fetches code that comes after the page. Null, and a message, when it can't be fetched. */
export async function loadPart<T>(part: () => Promise<T>): Promise<T | null> {
  try {
    return await part();
  } catch {
    toast.error("Part of this page couldn't be loaded", { id: "part", description: "Reload the page to try again." });
    return null;
  }
}
