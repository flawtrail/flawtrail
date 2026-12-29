import { watch } from "vue";
import { isRequest, oneOf, shape, text } from "../src/inspection";
import type { Inspector } from "./inspector/inspector";

// An editor like VS Code shows this page in one of its own and has the inspector in a panel.
// It gives the page one channel, and that carries nothing but what is selected (State) and
// what to select (Request). Without the word that the editor put at the end of the address
// nobody gets one.

const session = /[#&]session=([0-9a-f]{32})\b/.exec(location.hash)?.[1];
export const inEditor = !!session && parent !== window;

const isHello = shape({ say: oneOf("hello"), session: text(32) });

export function joinEditor(inspector: Inspector): void {
  if (!inEditor) return;
  let stop: (() => void) | undefined;
  addEventListener("message", (e: MessageEvent) => {
    if (e.source !== parent || !e.origin.startsWith("vscode-webview://") || !isHello(e.data) || e.data.session !== session) return;
    const [port] = e.ports;
    if (!port) return;
    stop?.();
    port.onmessage = ({ data }) => isRequest(data) && inspector.ask(data);
    stop = watch(() => inspector.state, (state) => port.postMessage(state), { immediate: true });
  });
}
