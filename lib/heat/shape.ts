/**
 * 热力形态的元数据。
 *
 * 量纲分三类：
 * - 热力：radius / height 都是屏幕像素，缩放时视觉大小不变；
 * - 蜂窝 / 网格 / 棱柱：地理米（棱柱可选像素），缩放时覆盖范围不变；
 * - 飞线：没有半径，用「弧高」占两端直线距离的百分比当参数。
 * 每种形态各记一套值，切换时各回各的。
 */
export type HeatShape = "heat" | "hexagon" | "grid" | "prism" | "link";

export type ShapeMeta = {
  key: HeatShape;
  name: string;
  /** 尺寸参数的显示名 */
  sizeLabel: string;
  sizeMin: number;
  sizeMax: number;
  sizeDefault: number;
  sizeUnit: string;
  heightMax: number;
  heightDefault: number;
  heightUnit: string;
  /** 有没有「高度」参数；飞线用弧高比例代替，不需要 */
  hasHeight: boolean;
  /** 有没有「透明度」参数；飞线的样式 schema 里没有这个键 */
  hasOpacity: boolean;
  /** 面板里的补充说明（可选） */
  hint?: string;
  /** 传给 Loca 的 unit */
  unit: "px" | "meter";
};

export const HEAT_SHAPES: Record<HeatShape, ShapeMeta> = {
  heat: {
    key: "heat",
    name: "热力",
    sizeLabel: "半径",
    sizeMin: 10,
    sizeMax: 60,
    sizeDefault: 32,
    sizeUnit: " px",
    heightMax: 150,
    heightDefault: 0,
    heightUnit: " px",
    hasHeight: true,
    hasOpacity: true,
    unit: "px",
  },
  hexagon: {
    key: "hexagon",
    name: "蜂窝",
    sizeLabel: "半径",
    sizeMin: 200,
    sizeMax: 3000,
    sizeDefault: 800,
    sizeUnit: " m",
    heightMax: 6000,
    heightDefault: 0,
    heightUnit: " m",
    hasHeight: true,
    hasOpacity: true,
    unit: "meter",
  },
  grid: {
    key: "grid",
    name: "网格",
    sizeLabel: "边长",
    sizeMin: 200,
    sizeMax: 3000,
    sizeDefault: 800,
    sizeUnit: " m",
    heightMax: 6000,
    heightDefault: 0,
    heightUnit: " m",
    hasHeight: true,
    hasOpacity: true,
    unit: "meter",
  },
  prism: {
    key: "prism",
    name: "棱柱",
    sizeLabel: "半径",
    sizeMin: 3,
    sizeMax: 24,
    sizeDefault: 8,
    sizeUnit: " px",
    heightMax: 600,
    heightDefault: 120,
    heightUnit: " px",
    hasHeight: true,
    hasOpacity: true,
    unit: "px",
  },
  link: {
    key: "link",
    name: "飞线",
    sizeLabel: "弧高",
    sizeMin: 5,
    sizeMax: 60,
    sizeDefault: 25,
    sizeUnit: " %",
    heightMax: 0,
    heightDefault: 0,
    heightUnit: " m",
    hasHeight: false,
    hasOpacity: false,
    // 数据只有单点，没有起终点；弧线是按数值最高的点做枢纽示意生成的
    hint: "当前数据没有起终点，弧线以数值最高的点为枢纽示意生成",
    unit: "px",
  },
};

/** 单点数据的形态：热力 / 蜂窝 / 网格 / 棱柱 */
export const HEAT_SHAPE_KEYS: HeatShape[] = [
  "heat",
  "hexagon",
  "grid",
  "prism",
];

/** 来回数据（起终点）的形态：只有飞线 */
export const LINK_SHAPE_KEYS: HeatShape[] = ["link"];

/** 每种形态各记一套尺寸/高度，切回来还是上次的值 */
export const DEFAULT_SIZES: Record<HeatShape, number> = {
  heat: HEAT_SHAPES.heat.sizeDefault,
  hexagon: HEAT_SHAPES.hexagon.sizeDefault,
  grid: HEAT_SHAPES.grid.sizeDefault,
  prism: HEAT_SHAPES.prism.sizeDefault,
  link: HEAT_SHAPES.link.sizeDefault,
};

export const DEFAULT_HEIGHTS: Record<HeatShape, number> = {
  heat: HEAT_SHAPES.heat.heightDefault,
  hexagon: HEAT_SHAPES.hexagon.heightDefault,
  grid: HEAT_SHAPES.grid.heightDefault,
  prism: HEAT_SHAPES.prism.heightDefault,
  link: HEAT_SHAPES.link.heightDefault,
};

/**
 * Loca 的 HeatMapLayer 吃 `gradient: {0.2: '#xxx'}`，
 * Hexagon / Grid / Prism / Link 只吃等距色带数组 `['#xxx', ...]`。
 * 同一个数据源，转成数组时按密度位置升序取色。
 */
export function gradientToColors(gradient: Record<number, string>): string[] {
  return Object.keys(gradient)
    .map(Number)
    .sort((a, b) => a - b)
    .map((key) => gradient[key]);
}
