import "@flawtrail/renderer/fonts";
import "./base.css";
import "./kit.css";
import { createApp } from "vue";
import App from "./App.vue";
import { startScheme } from "./scheme";

startScheme();
createApp(App).mount("#app");
