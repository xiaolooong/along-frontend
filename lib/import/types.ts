import type { MapFeature } from "@/types/map-feature";
import type { MapLayer, MapSpace } from "@/types/map-space";
import type { NewFeature } from "@/lib/store/types";

/** 导入支持的点 / 线 / 面。类型列必填，不再按行数推断。 */
export type ImportKind = "point" | "line" | "area";

export type ImportBadItem = {
  /** Excel 行号（含表头，从 1 开始） */
  rows: number[];
  /** 线 / 面组名；点为「第 N 行」 */
  group?: string;
  message: string;
};

export type ImportFeaturePlan = {
  kind: ImportKind;
  /** 线 / 面必填；点可空 */
  name?: string;
  rows: number[];
  feature: NewFeature;
};

export type ImportLayerPlan = {
  name: string;
  /** 命中已有图层时带 id；新建时为空 */
  existingLayerId?: string;
  /** 已有图层色 / 新建图层的轮转色 */
  color: string;
  isNew: boolean;
  hidden: boolean;
  features: ImportFeaturePlan[];
};

export type ParsedImport = {
  fileName: string;
  layers: ImportLayerPlan[];
  totalFeatures: number;
  pointCount: number;
  lineCount: number;
  areaCount: number;
  duplicates: number;
  badItems: ImportBadItem[];
  newLayerNames: string[];
  hiddenLayerNames: string[];
};

export type ImportCommitLayer = {
  layer: MapLayer;
  features: MapFeature[];
  isNew: boolean;
};

export type ImportCommitFailure = {
  layerName: string;
  rows: number[];
  message: string;
};

export type ImportCommitResult = {
  layers: ImportCommitLayer[];
  total: number;
  written: number;
  failures: ImportCommitFailure[];
  stopped: boolean;
};

export type ImportProgress = {
  done: number;
  total: number;
};

/** 当前空间里同名图层的数量；导入前用来拦住歧义 */
export function countLayersByName(space: MapSpace, name: string): number {
  return space.layers.filter((layer) => layer.name.trim() === name).length;
}
