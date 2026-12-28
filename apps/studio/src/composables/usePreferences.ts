import { onMounted, onUnmounted, ref, watch } from "vue";
import type { usePlayer } from "../player";

// Appearance, default tone and saved export preset; stored in localStorage by both desktop and mobile screens.
export function usePreferences(player: ReturnType<typeof usePlayer>) {
  const { config, preset } = player;
  player.keyboardVisible.value = localStorage.getItem("keyboardVisible") === "true";
  watch(player.keyboardVisible, (visible) =>
    localStorage.setItem("keyboardVisible", String(visible)),
  );
  const theme = ref<string>(localStorage.theme || "系统");
  const media = matchMedia("(prefers-color-scheme: dark)");
  function changeTheme() {
    localStorage.theme = theme.value;
    document.documentElement.classList.toggle(
      "dark",
      theme.value === "深色" || (theme.value === "系统" && media.matches),
    );
  }
  watch(theme, changeTheme, { immediate: true });
  watch(
    () => config.tone,
    (t) => (localStorage.tone = t),
  );
  config.tone = localStorage.tone || "柔和钢琴";
  config.naturalPiano = localStorage.getItem("naturalPiano") !== "false";
  watch(
    () => config.naturalPiano,
    (enabled) => localStorage.setItem("naturalPiano", String(enabled)),
  );
  onMounted(() => {
    media.addEventListener("change", changeTheme);
    const saved = localStorage.getItem("export");
    if (saved) Object.assign(preset, JSON.parse(saved));
  });
  onUnmounted(() => media.removeEventListener("change", changeTheme));
  return { theme };
}
