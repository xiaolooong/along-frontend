import {
  clearLayerFeatures,
  createFeature as createFeatureApi,
  createFeatures as createFeaturesApi,
  createLayer as createLayerApi,
  createSpace as createSpaceApi,
  deleteFeature as deleteFeatureApi,
  deleteLayer as deleteLayerApi,
  deleteSpace as deleteSpaceApi,
  loadSpaces,
  setSpaceLayersVisible,
  updateFeature as updateFeatureApi,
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
      const properties = {
        ...(feature.properties ?? {}),
        ...(feature.color ? { color: feature.color } : {}),
        ...(feature.visible === false ? { visible: false } : {}),
      };
      return createFeatureApi({
        layerId,
        feature,
        name: feature.name,
        properties,
      });
    },

    createFeatures(layerId, features) {
      return createFeaturesApi(
        layerId,
        features.map((feature) => ({
          layerId,
          feature,
          name: feature.name,
          properties: {
            ...(feature.properties ?? {}),
            ...(feature.color ? { color: feature.color } : {}),
            ...(feature.visible === false ? { visible: false } : {}),
          },
        })),
      );
    },

    async updateFeature(id, feature) {
      const properties = {
        ...(feature.properties ?? {}),
        ...(feature.color ? { color: feature.color } : {}),
        ...(feature.visible === false ? { visible: false } : {}),
      };
      await updateFeatureApi(id, { feature, name: feature.name, properties });
    },

    async renameFeature(id, name) {
      await updateFeatureApi(id, { name });
    },

    async setFeatureVisible(id, visible, properties) {
      await updateFeatureApi(id, {
        properties: { ...(properties ?? {}), visible },
      });
    },

    async setFeatureColor(id, color, properties) {
      await updateFeatureApi(id, {
        properties: { ...(properties ?? {}), color },
      });
    },

    async deleteFeature(id) {
      await deleteFeatureApi(id);
    },
  };
}
