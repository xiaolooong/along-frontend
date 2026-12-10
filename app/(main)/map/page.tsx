"use client";

import { useEffect, useMemo, useState } from "react";
import { Layers } from "lucide-react";
import AmapMap from "@/components/map/AmapMap";
import MapCoordPanel from "@/components/map/MapCoordPanel";
import MapThemePicker from "@/components/map/MapThemePicker";
import MapToolbar from "@/components/map/MapToolbar";
import MapSpacePanel, {
  type MapSpaceActions,
} from "@/components/map/MapSpacePanel";
import FeatureDialog from "@/components/map/FeatureDialog";
import DistrictPickerDialog from "@/components/map/DistrictPickerDialog";
import ImportFeaturesDialog from "@/components/map/ImportFeaturesDialog";
import { useAuth } from "@/lib/hooks/use-auth";
import {
  loadDistrictBoundary,
  type DistrictSummary,
} from "@/lib/amap/district";
import { resolveStore } from "@/lib/store";
import { commitImport } from "@/lib/import/commit";
import type {
  ImportCommitResult,
  ImportProgress,
  ParsedImport,
} from "@/lib/import/types";
import {
  GUEST_FEATURE_LIMIT,
  GUEST_LAYER_LIMIT,
  GUEST_SPACE_LIMIT,
  toNewFeature,
  type MapStore,
} from "@/lib/store/types";
import { showMessage } from "@/lib/toast";
import type { MapLayer, MapSpace } from "@/types/map-space";
import {
  featureDisplayName,
  featurePoints,
  type DrawTool,
  type LngLat,
  type MapFeature,
} from "@/types/map-feature";

// 绘制中的操作提示：只在工具激活时出现，随工具切换
const TOOL_HINT: Record<Exclude<DrawTool, null>, string> = {
  point: "单击落点，可连续标记，Esc 退出",
  line: "单击加节点，双击结束，Esc 取消",
  area: "单击加节点，双击闭合，Esc 取消",
};

/** 命名弹窗的两种来源：刚画完的要素 / 已有要素重命名 */
type NameTarget =
  | { mode: "create"; layerId: string; feature: MapFeature }
  | { mode: "rename"; layerId: string; feature: MapFeature };

export default function MapPage() {
  // 指针所在的 GCJ-02 经纬度；地图就绪前为 null，浮窗不渲染
  const [coord, setCoord] = useState<[number, number] | null>(null);
  // 当前绘制工具
  const [tool, setTool] = useState<DrawTool>(null);
  // 一次性提示（没有图层就点工具之类），2.4s 后自己消失
  const [notice, setNotice] = useState<string | null>(null);

  // 数据仓储：未登录是浏览器本地，登录后是数据库。页面只认接口，不关心落在哪
  const [store, setStore] = useState<MapStore | null>(null);

  // 只读登录态：登录 / 退出都要换仓储重载。弹窗与退出登录归 AppShell 管
  const { session } = useAuth();

  // 空间 / 图层 / 要素是页面的唯一数据源，初始为空，载入后自动选中第一个空间
  const [spaces, setSpaces] = useState<MapSpace[]>([]);
  const [activeSpaceId, setActiveSpaceId] = useState<string | null>(null);
  const [activeLayerId, setActiveLayerId] = useState<string | null>(null);
  // 当前选中的要素；地图覆盖物和左侧列表共用这一份状态
  const [selectedFeatureId, setSelectedFeatureId] = useState<string | null>(
    null,
  );
  // 命名弹窗的目标：新建要素时带临时几何，重命名时带原要素
  const [nameTarget, setNameTarget] = useState<NameTarget | null>(null);
  // 行政区选择弹窗
  const [districtOpen, setDistrictOpen] = useState(false);
  // 要素 Excel 导入弹窗
  const [importOpen, setImportOpen] = useState(false);
  // 导入行政区后的一次性定位；spaceId 用于切空间时自动让位给空间视野
  const [mapFocus, setMapFocus] = useState<{
    key: string;
    bounds: [[number, number], [number, number]];
    spaceId: string | null;
  } | null>(null);

  const activeSpace = spaces.find((space) => space.id === activeSpaceId) ?? null;
  const activeLayer =
    activeSpace?.layers.find((layer) => layer.id === activeLayerId) ?? null;

  // 游客的上限都不分登录态、只看仓储模式：token 过期被后端退回本地时，
  // 实际存的地方就是浏览器，上限也该跟着生效。
  // 空间：全局 1 个；图层：每个空间 3 个；要素：每个图层 5 个（点 / 线 / 面合计）。
  const guestSpaceLimitReached =
    store?.mode === "local" && spaces.length >= GUEST_SPACE_LIMIT;
  const guestFeatureLimitReached =
    store?.mode === "local" &&
    (activeLayer?.features.length ?? 0) >= GUEST_FEATURE_LIMIT;

  /** 某个空间还能不能加图层（已登录不限） */
  const canAddLayer = (spaceId: string): boolean => {
    if (store?.mode !== "local") return true;
    const space = spaces.find((item) => item.id === spaceId);
    return (space?.layers.length ?? 0) < GUEST_LAYER_LIMIT;
  };

  // 交给地图的是「当前空间里可见图层」的要素，颜色在这里注入。
  // 空间之间互相隔离：切走之后，别的空间的要素不再画在图上。
  const features = useMemo<MapFeature[]>(() => {
    if (!activeSpace) return [];
    const out: MapFeature[] = [];
    for (const layer of activeSpace.layers) {
      if (!layer.visible) continue;
      for (const feature of layer.features) {
        // 图层显隐是总开关；要素自己的 visible 再单独控制这一条
        if (feature.visible === false) continue;
        out.push({ ...feature, color: feature.color ?? layer.color });
      }
    }
    // 命名弹窗打开时先把刚画完的要素预览出来；取消命名就消失
    if (nameTarget?.mode === "create") {
      const owner = activeSpace.layers.find(
        (layer) => layer.id === nameTarget.layerId,
      );
      if (owner?.visible) {
        out.push({ ...nameTarget.feature, color: owner.color });
      }
    }
    return out;
  }, [activeSpace, nameTarget]);

  // 切空间就把视野跳到该空间可见要素的范围；没有可见要素返回 null，地图不动
  const spaceFocus = useMemo(() => {
    if (!activeSpace) return null;
    const bounds = spaceBounds(activeSpace);
    return bounds ? { key: activeSpace.id, bounds } : null;
  }, [activeSpace]);

  // 刚导入的行政区优先于空间视野；切空间后自动回落到空间视野
  const focus =
    mapFocus && mapFocus.spaceId === activeSpaceId ? mapFocus : spaceFocus;

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 2400);
    return () => clearTimeout(timer);
  }, [notice]);

  // 决定用本地还是数据库，然后把数据拉回来。
  // 已登录时 resolveStore 会顺手把本地草稿导进账号（成功后清空本地）。
  // 依赖 token：登录 / 退出都要换仓储重载，否则页面还停在旧数据上。
  useEffect(() => {
    let alive = true;

    (async () => {
      try {
        const resolved = await resolveStore();
        const data = await resolved.store.load();
        if (!alive) return;

        setStore(resolved.store);
        setSpaces(data);
        const first = data[0] ?? null;
        setActiveSpaceId(first?.id ?? null);
        setActiveLayerId(first?.layers[0]?.id ?? null);
        // 数据源变了（登录 / 退出 / 重新加载），未完成的选中、命名和绘制都作废
        setSelectedFeatureId(null);
        setNameTarget(null);
        setTool(null);
        setMapFocus(null);

        // 导入结果走全局提示：首页没有地图视图，用行内 notice 会看不见
        if (resolved.migrated && resolved.migrated.spaces > 0) {
          const { spaces: s, layers: l, features: f } = resolved.migrated;
          showMessage(
            "success",
            `已把本地 ${s} 个空间 / ${l} 个图层 / ${f} 个要素导入账号`,
          );
        } else if (resolved.migrationError) {
          showMessage("error", "本地数据导入账号失败，草稿仍保留在浏览器");
        }
      } catch (error) {
        if (alive) setNotice(messageOf(error, "地图数据加载失败"));
      }
    })();

    return () => {
      alive = false;
    };
  }, [session?.tokenValue]);

  /** 改某个空间的字段 */
  const patchSpace = (id: string, patch: (space: MapSpace) => MapSpace) =>
    setSpaces((prev) =>
      prev.map((space) => (space.id === id ? patch(space) : space)),
    );

  /** 改某个图层的字段（图层 id 全局唯一，不必先定位空间） */
  const patchLayer = (id: string, patch: (layer: MapLayer) => MapLayer) =>
    setSpaces((prev) =>
      prev.map((space) => ({
        ...space,
        layers: space.layers.map((layer) =>
          layer.id === id ? patch(layer) : layer,
        ),
      })),
    );

  /**
   * 统一跑一次写操作：先落库，成功后再改界面。
   * 失败只提示、不动 state —— 界面和数据不会各说各话。
   */
  const run = (task: () => Promise<void>) => {
    void task().catch((error) => {
      setNotice(messageOf(error, "保存失败，请稍后重试"));
    });
  };

  /** 选中要素：同步把空间 / 图层切过去，面板和地图看到的是同一份 */
  const selectFeature = (id: string) => {
    const found = findFeature(spaces, id);
    if (!found) return;
    setActiveSpaceId(found.space.id);
    setActiveLayerId(found.layer.id);
    setSelectedFeatureId(id);
    setTool(null);
  };

  /**
   * 命名弹窗提交：create 先落库再补进图层，rename 更新名称 / 色号。
   * 失败时异常继续往上抛，弹窗留在原地显示原因。
   */
  const submitFeature = async (value: { name: string; color: string }) => {
    if (!store || !nameTarget) return;
    const { mode, layerId, feature } = nameTarget;

    if (mode === "create") {
      const saved = await store.createFeature(layerId, {
        ...toNewFeature(feature),
        name: value.name,
        color: value.color,
      });
      patchLayer(layerId, (layer) => ({
        ...layer,
        features: [...layer.features, saved],
      }));
      setActiveLayerId(layerId);
      setSelectedFeatureId(saved.id);
      // 命名是一个完整动作：点工具也在这里收起来，接着可以直接点选
      setTool(null);
    } else {
      const targetLayer = findLayer(spaces, layerId)?.layer;
      const currentColor = feature.color ?? targetLayer?.color;
      await store.renameFeature(feature.id, value.name);
      if (value.color !== currentColor) {
        await store.setFeatureColor(feature.id, value.color, feature.properties);
      }
      patchLayer(layerId, (layer) => ({
        ...layer,
        features: layer.features.map((item) =>
          item.id === feature.id
            ? {
                ...item,
                name: value.name,
                color: value.color,
                properties: { ...(item.properties ?? {}), color: value.color },
              }
            : item,
        ),
      }));
      setSelectedFeatureId(feature.id);
    }

    setNameTarget(null);
  };

  /** 游客撞到上限时的统一提示；文案与本地仓储兜底抛错保持一致 */
  const promptLoginFor = (what: string) => {
    showMessage("warning", `登录后才能继续新增${what}`);
  };

  /** 要素导入入口：必须是真实远程仓储，且已选中空间 */
  const openImport = () => {
    if (!session || store?.mode !== "remote") {
      showMessage("warning", "登录后才能导入要素");
      return;
    }
    if (!activeSpace) {
      setNotice("先选择或新建地图空间");
      return;
    }
    setImportOpen(true);
  };

  /** 工具切换的前置校验：必须有当前图层、可见，且没到游客要素上限 */
  const changeTool = (next: DrawTool) => {
    if (!next) {
      setTool(null);
      return;
    }
    if (!activeLayer) {
      setNotice("请先在左侧选择或新建图层");
      return;
    }
    if (!activeLayer.visible) {
      setNotice(`「${activeLayer.name}」已隐藏，先显示再绘制`);
      return;
    }
    if (guestFeatureLimitReached) {
      promptLoginFor("要素");
      return;
    }
    setSelectedFeatureId(null);
    setTool(next);
  };

  /** 行政区入口：先做图层 / 显隐 / 配额三道前置校验 */
  const openDistrictPicker = () => {
    if (!activeLayer) {
      setNotice("请先在左侧选择或新建图层");
      return;
    }
    if (!activeLayer.visible) {
      setNotice(`「${activeLayer.name}」已隐藏，先显示再导入`);
      return;
    }
    if (guestFeatureLimitReached) {
      promptLoginFor("要素");
      return;
    }
    setDistrictOpen(true);
  };

  /** 选择行政区：拉边界（带缓存）→ 落成当前图层的 area 要素 → 选中并定位 */
  const pickDistrict = async (item: DistrictSummary) => {
    if (!store) throw new Error("数据还没准备好，请稍后再试");
    if (!activeLayer) throw new Error("请先选择图层");

    const duplicate = activeLayer.features.some(
      (feature) =>
        feature.properties?.source === "district" &&
        feature.properties?.adcode === item.adcode,
    );
    if (duplicate) throw new Error(`该图层已有「${item.name}」`);

    const boundary = await loadDistrictBoundary(item);
    const saved = await store.createFeature(activeLayer.id, {
      kind: "area",
      path: boundary.rings[0],
      name: boundary.name,
      color: activeLayer.color,
      properties: {
        source: "district",
        adcode: boundary.adcode,
        level: boundary.level,
        rings: boundary.rings,
      },
    });

    patchLayer(activeLayer.id, (layer) => ({
      ...layer,
      features: [...layer.features, saved],
    }));
    setActiveLayerId(activeLayer.id);
    setSelectedFeatureId(saved.id);
    setTool(null);

    const bounds = boundsOfPoints(boundary.rings.flat());
    if (bounds) {
      setMapFocus({
        key: `district:${boundary.adcode}:${Date.now()}`,
        bounds,
        spaceId: activeSpace?.id ?? null,
      });
    }
  };

  /** 写入导入结果后，把新图层 / 要素合并进当前空间，并定位到新增范围 */
  const importFeatures = async (
    parsed: ParsedImport,
    onProgress: (progress: ImportProgress) => void,
    shouldStop: () => boolean,
  ): Promise<ImportCommitResult> => {
    if (!store || store.mode !== "remote") {
      throw new Error("导入仅支持登录后使用");
    }
    if (!activeSpace) throw new Error("请先选择地图空间");

    const targetSpace = activeSpace;
    const result = await commitImport({
      store,
      space: targetSpace,
      parsed,
      onProgress,
      shouldStop,
    });

    const existingById = new Map(
      result.layers
        .filter((item) => !item.isNew)
        .map((item) => [item.layer.id, item]),
    );
    const newLayers = result.layers
      .filter((item) => item.isNew)
      .map((item) => ({ ...item.layer, features: item.features }));

    setSpaces((prev) =>
      prev.map((space) => {
        if (space.id !== targetSpace.id) return space;
        const layers = space.layers.map((layer) => {
          const imported = existingById.get(layer.id);
          return imported
            ? { ...layer, features: [...layer.features, ...imported.features] }
            : layer;
        });
        return { ...space, layers: [...layers, ...newLayers] };
      }),
    );

    const firstLayer = result.layers[0]?.layer;
    const firstFeature = result.layers.flatMap((item) => item.features)[0];
    if (firstLayer) {
      setActiveSpaceId(targetSpace.id);
      setActiveLayerId(firstLayer.id);
    }
    if (firstFeature) setSelectedFeatureId(firstFeature.id);
    setTool(null);

    const bounds = boundsOfPoints(
      result.layers.flatMap((item) =>
        item.features.flatMap((feature) => featurePoints(feature)),
      ),
    );
    if (bounds) {
      setMapFocus({
        key: `import:${Date.now()}`,
        bounds,
        spaceId: targetSpace.id,
      });
    }

    if (result.failures.length === 0 && !result.stopped) {
      showMessage("success", `导入完成：新增 ${result.written} 个要素`);
    }
    return result;
  };

  const actions: MapSpaceActions = {
    selectSpace: (id) => {
      if (id === activeSpaceId) return;
      const next = spaces.find((space) => space.id === id) ?? null;
      setActiveSpaceId(id);
      setActiveLayerId(next?.layers[0]?.id ?? null);
      setSelectedFeatureId(null);
      setMapFocus(null);
      setTool(null);
    },
    selectLayer: (id) => {
      setActiveLayerId(id);
      setSelectedFeatureId(null);
      setMapFocus(null);
      setTool(null);
    },
    selectFeature,

    toggleFeature: (id) => {
      const found = findFeature(spaces, id);
      if (!found) return;
      const next = found.feature.visible === false;
      const properties = {
        ...(found.feature.properties ?? {}),
        visible: next,
      };
      const apply = () =>
        patchLayer(found.layer.id, (layer) => ({
          ...layer,
          features: layer.features.map((item) =>
            item.id === id
              ? { ...item, visible: next, properties }
              : item,
          ),
        }));

      // 登录后写后端；游客写 localStore，仍然只在前端
      if (store) {
        run(async () => {
          await store.setFeatureVisible(id, next, found.feature.properties);
          apply();
        });
      } else {
        apply();
      }
      if (!next && selectedFeatureId === id) setSelectedFeatureId(null);
    },

    renameFeature: (id) => {
      const found = findFeature(spaces, id);
      if (!found) return;
      setNameTarget({
        mode: "rename",
        layerId: found.layer.id,
        feature: found.feature,
      });
    },

    deleteFeature: (id) => {
      if (!store) return;
      const found = findFeature(spaces, id);
      if (!found) return;
      const ok = window.confirm(
        `删除要素「${featureDisplayName(found.feature)}」？`,
      );
      if (!ok) return;

      run(async () => {
        await store.deleteFeature(id);
        patchLayer(found.layer.id, (layer) => ({
          ...layer,
          features: layer.features.filter((item) => item.id !== id),
        }));
        setSelectedFeatureId((prev) => (prev === id ? null : prev));
      });
    },

    importFeatures: openImport,

    createSpace: (name) => {
      if (!store) return;
      // 兜底：输入框已经打开的情况下（比如刚好在别的标签页登录又退出）也不能越界
      if (guestSpaceLimitReached) {
        promptLoginFor("地图空间");
        return;
      }
      run(async () => {
        const space = await store.createSpace(name);
        setSpaces((prev) => [...prev, space]);
        setActiveSpaceId(space.id);
        setActiveLayerId(null);
        setTool(null);
      });
    },

    renameSpace: (id, name) => {
      if (!store) return;
      run(async () => {
        await store.renameSpace(id, name);
        patchSpace(id, (space) => ({ ...space, name }));
      });
    },

    deleteSpace: (id) => {
      if (!store) return;
      const space = spaces.find((item) => item.id === id);
      if (!space) return;
      const total = space.layers.reduce(
        (sum, layer) => sum + layer.features.length,
        0,
      );
      const ok = window.confirm(
        `删除空间「${space.name}」？\n将同时删除 ${space.layers.length} 个图层、${total} 个要素，不可恢复。`,
      );
      if (!ok) return;
      const hadSelected = selectedFeatureId
        ? space.layers.some((layer) =>
            layer.features.some((feature) => feature.id === selectedFeatureId),
          )
        : false;

      run(async () => {
        await store.deleteSpace(id);
        const rest = spaces.filter((item) => item.id !== id);
        setSpaces(rest);
        if (hadSelected) setSelectedFeatureId(null);
        if (activeSpaceId === id) {
          const first = rest[0] ?? null;
          setActiveSpaceId(first?.id ?? null);
          setActiveLayerId(first?.layers[0]?.id ?? null);
          setTool(null);
        }
      });
    },

    createLayer: (spaceId, name) => {
      if (!store) return;
      // 兜底：输入框已经打开时也不能越界
      if (!canAddLayer(spaceId)) {
        promptLoginFor("图层");
        return;
      }
      run(async () => {
        const layer = await store.createLayer(spaceId, name);
        patchSpace(spaceId, (space) => ({
          ...space,
          layers: [...space.layers, layer],
        }));
        setActiveSpaceId(spaceId);
        setActiveLayerId(layer.id);
        setSelectedFeatureId(null);
        setTool(null);
      });
    },

    renameLayer: (id, name) => {
      if (!store) return;
      run(async () => {
        await store.renameLayer(id, name);
        patchLayer(id, (layer) => ({ ...layer, name }));
      });
    },

    // 登录后写后端的 show_flag；游客只改当前页面状态
    toggleLayer: (id) => {
      const target = findLayer(spaces, id);
      if (!target) return;
      const next = !target.layer.visible;
      const apply = () =>
        patchLayer(id, (layer) => ({ ...layer, visible: next }));

      if (store) {
        run(async () => {
          await store.setLayerVisible(id, next);
          apply();
        });
      } else {
        apply();
      }
      if (
        !next &&
        selectedFeatureId &&
        target.layer.features.some(
          (feature) => feature.id === selectedFeatureId,
        )
      ) {
        setSelectedFeatureId(null);
      }
    },

    // 批量显隐：登录后走后端，游客只改当前页面
    setLayersVisible: (spaceId, visible) => {
      const space = spaces.find((item) => item.id === spaceId);
      const apply = () =>
        patchSpace(spaceId, (item) => ({
          ...item,
          layers: item.layers.map((layer) => ({ ...layer, visible })),
        }));

      if (store) {
        run(async () => {
          await store.setLayersVisible(spaceId, visible);
          apply();
        });
      } else {
        apply();
      }
      if (
        !visible &&
        space &&
        selectedFeatureId &&
        space.layers.some((layer) =>
          layer.features.some((feature) => feature.id === selectedFeatureId),
        )
      ) {
        setSelectedFeatureId(null);
      }
    },

    clearLayer: (id) => {
      if (!store) return;
      const target = findLayer(spaces, id);
      const hadSelected = selectedFeatureId
        ? (target?.layer.features.some(
            (feature) => feature.id === selectedFeatureId,
          ) ?? false)
        : false;
      run(async () => {
        await store.clearLayer(id);
        patchLayer(id, (layer) => ({ ...layer, features: [] }));
        if (hadSelected) setSelectedFeatureId(null);
      });
    },

    deleteLayer: (id) => {
      if (!store) return;
      // 图层可能属于非当前空间（多个空间可同时展开），所以先反查所属空间
      const target = findLayer(spaces, id);
      if (!target) return;
      const { space, layer } = target;
      const ok = window.confirm(
        `删除图层「${layer.name}」？\n其中 ${layer.features.length} 个要素将一并删除。`,
      );
      if (!ok) return;
      const hadSelected = selectedFeatureId
        ? layer.features.some((feature) => feature.id === selectedFeatureId)
        : false;

      run(async () => {
        await store.deleteLayer(id);
        patchSpace(space.id, (item) => ({
          ...item,
          layers: item.layers.filter((entry) => entry.id !== id),
        }));
        if (hadSelected) setSelectedFeatureId(null);
        if (activeLayerId === id) {
          const rest = space.layers.filter((entry) => entry.id !== id);
          setActiveLayerId(rest[0]?.id ?? null);
          setTool(null);
        }
      });
    },
  };

  // 命名弹窗的初始名称 / 色号：新建用当前图层色，重命名优先用要素自己的色号
  const nameLayer = nameTarget
    ? (findLayer(spaces, nameTarget.layerId)?.layer ?? null)
    : null;
  const nameInitialName =
    nameTarget?.mode === "rename" ? (nameTarget.feature.name ?? "") : "";
  const nameInitialColor =
    nameTarget?.mode === "rename"
      ? (nameTarget.feature.color ?? nameLayer?.color ?? "#0485F7")
      : (nameLayer?.color ?? "#0485F7");

  return (
    <div className="map-canvas">
      {/* 高德地图底图（JS API 2.0），GCJ-02 坐标；缩放等控件由 SDK 内置 */}
      <AmapMap
        onCoordChange={setCoord}
        tool={tool}
        features={features}
        selectedId={selectedFeatureId}
        onFeatureSelect={selectFeature}
        draftColor={activeLayer?.color}
        focus={focus}
        onFeatureAdd={(feature) => {
          if (!store || !activeLayerId) return;
          // 兜底：工具已激活时撞到上限，不落库、收起工具并提示
          if (guestFeatureLimitReached) {
            promptLoginFor("要素");
            setTool(null);
            return;
          }
          // 先不落库：弹窗拿到名称后再创建，取消则整笔丢弃
          setNameTarget({ mode: "create", layerId: activeLayerId, feature });
        }}
        onToolEnd={() => setTool(null)}
      />

      {/* 地图空间：浮在底图左侧的 Card */}
      <MapSpacePanel
        spaces={spaces}
        activeSpaceId={activeSpaceId}
        activeLayerId={activeLayerId}
        selectedFeatureId={selectedFeatureId}
        actions={actions}
        canCreateSpace={!guestSpaceLimitReached}
        onCreateSpaceBlocked={() => promptLoginFor("地图空间")}
        canCreateLayer={canAddLayer}
        onCreateLayerBlocked={() => promptLoginFor("图层")}
      />

      {/* 当前落点：空间 / 图层 */}
      {activeSpace ? (
        <div className="app-map-crumb">
          <Layers size={14} strokeWidth={1.75} aria-hidden />
          <span className="app-crumb-space">{activeSpace.name}</span>
          <span className="app-crumb-sep">/</span>
          <span className="app-crumb-layer">
            {activeLayer ? activeLayer.name : "未选择图层"}
          </span>
        </div>
      ) : null}

      {/* 底图主题：地图右上角，与坐标浮窗上下排列 */}
      <MapThemePicker />

      {/* 坐标浮窗挂在地图容器内，随容器定位在右上角 */}
      <MapCoordPanel coord={coord} />

      {/* 绘制工具条：底部居中，只有选中了图层才出现 */}
      {activeLayer ? (
        <MapToolbar
          tool={tool}
          onToolChange={changeTool}
          onDistrict={openDistrictPicker}
        />
      ) : null}

      {tool ? (
        <p className="app-map-hint">{TOOL_HINT[tool]}</p>
      ) : notice ? (
        <p className="app-map-hint">{notice}</p>
      ) : null}

      <FeatureDialog
        open={nameTarget !== null}
        onClose={() => {
          setNameTarget(null);
          setTool(null);
        }}
        onSubmit={submitFeature}
        ariaLabel={nameTarget?.mode === "rename" ? "修改要素" : "命名要素"}
        initialName={nameInitialName}
        initialColor={nameInitialColor}
      />

      <DistrictPickerDialog
        open={districtOpen}
        onClose={() => setDistrictOpen(false)}
        onPick={pickDistrict}
      />

      <ImportFeaturesDialog
        open={importOpen}
        onClose={() => setImportOpen(false)}
        space={activeSpace}
        onImport={importFeatures}
      />
    </div>
  );
}

/** 反查图层及其所属空间；删除、切显隐时都要先定位 */
function findLayer(
  spaces: MapSpace[],
  layerId: string,
): { space: MapSpace; layer: MapLayer } | null {
  for (const space of spaces) {
    const layer = space.layers.find((item) => item.id === layerId);
    if (layer) return { space, layer };
  }
  return null;
}

/** 反查要素及其所属空间 / 图层；点选、重命名、删除时都要先定位 */
function findFeature(
  spaces: MapSpace[],
  featureId: string,
): { space: MapSpace; layer: MapLayer; feature: MapFeature } | null {
  for (const space of spaces) {
    for (const layer of space.layers) {
      const feature = layer.features.find((item) => item.id === featureId);
      if (feature) return { space, layer, feature };
    }
  }
  return null;
}

/** 仓储抛出来的都是人话（后端 message 或本地文案），直接拿来提示 */
function messageOf(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

/**
 * 空间内可见要素的经纬度包围盒；没有可见要素返回 null（不定位）。
 * 单点或近似单点时给一个最小跨度，否则 setBounds 会把地图怼到最大级别。
 */
const MIN_SPAN = 0.004;

/** 任意点集的包围盒；行政区飞地也走这里 */
function boundsOfPoints(
  points: LngLat[],
): [[number, number], [number, number]] | null {
  if (points.length === 0) return null;

  let minLng = Infinity;
  let minLat = Infinity;
  let maxLng = -Infinity;
  let maxLat = -Infinity;

  for (const [lng, lat] of points) {
    if (lng < minLng) minLng = lng;
    if (lng > maxLng) maxLng = lng;
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
  }

  if (maxLng - minLng < MIN_SPAN) {
    const center = (minLng + maxLng) / 2;
    minLng = center - MIN_SPAN / 2;
    maxLng = center + MIN_SPAN / 2;
  }
  if (maxLat - minLat < MIN_SPAN) {
    const center = (minLat + maxLat) / 2;
    minLat = center - MIN_SPAN / 2;
    maxLat = center + MIN_SPAN / 2;
  }

  return [
    [minLng, minLat],
    [maxLng, maxLat],
  ];
}

function spaceBounds(
  space: MapSpace,
): [[number, number], [number, number]] | null {
  const points: LngLat[] = [];

  for (const layer of space.layers) {
    if (!layer.visible) continue;
    for (const feature of layer.features) {
      // 隐藏的要素不参与自动定位，否则会被拉到一个看不见数据的范围
      if (feature.visible === false) continue;
      points.push(...featurePoints(feature));
    }
  }

  return boundsOfPoints(points);
}
