import "./logging-init";
import { createApp } from "vue";
import { createPinia } from "pinia";
import App from "./App.vue";
import { installVueLogging, reportError } from "./logging";
import "./style.css";
try {
  const app = createApp(App).use(createPinia());
  installVueLogging(app);
  app.mount("#app");
} catch (error) {
  reportError(error, "app.bootstrap");
  const root = document.getElementById("app");
  if (root)
    root.textContent =
      "程序启动失败，请重启程序。若仍无法启动，请将本地日志提供给开发者。";
}
