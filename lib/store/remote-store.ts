import {
  clearLayerFeatures,
  createFeature as createFeatureApi,
  createLayer as createLayerApi,
  createSpace as createSpaceApi,
  deleteLayer as deleteLayerApi,
  deleteSpace as deleteSpaceApi,
  loadSpaces,
  setSpaceLayersVisible,
  updateLayer,
  updateSpace,
} from "@/lib/api/map";
import type { MapStore } from "./types";

/**
 * 已登录仓储：直接落到后端 /api/map/*。
 *
 * 这里只做「接口形态 → 仓储接口」的转接，所有契约转换（id 数字/字符串、
 * showFlag/visible、kind+geom）都在 lib/api/map.ts 里，这一层不重复处理。
 */
export function createRemoteStore(): MapStore {
  return {
    mode: "remote",

    load() {
      return loadSpaces();
    },

    createSpace(name) {
      return createSpaceApi({ name });
    },

    async renameSpace(id, name) {
      await updateSpace(id, { name });
    },

    async deleteSpace(id) {
      await deleteSpaceApi(id);
    },

    createLayer(spaceId, name, color) {
      return createLayerApi({ spaceId, name, color });
    },

    async renameLayer(id, name) {
      await updateLayer(id, { name });
    },

    async setLayerVisible(id, visible) {
      await updateLayer(id, { visible });
    },

    async setLayersVisible(spaceId, visible) {
      await setSpaceLayersVisible(spaceId, visible);
    },

    async deleteLayer(id) {
      await deleteLayerApi(id);
    },

    async clearLayer(id) {
      await clearLayerFeatures(id);
    },

    createFeature(layerId, feature) {
      return createFeatureApi({ layerId, feature });
    },
  };
}
