import type { MapFeature } from "@/types/map-feature";
import type { MapLayer, MapSpace } from "@/types/map-space";

/**
 * 地图数据的仓储接口。
 *
 * 页面只认这个接口，不关心数据落在浏览器还是数据库：
 * 游客走 localStore（localStorage），已登录走 remoteStore（/api/map/*）。
 * 两种实现的返回值形状完全一致，所以 UI 代码一行都不用分叉。
 */

/** 存到哪儿 */
export type StoreMode = "local" | "remote";

/**
 * 游客能建几个地图空间。
 *
 * 未登录的数据只活在浏览器里，跨不了设备也备份不了，所以只给一个空间试手；
 * 想继续建就得登录。上限只拦「新增」，已经存在的草稿（含历史上建多的）照常读取。
 */
export const GUEST_SPACE_LIMIT = 1;

/** 游客每个空间最多几个图层 */
export const GUEST_LAYER_LIMIT = 3;

/** 游客每个图层最多几个要素（点 / 线 / 面合计） */
export const GUEST_FEATURE_LIMIT = 5;

/** 新建 / 更新要素时传的东西：去掉 id，也不带图层注入的 color */
export type NewFeature = (
  | { kind: "point"; coord: [number, number] }
  | { kind: "line" | "area"; path: [number, number][] }
) & {
  /** 用户命名的要素名称；为空时由列表给兜底名 */
  name?: string;
  /** 要素色号；缺省回落到图层色 */
  color?: string;
  /** 是否渲染；缺省 true */
  visible?: boolean;
  /** 后端扩展属性；可见性 / 色号使用保留键 */
  properties?: Record<string, unknown>;
};

export interface MapStore {
  readonly mode: StoreMode;

  /** 一次性取回全部空间，含图层与要素 */
  load(): Promise<MapSpace[]>;

  createSpace(name: string): Promise<MapSpace>;
  renameSpace(id: string, name: string): Promise<void>;
  deleteSpace(id: string): Promise<void>;

  /** color 不传时按空间内已有图层数轮转色板 */
  createLayer(spaceId: string, name: string, color?: string): Promise<MapLayer>;
  renameLayer(id: string, name: string): Promise<void>;
  setLayerVisible(id: string, visible: boolean): Promise<void>;
  /** 整个空间批量显隐 */
  setLayersVisible(spaceId: string, visible: boolean): Promise<void>;
  deleteLayer(id: string): Promise<void>;
  /** 清空图层里的要素，保留图层本身 */
  clearLayer(id: string): Promise<void>;

  createFeature(layerId: string, feature: NewFeature): Promise<MapFeature>;
  /** 批量新建要素；导入用，同一图层最多 500 条一批 */
  createFeatures(
    layerId: string,
    features: NewFeature[],
  ): Promise<MapFeature[]>;
  /** 改已存在要素的几何；kind 不变 */
  updateFeature(id: string, feature: NewFeature): Promise<void>;
  /** 只改要素名称，不动几何 */
  renameFeature(id: string, name: string): Promise<void>;
  /** 只改要素显隐；properties 用于保留其它扩展字段 */
  setFeatureVisible(
    id: string,
    visible: boolean,
    properties?: Record<string, unknown>,
  ): Promise<void>;
  /** 只改要素色号；properties 用于保留其它扩展字段 */
  setFeatureColor(
    id: string,
    color: string,
    properties?: Record<string, unknown>,
  ): Promise<void>;
  /** 删掉单个要素（清空整层用 clearLayer） */
  deleteFeature(id: string): Promise<void>;
}

/** 把带 id 的要素还原成「要画的东西」，用于再次提交 */
export function toNewFeature(feature: MapFeature): NewFeature {
  const base: NewFeature =
    feature.kind === "point"
      ? { kind: "point", coord: feature.coord }
      : { kind: feature.kind, path: feature.path };
  if (feature.name) base.name = feature.name;
  if (feature.color) base.color = feature.color;
  if (feature.visible !== undefined) base.visible = feature.visible;
  if (feature.properties) base.properties = feature.properties;
  return base;
}
