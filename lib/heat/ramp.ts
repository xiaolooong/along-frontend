/**
 * 热力配色。
 *
 * 高德 HeatMap 没有内置主题，样式就靠 gradient 一个参数：
 * 键是 0~1 的密度位置，值是颜色。所以"换样式"= 换这条色带。
 * css 给图例与色块按钮用，必须和 gradient 同源，否则图例和图上对不上。
 */
export type HeatRampKey =
  | "classic"
  | "contrast"
  | "flame"
  | "sunset"
  | "ocean"
  | "crimson"
  | "aurora"
  | "mono";

export type HeatRamp = {
  name: string;
  /** 图例与色块用的 CSS 渐变，颜色顺序与 gradient 一致 */
  css: string;
  /** 高德 HeatMap 的 gradient 参数 */
  gradient: Record<number, string>;
};

export const HEAT_RAMPS: Record<HeatRampKey, HeatRamp> = {
  classic: {
    name: "经典",
    css: "linear-gradient(90deg,#3b82f6,#22c55e,#facc15,#ef4444)",
    gradient: {
      0.2: "#3b82f6",
      0.5: "#22c55e",
      0.75: "#facc15",
      1: "#ef4444",
    },
  },
  contrast: {
    name: "冷暖",
    css: "linear-gradient(90deg,#1d4ed8,#06b6d4,#facc15,#f97316,#dc2626)",
    gradient: {
      0.15: "#1d4ed8",
      0.35: "#06b6d4",
      0.6: "#facc15",
      0.8: "#f97316",
      1: "#dc2626",
    },
  },
  flame: {
    name: "火焰",
    css: "linear-gradient(90deg,#4c1d95,#dc2626,#f97316,#fde047)",
    gradient: {
      0.3: "#4c1d95",
      0.55: "#dc2626",
      0.78: "#f97316",
      1: "#fde047",
    },
  },
  sunset: {
    name: "日落",
    css: "linear-gradient(90deg,#fde047,#fb923c,#e11d48,#7e22ce)",
    gradient: {
      0.2: "#fde047",
      0.45: "#fb923c",
      0.75: "#e11d48",
      1: "#7e22ce",
    },
  },
  ocean: {
    name: "海蓝",
    css: "linear-gradient(90deg,#dbeafe,#60a5fa,#2563eb,#1e3a8a)",
    gradient: {
      0.2: "#dbeafe",
      0.55: "#60a5fa",
      0.85: "#2563eb",
      1: "#1e3a8a",
    },
  },
  crimson: {
    name: "朱红",
    css: "linear-gradient(90deg,#fee2e2,#f87171,#dc2626,#7f1d1d)",
    gradient: {
      0.2: "#fee2e2",
      0.55: "#f87171",
      0.85: "#dc2626",
      1: "#7f1d1d",
    },
  },
  aurora: {
    name: "极光",
    css: "linear-gradient(90deg,#22d3ee,#818cf8,#c084fc,#f472b6)",
    gradient: {
      0.2: "#22d3ee",
      0.5: "#818cf8",
      0.8: "#c084fc",
      1: "#f472b6",
    },
  },
  mono: {
    name: "灰阶",
    css: "linear-gradient(90deg,#e5e7eb,#9ca3af,#4b5563,#111827)",
    gradient: {
      0.2: "#e5e7eb",
      0.5: "#9ca3af",
      0.8: "#4b5563",
      1: "#111827",
    },
  },
};

/** 面板里的排列顺序：冷色 → 暖色 → 单色 → 特殊 */
export const HEAT_RAMP_KEYS: HeatRampKey[] = [
  "classic",
  "contrast",
  "flame",
  "sunset",
  "ocean",
  "crimson",
  "aurora",
  "mono",
];
