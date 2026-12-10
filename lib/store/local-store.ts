import type { MapFeature } from "@/types/map-feature";
import { LAYER_COLORS, type MapLayer, type MapSpace } from "@/types/map-space";
import {
  GUEST_FEATURE_LIMIT,
  GUEST_LAYER_LIMIT,
  GUEST_SPACE_LIMIT,
  type MapStore,
  type NewFeature,
} from "./types";

/**
 * 游客仓储：整套空间 / 图层 / 要素存在 localStorage。
 *
 * 数据结构与后端返回的 MapSpace 完全一致（id 换成字符串 uuid），
 * 这样登录后可以直接按同样的形状遍历、逐条写进数据库。
 *
 * 写入策略很朴素：读全量 → 改内存 → 整体写回。数据量是个位数空间、
 * 上百个要素，整包几十 KB，没必要做增量。
 */

const STORAGE_KEY = "along.map.draft.v1";
/** 迁移期间草稿的暂存位：取走草稿时先挪到这里，成功再删，失败再挪回来 */
const CLAIM_KEY = "along.map.draft.migrating.v1";
/** 认领超过这个时间还没结果，就认为上次迁移中断了，把草稿还回去 */
const CLAIM_TTL = 5 * 60 * 1000;
const VERSION = 1;

interface LocalSnapshot {
  version: number;
  spaces: MapSpace[];
}

function emptySnapshot(): LocalSnapshot {
  return { version: VERSION, spaces: [] };
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

/** 旧草稿没有 visible / color 时从 properties 补出展示字段 */
function normalizeFeature(feature: MapFeature): MapFeature {
  const visible =
    feature.visible ?? (feature.properties?.visible !== false);
  const color =
    feature.color ??
    (typeof feature.properties?.color === "string"
      ? feature.properties.color
      : undefined);
  return { ...feature, visible, color };
}

function normalizeSpace(space: MapSpace): MapSpace {
  return {
    ...space,
    layers: space.layers.map((layer) => ({
      ...layer,
      features: layer.features.map(normalizeFeature),
    })),
  };
}

function read(): LocalSnapshot {
  if (typeof window === "undefined") return emptySnapshot();
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return emptySnapshot();
    const value = JSON.parse(raw) as Partial<LocalSnapshot> | null;
    if (!value || !Array.isArray(value.spaces)) return emptySnapshot();
    const spaces = (value.spaces as MapSpace[]).map(normalizeSpace);
    return { version: VERSION, spaces };
  } catch {
    // 内容坏了就当没有，不要让页面白屏
    return emptySnapshot();
  }
}

function write(snapshot: LocalSnapshot): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(
    STORAGE_KEY,
    JSON.stringify({ version: VERSION, spaces: snapshot.spaces }),
  );
}

function mutate<T>(fn: (snapshot: LocalSnapshot) => T): T {
  const snapshot = read();
  const result = fn(snapshot);
  write(snapshot);
  return result;
}

let seq = 0;

function uid(prefix: string): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  seq += 1;
  return `${prefix}-${Date.now().toString(36)}-${seq.toString(36)}`;
}

function findSpace(snapshot: LocalSnapshot, spaceId: string): MapSpace {
  const space = snapshot.spaces.find((item) => item.id === spaceId);
  if (!space) throw new Error("空间不存在，可能已在别的标签页删除");
  return space;
}

function findLayer(
  snapshot: LocalSnapshot,
  layerId: string,
): { space: MapSpace; layer: MapLayer } {
  for (const space of snapshot.spaces) {
    const layer = space.layers.find((item) => item.id === layerId);
    if (layer) return { space, layer };
  }
  throw new Error("图层不存在，可能已在别的标签页删除");
}

function findFeature(
  snapshot: LocalSnapshot,
  featureId: string,
): { space: MapSpace; layer: MapLayer; index: number } {
  for (const space of snapshot.spaces) {
    for (const layer of space.layers) {
      const index = layer.features.findIndex((item) => item.id === featureId);
      if (index >= 0) return { space, layer, index };
    }
  }
  throw new Error("要素不存在，可能已在别的标签页删除");
}

/** 本地是否存在待迁移的草稿（迁移进行中的不算） */
export function hasLocalDraft(): boolean {
  return read().spaces.length > 0;
}

/** 只读副本，别处要预览草稿时用 */
export function readLocalDraft(): MapSpace[] {
  return clone(read().spaces);
}

/** 迁移成功后清空本地 */
export function clearLocalDraft(): void {
  if (typeof window === "undefined") return;
  window.localStorage.removeItem(STORAGE_KEY);
}

/** 读暂存位 */
function readClaim(): { id?: string; at?: number; spaces?: MapSpace[] } | null {
  if (typeof window === "undefined") return null;
  const raw = window.localStorage.getItem(CLAIM_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as { id?: string; at?: number; spaces?: MapSpace[] };
  } catch {
    return null;
  }
}

/**
 * 原子地取走本地草稿。
 *
 * 难点在「跨上下文」：同一页面的 StrictMode 双次 effect 靠同步读改写就能挡住，
 * 但两个标签页 / 两次文档加载是两个 JS 线程，localStorage 的「读 → 写」序列
 * 不是原子的，可能都读到同一份草稿。所以这里用「写入 → 让出一次事件循环 →
 * 回读校验 id」：最后写入者才算赢，输的一方直接放弃。
 *
 * 拿不到返回 null。
 */
export async function claimLocalDraft(): Promise<MapSpace[] | null> {
  if (typeof window === "undefined") return null;

  const existing = readClaim();
  if (existing) {
    const inFlight =
      typeof existing.at === "number" && Date.now() - existing.at < CLAIM_TTL;
    // 有别的上下文正在导入，别抢
    if (inFlight) return null;
    // 上次迁移中断了：把草稿还回去，再重新走一遍
    if (Array.isArray(existing.spaces) && existing.spaces.length > 0) {
      write({ version: VERSION, spaces: existing.spaces });
    }
    window.localStorage.removeItem(CLAIM_KEY);
  }

  const draft = read().spaces;
  if (draft.length === 0) return null;

  const claimId = uid("claim");
  window.localStorage.setItem(
    CLAIM_KEY,
    JSON.stringify({ id: claimId, at: Date.now(), spaces: draft }),
  );
  window.localStorage.removeItem(STORAGE_KEY);

  // 让出一次事件循环：并发的另一个上下文如果也写了，暂存位里的 id 就不是自己的
  await new Promise((resolve) => setTimeout(resolve, 0));

  const current = readClaim();
  if (!current || current.id !== claimId) return null;

  return clone(draft);
}

/** 迁移失败：草稿原样还回本地，下次进来还能重试 */
export function releaseLocalDraft(spaces: MapSpace[]): void {
  if (typeof window === "undefined") return;
  write({ version: VERSION, spaces });
  window.localStorage.removeItem(CLAIM_KEY);
}

/** 迁移成功：暂存位里的草稿可以扔了 */
export function commitLocalDraft(): void {
  if (typeof window === "undefined") return;
  window.localStorage.removeItem(CLAIM_KEY);
}

export function createLocalStore(): MapStore {
  return {
    mode: "local",

    async load() {
      return clone(read().spaces);
    },

    async createSpace(name) {
      return mutate((snapshot) => {
        // 页面入口处已经拦过一次，这里再兜一层：游客上限对任何调用方都成立
        if (snapshot.spaces.length >= GUEST_SPACE_LIMIT) {
          throw new Error("登录后才能继续新增地图空间");
        }
        const space: MapSpace = { id: uid("s"), name, layers: [] };
        snapshot.spaces.push(space);
        return clone(space);
      });
    },

    async renameSpace(id, name) {
      mutate((snapshot) => {
        findSpace(snapshot, id).name = name;
      });
    },

    async deleteSpace(id) {
      mutate((snapshot) => {
        snapshot.spaces = snapshot.spaces.filter((space) => space.id !== id);
      });
    },

    async createLayer(spaceId, name, color) {
      return mutate((snapshot) => {
        const space = findSpace(snapshot, spaceId);
        // 兜底：页面入口已经拦过，这里保证任何调用方都越不过游客上限
        if (space.layers.length >= GUEST_LAYER_LIMIT) {
          throw new Error("登录后才能继续新增图层");
        }
        const layer: MapLayer = {
          id: uid("l"),
          name,
          color:
            color ?? LAYER_COLORS[space.layers.length % LAYER_COLORS.length],
          visible: true,
          features: [],
        };
        space.layers.push(layer);
        return clone(layer);
      });
    },

    async renameLayer(id, name) {
      mutate((snapshot) => {
        findLayer(snapshot, id).layer.name = name;
      });
    },

    async setLayerVisible(id, visible) {
      mutate((snapshot) => {
        findLayer(snapshot, id).layer.visible = visible;
      });
    },

    async setLayersVisible(spaceId, visible) {
      mutate((snapshot) => {
        const space = findSpace(snapshot, spaceId);
        for (const layer of space.layers) layer.visible = visible;
      });
    },

    async deleteLayer(id) {
      mutate((snapshot) => {
        const { space } = findLayer(snapshot, id);
        space.layers = space.layers.filter((layer) => layer.id !== id);
      });
    },

    async clearLayer(id) {
      mutate((snapshot) => {
        findLayer(snapshot, id).layer.features = [];
      });
    },

    async createFeature(layerId, feature: NewFeature) {
      return mutate((snapshot) => {
        const { layer } = findLayer(snapshot, layerId);
        if (layer.features.length >= GUEST_FEATURE_LIMIT) {
          throw new Error("登录后才能继续新增要素");
        }
        const visible = feature.visible ?? true;
        const color = feature.color ?? layer.color;
        const properties =
          visible === false
            ? { ...(feature.properties ?? {}), visible }
            : feature.properties;
        const saved: MapFeature =
          feature.kind === "point"
            ? {
                id: uid("f"),
                name: feature.name,
                color,
                visible,
                properties,
                kind: "point",
                coord: feature.coord,
              }
            : {
                id: uid("f"),
                name: feature.name,
                color,
                visible,
                properties,
                kind: feature.kind,
                path: feature.path,
              };
        layer.features.push(saved);
        return clone(saved);
      });
    },

    async createFeatures() {
      // 要素导入只对登录用户开放；游客入口会在页面层直接拦住。
      throw new Error("要素导入仅支持登录后使用");
    },

    async updateFeature(id, feature) {
      mutate((snapshot) => {
        const { layer, index } = findFeature(snapshot, id);
        // id 沿用原来的，kind 不变，只换几何；没传的字段保留原值
        const existing = layer.features[index];
        const name = feature.name ?? existing.name;
        const color = feature.color ?? existing.color;
        const visible = feature.visible ?? existing.visible ?? true;
        const properties = feature.properties ?? existing.properties;
        layer.features[index] =
          feature.kind === "point"
            ? {
                id,
                name,
                color,
                visible,
                properties,
                kind: "point",
                coord: feature.coord,
              }
            : {
                id,
                name,
                color,
                visible,
                properties,
                kind: feature.kind,
                path: feature.path,
              };
      });
    },

    async renameFeature(id, name) {
      mutate((snapshot) => {
        const { layer, index } = findFeature(snapshot, id);
        layer.features[index] = { ...layer.features[index], name };
      });
    },

    async setFeatureVisible(id, visible, properties) {
      mutate((snapshot) => {
        const { layer, index } = findFeature(snapshot, id);
        const feature = layer.features[index];
        layer.features[index] = {
          ...feature,
          visible,
          properties: { ...(properties ?? feature.properties ?? {}), visible },
        };
      });
    },

    async setFeatureColor(id, color, properties) {
      mutate((snapshot) => {
        const { layer, index } = findFeature(snapshot, id);
        const feature = layer.features[index];
        layer.features[index] = {
          ...feature,
          color,
          properties: { ...(properties ?? feature.properties ?? {}), color },
        };
      });
    },

    async deleteFeature(id) {
      mutate((snapshot) => {
        const { layer, index } = findFeature(snapshot, id);
        layer.features.splice(index, 1);
      });
    },
  };
}
