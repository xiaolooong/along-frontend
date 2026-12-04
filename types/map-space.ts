import type { MapFeature } from "@/types/map-feature";

/** 图层：空间内的分组单位，也是绘制与显隐的最小单位 */
export type MapLayer = {
  id: string;
  name: string;
  /** 该图层要素的渲染色；地图画布不认 oklch，这里存 sRGB */
  color: string;
  /** 显隐只管渲染，不动数据 */
  visible: boolean;
  features: MapFeature[];
};

/** 地图空间：最外层容器，对应一个业务场景；空间之间数据完全隔离 */
export type MapSpace = {
  id: string;
  name: string;
  layers: MapLayer[];
};

/** 图层色板：新增图层按序号取色，用满后从头循环 */
export const LAYER_COLORS = [
  "#0485F7",
  "#16A34A",
  "#C2410C",
  "#7C3AED",
  "#0F766E",
];

/** 空间内所有图层的要素总数，用于空间行的计数 */
export function countFeatures(space: MapSpace): number {
  return space.layers.reduce((total, layer) => total + layer.features.length, 0);
}
