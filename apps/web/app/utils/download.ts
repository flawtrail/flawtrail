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

/** Saves the file a POST answers with, under the name the server gave it. What else the server said is in the headers. */
export async function downloadFrom(url: string, body: Record<string, unknown>): Promise<Headers> {
  const r = await $fetch.raw(url as string, { method: "POST", body, responseType: "blob" }).catch(async (e: Error & { data?: unknown; statusCode?: number }) => {
    // With responseType "blob" what the server says is wrong arrives as a blob too. The
    // error itself can't be changed, so this is one of its own.
    if (!(e.data instanceof Blob)) throw e;
    const data = await e.data.text().then((t) => JSON.parse(t) as unknown).catch(() => undefined);
    throw Object.assign(new Error(e.message), { data, statusCode: e.statusCode });
  });
  const name = /filename\*=UTF-8''([^;]+)/.exec(r.headers.get("content-disposition") ?? "")?.[1];
  saveFile(r._data as Blob, name ? decodeURIComponent(name) : "download");
  return r.headers;
}
