import { request, RequestError, type RequestOptions } from "@/lib/request";
import type { MapFeature } from "@/types/map-feature";
import type { MapLayer, MapSpace } from "@/types/map-space";

/**
 * 地图空间接口层。
 *
 * 这一层只做两件事：拼 URL / 请求体，以及「后端契约 ↔ 前端模型」的转换。
 * 转换的原因是两边有意不同：
 *
 *   | 维度 | 后端（map_space.sql） | 前端（types/map-space.ts） |
 *   |------|----------------------|---------------------------|
 *   | id   | bigint / Long        | string（AmapMap 拿它当覆盖物 key） |
 *   | 显隐 | show_flag / showFlag | visible |
 *   | 几何 | kind 1/2/3 + geom 数组 | 可辨识联合 point/line/area |
 *
 * 组件里不该出现 showFlag、kind 数字或 Number(id) 这类细节，
 * 全部收在这里；哪天后端改字段名，只改这一个文件。
 */

/* ============================ 后端契约（wire） ============================ */

/** 要素类型约定：1-点 / 2-线 / 3-面（库不校验，别处可能出现别的值） */
type ApiFeatureKind = 1 | 2 | 3;

interface ApiFeature {
  id: number;
  layerId: number;
  kind: number;
  name: string | null;
  /** [[经度, 纬度], ...]，GCJ-02 */
  geom: unknown;
  properties: unknown;
  sort: number;
  createTime: string;
  updateTime: string;
}

interface ApiLayer {
  id: number;
  spaceId: number;
  name: string;
  color: string;
  showFlag: boolean;
  sort: number;
  featureCount: number;
  /** 只有空间详情接口会带上 */
  features?: ApiFeature[];
}

interface ApiSpace {
  id: number;
  name: string;
  description: string | null;
  /** { center: [lng, lat], zoom }，可空 */
  viewport: unknown;
  sort: number;
  layerCount: number;
  featureCount: number;
  /** 只有空间详情接口会带上 */
  layers?: ApiSpaceLayer[];
}

/** 详情接口里 layers 的元素类型（与 ApiLayer 同构，单独起名只为可读性） */
type ApiSpaceLayer = ApiLayer;

/* ============================== 前端出入参 ============================== */

/** 默认视野：打开空间时用它定视野，和要素是两回事 */
export interface SpaceViewport {
  center: [number, number];
  zoom: number;
}

/** 列表用的空间摘要，不含图层明细 */
export interface SpaceSummary {
  id: string;
  name: string;
  layerCount: number;
  featureCount: number;
}

export interface CreateSpacePayload {
  name: string;
  description?: string;
  viewport?: SpaceViewport | null;
}

export interface UpdateSpacePayload {
  name?: string;
  description?: string;
  /** 传 {} 表示清空（后端约定），传 undefined 表示不动 */
  viewport?: SpaceViewport | Record<string, never>;
}

export interface CreateLayerPayload {
  spaceId: string;
  name: string;
  /** 不传时后端按图层序号从默认色板取色 */
  color?: string;
}

export interface UpdateLayerPayload {
  name?: string;
  color?: string;
  /** 对外用 visible，发出去时转成 showFlag */
  visible?: boolean;
}

/** 去掉 id 与图层注入的 color，剩下的就是「要画的东西」 */
type DistributiveOmit<T, K extends PropertyKey> = T extends unknown
  ? Omit<T, K>
  : never;

export type DraftFeature = DistributiveOmit<MapFeature, "id" | "color">;

export interface CreateFeaturePayload {
  layerId: string;
  feature: DraftFeature;
  name?: string;
  properties?: unknown;
}

export interface UpdateFeaturePayload {
  name?: string;
  feature?: DraftFeature;
  properties?: unknown;
  sort?: number;
}

/* ============================== 转换函数 ============================== */

/** 前端 id 是字符串，发请求前必须能还原成正整数；不是就说明调用方传错了 */
function toApiId(id: string, what: string): number {
  const value = Number(id);
  if (!Number.isInteger(value) || value <= 0) {
    throw new RequestError(`${what} id 不合法：${id}`, 0);
  }
  return value;
}

function isCoord(value: unknown): value is [number, number] {
  return (
    Array.isArray(value) &&
    value.length >= 2 &&
    typeof value[0] === "number" &&
    typeof value[1] === "number"
  );
}

/** properties 是扩展 JSON；只接受对象，数组 / 字符串当作没传 */
function toProperties(value: unknown): Record<string, unknown> | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return undefined;
  }
  return value as Record<string, unknown>;
}

function toCoordList(geom: unknown): [number, number][] | null {
  if (!Array.isArray(geom) || geom.length === 0) return null;
  const path: [number, number][] = [];
  for (const item of geom) {
    if (!isCoord(item)) return null;
    path.push([item[0], item[1]]);
  }
  return path;
}

/**
 * 后端要素 → 前端要素。
 *
 * kind 不认识（库里不校验枚举，可能有人写 99）或 geom 结构不对时返回 null，
 * 由调用方决定是丢弃还是报错：列表里丢掉一个坏行不影响整页，
 * 但刚写完就读不出来，说明数据真的坏了，应该报错。
 */
function toFeature(api: ApiFeature): MapFeature | null {
  const path = toCoordList(api.geom);
  if (!path) return null;

  const id = String(api.id);
  const name = api.name ?? undefined;
  const properties = toProperties(api.properties);
  const visible = properties?.visible !== false;
  const color =
    typeof properties?.color === "string" ? properties.color : undefined;
  if (api.kind === 1) {
    return { id, name, color, visible, properties, kind: "point", coord: path[0] };
  }
  if (api.kind === 2) {
    return { id, name, color, visible, properties, kind: "line", path };
  }
  if (api.kind === 3) {
    return { id, name, color, visible, properties, kind: "area", path };
  }
  return null;
}

function toRequiredFeature(api: ApiFeature): MapFeature {
  const feature = toFeature(api);
  if (!feature) {
    throw new RequestError(
      `要素 ${api.id} 的几何无法识别（kind=${api.kind}）`,
      0,
      api,
    );
  }
  return feature;
}

function toLayer(api: ApiLayer): MapLayer {
  return {
    id: String(api.id),
    name: api.name,
    color: api.color,
    visible: api.showFlag,
    features: (api.features ?? [])
      .map(toFeature)
      .filter((feature): feature is MapFeature => feature !== null),
  };
}

function toSpace(api: ApiSpace): MapSpace {
  return {
    id: String(api.id),
    name: api.name,
    layers: (api.layers ?? []).map(toLayer),
  };
}

function toSummary(api: ApiSpace): SpaceSummary {
  return {
    id: String(api.id),
    name: api.name,
    layerCount: api.layerCount,
    featureCount: api.featureCount,
  };
}

/** 前端要素 → 后端 kind + geom；点也统一成「一个顶点的数组」 */
function toApiGeom(feature: DraftFeature): {
  kind: ApiFeatureKind;
  geom: [number, number][];
} {
  if (feature.kind === "point") {
    return { kind: 1, geom: [[feature.coord[0], feature.coord[1]]] };
  }
  return {
    kind: feature.kind === "line" ? 2 : 3,
    geom: feature.path.map((point) => [point[0], point[1]] as [number, number]),
  };
}

/* =============================== 空间 =============================== */

/** 空间列表：只有摘要，图层明细要调 getSpace */
export async function listSpaces(
  options?: RequestOptions,
): Promise<SpaceSummary[]> {
  const spaces = await request.get<ApiSpace[]>("/map/spaces", options);
  return spaces.map(toSummary);
}

/** 空间详情：一次带回全部图层与要素，地图页初始化只需要这一个请求（每个空间一次） */
export async function getSpace(
  id: string,
  options?: RequestOptions,
): Promise<MapSpace> {
  const space = await request.get<ApiSpace>(
    `/map/spaces/${toApiId(id, "空间")}`,
    options,
  );
  return toSpace(space);
}

/**
 * 一次拉全部空间及其图层。
 *
 * 列表接口不返回 layers，所以是 1 + N 次请求。空间是业务场景级别的数据，
 * 数量在个位数，不值得为此加一个新接口。
 */
export async function loadSpaces(options?: RequestOptions): Promise<MapSpace[]> {
  const summaries = await listSpaces(options);
  return Promise.all(summaries.map((item) => getSpace(item.id, options)));
}

export async function createSpace(
  payload: CreateSpacePayload,
  options?: RequestOptions,
): Promise<MapSpace> {
  const space = await request.post<ApiSpace>("/map/spaces", payload, options);
  return toSpace(space);
}

/** 返回值不含图层明细，调用方拿到后自己 patch 本地状态即可 */
export async function updateSpace(
  id: string,
  payload: UpdateSpacePayload,
  options?: RequestOptions,
): Promise<SpaceSummary> {
  const space = await request.put<ApiSpace>(
    `/map/spaces/${toApiId(id, "空间")}`,
    payload,
    options,
  );
  return toSummary(space);
}

export async function deleteSpace(
  id: string,
  options?: RequestOptions,
): Promise<void> {
  await request.delete<void>(`/map/spaces/${toApiId(id, "空间")}`, options);
}

/** 批量显隐：返回被改动的图层数 */
export async function setSpaceLayersVisible(
  spaceId: string,
  visible: boolean,
  options?: RequestOptions,
): Promise<number> {
  return request.put<number>(
    `/map/spaces/${toApiId(spaceId, "空间")}/layers/show-flag`,
    { showFlag: visible },
    options,
  );
}

/* =============================== 图层 =============================== */

export async function createLayer(
  payload: CreateLayerPayload,
  options?: RequestOptions,
): Promise<MapLayer> {
  const layer = await request.post<ApiLayer>(
    "/map/layers",
    {
      spaceId: toApiId(payload.spaceId, "空间"),
      name: payload.name,
      color: payload.color,
    },
    options,
  );
  return toLayer(layer);
}

export async function updateLayer(
  id: string,
  payload: UpdateLayerPayload,
  options?: RequestOptions,
): Promise<void> {
  await request.put<ApiLayer>(
    `/map/layers/${toApiId(id, "图层")}`,
    {
      name: payload.name,
      color: payload.color,
      // undefined 会被 JSON.stringify 丢掉，正好等于「不修改」
      showFlag: payload.visible,
    },
    options,
  );
}

export async function deleteLayer(
  id: string,
  options?: RequestOptions,
): Promise<void> {
  await request.delete<void>(`/map/layers/${toApiId(id, "图层")}`, options);
}

/** 清空图层内要素：返回删除条数 */
export async function clearLayerFeatures(
  id: string,
  options?: RequestOptions,
): Promise<number> {
  return request.delete<number>(
    `/map/layers/${toApiId(id, "图层")}/features`,
    options,
  );
}

/* =============================== 要素 =============================== */

export async function createFeature(
  payload: CreateFeaturePayload,
  options?: RequestOptions,
): Promise<MapFeature> {
  const { kind, geom } = toApiGeom(payload.feature);
  const feature = await request.post<ApiFeature>(
    "/map/features",
    {
      layerId: toApiId(payload.layerId, "图层"),
      kind,
      geom,
      name: payload.name ?? payload.feature.name,
      properties: payload.properties ?? payload.feature.properties,
    },
    options,
  );
  return toRequiredFeature(feature);
}

/** 批量新建要素：同一图层、最多 500 条，由后端按数组顺序分配 sort */
export async function createFeatures(
  layerId: string,
  payloads: CreateFeaturePayload[],
  options?: RequestOptions,
): Promise<MapFeature[]> {
  const items = payloads.map((payload) => {
    const { kind, geom } = toApiGeom(payload.feature);
    return {
      kind,
      geom,
      name: payload.name ?? payload.feature.name,
      properties: payload.properties ?? payload.feature.properties,
    };
  });
  const features = await request.post<ApiFeature[]>(
    "/map/features/batch",
    {
      layerId: toApiId(layerId, "图层"),
      items,
    },
    options,
  );
  return features.map(toRequiredFeature);
}

export async function updateFeature(
  id: string,
  payload: UpdateFeaturePayload,
  options?: RequestOptions,
): Promise<void> {
  await request.put<ApiFeature>(
    `/map/features/${toApiId(id, "要素")}`,
    {
      name: payload.name ?? payload.feature?.name,
      geom: payload.feature ? toApiGeom(payload.feature).geom : undefined,
      properties: payload.properties ?? payload.feature?.properties,
      sort: payload.sort,
    },
    options,
  );
}

export async function deleteFeature(
  id: string,
  options?: RequestOptions,
): Promise<void> {
  await request.delete<void>(`/map/features/${toApiId(id, "要素")}`, options);
}
