/**
 * 底图主题。
 *
 * 只用高德官方样式（`amap://styles/{name}`），不做自定义样式编辑器。
 * 这是跨页面的视觉偏好：绘图页与热力图页共用同一份，存 localStorage。
 */
export type MapThemeKey =
  | "whitesmoke"
  | "normal"
  | "light"
  | "dark"
  | "darkblue"
  | "grey"
  | "fresh"
  | "blue"
  | "macaron"
  | "graffiti"
  | "wine";

export type MapTheme = {
  key: MapThemeKey;
  name: string;
  /** 下拉里的色块预览，取该主题的近似底色 */
  swatch: string;
  /** 深色主题，文字/覆盖物配色可能要反色 */
  dark?: boolean;
};

/** 顺序：默认 → 浅色系 → 深色系 → 彩色的，避免下拉里跳来跳去 */
export const MAP_THEMES: MapTheme[] = [
  { key: "whitesmoke", name: "远山黛", swatch: "#e9edee" },
  { key: "normal", name: "标准", swatch: "#f3efe7" },
  { key: "light", name: "月光银", swatch: "#f6f6f6" },
  { key: "grey", name: "雅士灰", swatch: "#e3e3e3" },
  { key: "fresh", name: "草色青", swatch: "#e6efdc" },
  { key: "blue", name: "靛青蓝", swatch: "#dbe6f2" },
  { key: "macaron", name: "马卡龙", swatch: "#fae4e8" },
  { key: "graffiti", name: "涂鸦", swatch: "#fbf3d3" },
  { key: "dark", name: "幻影黑", swatch: "#1b1b1f", dark: true },
  { key: "darkblue", name: "极夜蓝", swatch: "#0d1a2b", dark: true },
  { key: "wine", name: "酱籽", swatch: "#3a1822", dark: true },
];

export const DEFAULT_MAP_THEME: MapThemeKey = "whitesmoke";

const STORAGE_KEY = "along.map.theme.v1";

export const mapStyleOf = (key: MapThemeKey) => `amap://styles/${key}`;

export const themeOf = (key: MapThemeKey): MapTheme =>
  MAP_THEMES.find((item) => item.key === key) ?? MAP_THEMES[0];

const listeners = new Set<() => void>();
let cache: MapThemeKey | null = null;

function readStored(): MapThemeKey {
  if (typeof window === "undefined") return DEFAULT_MAP_THEME;
  try {
    const value = window.localStorage.getItem(STORAGE_KEY);
    if (value && MAP_THEMES.some((item) => item.key === value)) {
      return value as MapThemeKey;
    }
  } catch {
    // 隐私模式下 localStorage 会抛，当作没存过
  }
  return DEFAULT_MAP_THEME;
}

export function getMapTheme(): MapThemeKey {
  if (cache === null) cache = readStored();
  return cache;
}

export function setMapTheme(key: MapThemeKey) {
  cache = key;
  try {
    window.localStorage.setItem(STORAGE_KEY, key);
  } catch {
    // 存不下就算了，本次会话内仍然生效
  }
  for (const listener of listeners) listener();
}

export function subscribeMapTheme(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
