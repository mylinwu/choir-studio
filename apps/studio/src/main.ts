import "./logging-init";
import { createApp } from "vue";
import { createPinia } from "pinia";
import App from "./App.vue";
import MobileApp from "./mobile/MobileApp.vue";
import { installVueLogging, reportError } from "./logging";
import { initPlatform, platform } from "./platform";
import "./style.css";
import "./mobile/mobile.css";
try {
  await initPlatform();
  const app = createApp(platform.mobile ? MobileApp : App).use(createPinia());
  installVueLogging(app);
  app.mount("#app");
} catch (error) {
  reportError(error, "app.bootstrap");
  const root = document.getElementById("app");
  if (root)
    root.textContent =
      "程序启动失败，请重启程序。若仍无法启动，请将本地日志提供给开发者。";
}
