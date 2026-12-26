/** Saves what is at an address. Without a new tab: a browser refuses one when the click was a while ago. */
export function downloadFile(url: string, name = "") {
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
}

/** Hands a file made in the browser to the person. */
export function saveFile(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  downloadFile(url, name);
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** Saves the file a POST answers with, under the name the server gave it. */
export async function downloadFrom(url: string, body: Record<string, unknown>) {
  const r = await $fetch.raw(url as string, { method: "POST", body, responseType: "blob" }).catch(async (e) => {
    // With responseType "blob" an error's message arrives as a blob too.
    const data = (e as { data?: unknown }).data;
    throw data instanceof Blob ? Object.assign(e as object, { data: JSON.parse(await data.text().catch(() => "{}")) }) : e;
  });
  const name = /filename\*=UTF-8''([^;]+)/.exec(r.headers.get("content-disposition") ?? "")?.[1];
  saveFile(r._data as Blob, name ? decodeURIComponent(name) : "download");
}
