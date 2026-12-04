"use client";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { Layers } from "lucide-react";
import LoginDialog from "@/components/auth/LoginDialog";
import MapHeader, { type MenuKey } from "@/components/map/MapHeader";
import AmapMap from "@/components/map/AmapMap";
import MapCoordPanel from "@/components/map/MapCoordPanel";
import MapThemePicker from "@/components/map/MapThemePicker";
import MapToolbar from "@/components/map/MapToolbar";
import MapSpacePanel, {
  type MapSpaceActions,
} from "@/components/map/MapSpacePanel";
import { authApi } from "@/lib/api/auth";
import { clearSession, getSession, subscribeSession } from "@/lib/auth";
import { resolveStore } from "@/lib/store";
import {
  GUEST_FEATURE_LIMIT,
  GUEST_LAYER_LIMIT,
  GUEST_SPACE_LIMIT,
  toNewFeature,
  type MapStore,
} from "@/lib/store/types";
import { showMessage } from "@/lib/toast";
import type { MapLayer, MapSpace } from "@/types/map-space";
import type { DrawTool, MapFeature } from "@/types/map-feature";

// 绘制中的操作提示：只在工具激活时出现，随工具切换
const TOOL_HINT: Record<Exclude<DrawTool, null>, string> = {
  point: "单击落点，可连续标记，Esc 退出",
  line: "单击加节点，双击结束，Esc 取消",
  area: "单击加节点，双击闭合，Esc 取消",
};

export default function Page() {
  const router = useRouter();
  // 当前视图：首页 / 地图，默认落在首页
  const [view, setView] = useState<MenuKey>("home");

  // 从 /heatmap 点「地图」回来时带 ?view=map，进来直接停在地图，不先闪一下首页
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("view") === "map") {
      // 只在挂载后读一次：初值必须是 home，否则 SSR / 水合对不上
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setView("map");
    }
  }, []);

  // 指针所在的 GCJ-02 经纬度；地图就绪前为 null，浮窗不渲染
  const [coord, setCoord] = useState<[number, number] | null>(null);
  // 当前绘制工具
  const [tool, setTool] = useState<DrawTool>(null);
  // 一次性提示（没有图层就点工具之类），2.4s 后自己消失
  const [notice, setNotice] = useState<string | null>(null);

  // 数据仓储：未登录是浏览器本地，登录后是数据库。页面只认接口，不关心落在哪
  const [store, setStore] = useState<MapStore | null>(null);

  // 登录态：null 为游客。登录 / 退出都会让下面的 effect 重新选仓储
  const session = useSyncExternalStore(subscribeSession, getSession, () => null);
  const [loginOpen, setLoginOpen] = useState(false);

  // 空间 / 图层 / 要素是页面的唯一数据源，初始为空，载入后自动选中第一个空间
  const [spaces, setSpaces] = useState<MapSpace[]>([]);
  const [activeSpaceId, setActiveSpaceId] = useState<string | null>(null);
  const [activeLayerId, setActiveLayerId] = useState<string | null>(null);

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
        out.push({ ...feature, color: layer.color });
      }
    }
    return out;
  }, [activeSpace]);

  // 切空间就把视野跳到该空间的数据范围；空空间返回 null，地图不动
  const focus = useMemo(() => {
    if (!activeSpace) return null;
    const bounds = spaceBounds(activeSpace);
    return bounds ? { key: activeSpace.id, bounds } : null;
  }, [activeSpace]);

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

  /** 游客撞到上限时的统一提示；文案与本地仓储兜底抛错保持一致 */
  const promptLoginFor = (what: string) => {
    showMessage("warning", `登录后才能继续新增${what}`);
  };

  // 离开地图视图时收起工具，回来不至于直接进入绘制态
  const changeView = (next: MenuKey) => {
    // 热力图是独立路由，不在这套 view 状态里
    if (next === "heatmap") {
      router.push("/heatmap");
      return;
    }
    setView(next);
    if (next === "home") {
      setTool(null);
      // 从 ?view=map 回来时清掉参数，刷新不再跳地图
      if (window.location.search) window.history.replaceState(null, "", "/");
    }
  };

  /** 退出登录：先注销服务端会话；本地会话无论成败都清掉（token 可能已过期） */
  const logout = () => {
    void authApi
      .logout()
      .catch(() => undefined)
      .finally(() => {
        clearSession();
        showMessage("info", "已退出登录");
      });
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
    setTool(next);
  };

  const actions: MapSpaceActions = {
    selectSpace: (id) => {
      if (id === activeSpaceId) return;
      const next = spaces.find((space) => space.id === id) ?? null;
      setActiveSpaceId(id);
      setActiveLayerId(next?.layers[0]?.id ?? null);
      setTool(null);
    },
    selectLayer: (id) => {
      setActiveLayerId(id);
      setTool(null);
    },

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

      run(async () => {
        await store.deleteSpace(id);
        const rest = spaces.filter((item) => item.id !== id);
        setSpaces(rest);
        if (activeSpaceId === id) {
          const first = rest[0] ?? null;
          setActiveSpaceId(first?.id ?? null);
          setActiveLayerId(first?.layers[0]?.id ?? null);
          setTool(null);
        }
      });
    },

    createLayer: (name) => {
      if (!store || !activeSpaceId) return;
      const spaceId = activeSpaceId;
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
        setActiveLayerId(layer.id);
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

    toggleLayer: (id) => {
      if (!store) return;
      const target = findLayer(spaces, id);
      if (!target) return;
      const next = !target.layer.visible;
      run(async () => {
        await store.setLayerVisible(id, next);
        patchLayer(id, (layer) => ({ ...layer, visible: next }));
      });
    },

    // 批量显隐：面板顶部的眼睛按钮与空间行菜单都用它
    setLayersVisible: (spaceId, visible) => {
      if (!store) return;
      run(async () => {
        await store.setLayersVisible(spaceId, visible);
        patchSpace(spaceId, (space) => ({
          ...space,
          layers: space.layers.map((layer) => ({ ...layer, visible })),
        }));
      });
    },

    clearLayer: (id) => {
      if (!store) return;
      run(async () => {
        await store.clearLayer(id);
        patchLayer(id, (layer) => ({ ...layer, features: [] }));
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

      run(async () => {
        await store.deleteLayer(id);
        patchSpace(space.id, (item) => ({
          ...item,
          layers: item.layers.filter((entry) => entry.id !== id),
        }));
        if (activeLayerId === id) {
          const rest = space.layers.filter((entry) => entry.id !== id);
          setActiveLayerId(rest[0]?.id ?? null);
          setTool(null);
        }
      });
    },
  };

  return (
    <div className="app-shell">
      <MapHeader
        active={view}
        onChange={changeView}
        session={session}
        onLogin={() => setLoginOpen(true)}
        onLogout={logout}
      />

      {view === "home" ? (
        // 首页暂时留空，等真实内容填进来
        <main className="app-welcome" />
      ) : (
        <div className="map-canvas">
          {/* 高德地图底图（JS API 2.0），GCJ-02 坐标；缩放等控件由 SDK 内置 */}
          <AmapMap
            onCoordChange={setCoord}
            tool={tool}
            features={features}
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
              const layerId = activeLayerId;
              run(async () => {
                const saved = await store.createFeature(
                  layerId,
                  toNewFeature(feature),
                );
                patchLayer(layerId, (layer) => ({
                  ...layer,
                  features: [...layer.features, saved],
                }));
              });
            }}
            onToolEnd={() => setTool(null)}
          />

          {/* 地图空间：浮在底图左侧的 Card */}
          <MapSpacePanel
            spaces={spaces}
            activeSpaceId={activeSpaceId}
            activeLayerId={activeLayerId}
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

          {/* 绘制工具条：底部居中，作用于当前图层 */}
          <MapToolbar
            tool={tool}
            onToolChange={changeTool}
            count={activeLayer?.features.length ?? 0}
            onClear={() => {
              if (!activeLayerId) return;
              actions.clearLayer(activeLayerId);
            }}
          />

          {tool ? (
            <p className="app-map-hint">{TOOL_HINT[tool]}</p>
          ) : notice ? (
            <p className="app-map-hint">{notice}</p>
          ) : null}
        </div>
      )}

      <LoginDialog open={loginOpen} onClose={() => setLoginOpen(false)} />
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

/** 仓储抛出来的都是人话（后端 message 或本地文案），直接拿来提示 */
function messageOf(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

/**
 * 空间内所有要素的经纬度包围盒；没有要素返回 null（空空间不定位）。
 * 单点或近似单点时给一个最小跨度，否则 setBounds 会把地图怼到最大级别。
 */
const MIN_SPAN = 0.004;

function spaceBounds(
  space: MapSpace,
): [[number, number], [number, number]] | null {
  let minLng = Infinity;
  let minLat = Infinity;
  let maxLng = -Infinity;
  let maxLat = -Infinity;
  let count = 0;

  for (const layer of space.layers) {
    for (const feature of layer.features) {
      const points = feature.kind === "point" ? [feature.coord] : feature.path;
      for (const [lng, lat] of points) {
        if (lng < minLng) minLng = lng;
        if (lng > maxLng) maxLng = lng;
        if (lat < minLat) minLat = lat;
        if (lat > maxLat) maxLat = lat;
        count += 1;
      }
    }
  }

  if (count === 0) return null;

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
