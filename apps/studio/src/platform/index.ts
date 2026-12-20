import { invoke, isTauri } from "@tauri-apps/api/core";

export type Capabilities = {
  mobile: boolean;
  omr: boolean;
  imageOmr: boolean;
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
  imageOmr: false,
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

// 取走其他应用（微信等）用「打开方式」或分享交给本应用的文件。
export async function takeIncoming(): Promise<File[]> {
  if (!platform.mobile || !platform.tauri) return [];
  const items = await invoke<{ name: string; data: string }[]>("take_incoming");
  return items.map(
    ({ name, data }) =>
      new File([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], name),
  );
}

export async function pickMobileScoreImage(camera: boolean) {
  const item = await invoke<{ name: string; data: string } | null>("pick_mobile_score_image", { camera });
  if (item) {
    const bytes = Uint8Array.from(atob(item.data), (c) => c.charCodeAt(0));
    return new File([bytes], item.name, { type: "image/*" });
  }
}

export const OMR_UNAVAILABLE_ON_MOBILE =
  "此文件需要桌面版识谱。识别并校对后，可以把 .choir 工程传到手机导入。";
