import "./panel.css";
import { createApp } from "vue";
import PanelView from "./PanelView.vue";

// The inspector below the code, in a panel of VS Code. The extension has this in its own files
// (packages/vscode/src/inspector.ts), and it gets everything from there.

const dark = () => document.documentElement.classList.toggle("dark", !/\bvscode-(?:high-contrast-)?light\b/.test(document.body.className));
new MutationObserver(dark).observe(document.body, { attributeFilter: ["class"] });
dark();
createApp(PanelView).mount("#app");
