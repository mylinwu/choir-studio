import { invoke, isTauri } from "@tauri-apps/api/core";

export type Capabilities = {
  mobile: boolean;
  omr: boolean;
  logFolder: boolean;
};

// Tauri tells us whether it is a mobile build; in a plain browser the page can opt in with ?mobile
// so the phone layout can be developed and tested on a desktop.
const query =
  typeof location === "undefined" ? "" : new URLSearchParams(location.search).get("mobile");

export const platform: Capabilities & { tauri: boolean } = {
  tauri: isTauri(),
  mobile: query !== null && query !== "0",
  omr: isTauri(),
  logFolder: isTauri(),
};

export async function initPlatform() {
  if (!platform.tauri) return platform;
  try {
    Object.assign(platform, await invoke<Capabilities>("capabilities"));
  } catch {
    // Older native shells lack the command; keep the desktop defaults.
  }
  return platform;
}

export const OMR_UNAVAILABLE_ON_MOBILE =
  "手机端暂不支持照片和扫描件识谱。请在电脑版 Choir Studio 中导入并校对，再通过「分享」保存 .choir 工程，发送到手机后导入。";
