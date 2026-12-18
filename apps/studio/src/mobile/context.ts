import { inject, type InjectionKey, type Ref } from "vue";
import type { usePlayer } from "../player";
import type { useEditor } from "../composables/useEditor";

// Bottom sheets live in the browser history so the Android back button closes them before leaving a song.
export type Layers = {
  sheet: Ref<string>;
  open(name: string): void;
  close(): Promise<void>;
};
export const layersKey: InjectionKey<Layers> = Symbol("layers");
export const playerKey: InjectionKey<ReturnType<typeof usePlayer>> =
  Symbol("player");
export const editorKey: InjectionKey<ReturnType<typeof useEditor>> =
  Symbol("editor");
export function need<T>(key: InjectionKey<T>): T {
  const value = inject(key);
  if (!value) throw Error("界面上下文缺失：" + String(key.description));
  return value;
}
