"use client";

import { useEffect, useRef } from "react";
import { useAmapInstance } from "@/lib/amap/use-amap-instance";
import type { AmapSdk } from "@/lib/amap/loader";
import type {
  AMapMapInstance,
  AMapMouseEvent,
  AMapOverlay,
  AMapOverlayEvent,
} from "@/types/amap";
import type { DrawTool, MapFeature } from "@/types/map-feature";
import { featureRings } from "@/types/map-feature";

// 高德 GCJ-02 坐标，顺序是 [经度, 纬度]（与腾讯的纬度在前相反）
// 演示数据落在杭州一带，默认视野先停在那里；接后端后改为按数据范围 fitView
const DEFAULT_CENTER: [number, number] = [120.045, 30.285];
const DEFAULT_ZOOM = 12;

// 地图画布不认 oklch，主色另给一份 sRGB 值（对应变量 --accent-solid）
const FALLBACK_ACCENT = "#0485F7";
const VERTEX_FILL = "#FFFFFF";
// 选中点的描边用正文色，和未选中的白描边拉开距离
const SELECTED_STROKE = "#1B1A17";

type AmapMapProps = {
  /** 指针位置变化时上报 GCJ-02 经纬度；地图创建后先上报一次中心点 */
  onCoordChange?: (coord: [number, number]) => void;
  /** 当前绘制工具；null 表示地图回到常态浏览 */
  tool?: DrawTool;
  /** 已定稿的要素（已按图层显隐筛过，并带上图层颜色），地图按 id 增量增删覆盖物 */
  features?: MapFeature[];
  onFeatureAdd?: (feature: MapFeature) => void;
  /** 当前选中的要素 id；选中态描边加粗 */
  selectedId?: string | null;
  /** 点击已定稿的要素；绘制工具激活时不触发 */
  onFeatureSelect?: (id: string) => void;
  /** 草稿线的颜色，取当前图层的颜色；不传则回落到主题主色 */
  draftColor?: string;
  /**
   * 空间切换时的定位请求：key 变化才动视野。
   * 空空间（没有任何要素）不要传，地图保持原位。
   */
  focus?: { key: string; bounds: [[number, number], [number, number]] } | null;
  /** 一笔画完或按 Esc 退出时通知页面把工具置空 */
  onToolEnd?: () => void;
};

const EMPTY_FEATURES: MapFeature[] = [];

/** 取画布能用的主色：CSS 里 --accent 是 oklch，地图画布不认 */
function accentColor(): string {
  const value = getComputedStyle(document.documentElement)
    .getPropertyValue("--accent-solid")
    .trim();
  return value || FALLBACK_ACCENT;
}

/** 点要素的覆盖物参数；选中时放大并用正文色描边 */
function pointOptions(
  feature: Extract<MapFeature, { kind: "point" }>,
  fallback: string,
  selected: boolean,
): Record<string, unknown> {
  return {
    center: feature.coord,
    radius: selected ? 6.5 : 5,
    strokeColor: selected ? SELECTED_STROKE : VERTEX_FILL,
    strokeWeight: selected ? 2.5 : 2,
    fillColor: feature.color ?? fallback,
    fillOpacity: 1,
    zIndex: selected ? 140 : 120,
  };
}

type PathFeature = Extract<MapFeature, { kind: "line" | "area" }>;

/** 线的覆盖物参数；选中时描边加粗 */
function lineOptions(
  feature: PathFeature,
  fallback: string,
  selected: boolean,
): Record<string, unknown> {
  const color = feature.color ?? fallback;
  return {
    path: feature.path,
    strokeColor: color,
    strokeWeight: selected ? 3 : 2,
    strokeOpacity: 1,
    lineJoin: "round",
    lineCap: "round",
    zIndex: selected ? 130 : 110,
  };
}

/** 面的覆盖物参数；行政区按环分别渲染，填充更淡、描边更细 */
function areaOptions(
  feature: PathFeature,
  ring: [number, number][],
  fallback: string,
  selected: boolean,
): Record<string, unknown> {
  const color = feature.color ?? fallback;
  const district = feature.properties?.source === "district";
  return {
    path: ring,
    strokeColor: color,
    strokeWeight: selected ? (district ? 2 : 3) : district ? 1.5 : 2,
    strokeOpacity: district ? 0.9 : 1,
    fillColor: color,
    fillOpacity: selected
      ? district
        ? 0.18
        : 0.22
      : district
        ? 0.06
        : 0.12,
    lineJoin: "round",
    zIndex: selected ? (district ? 115 : 120) : district ? 90 : 100,
  };
}

/** 把一条要素画成覆盖物数组；行政区每个环一个 Polygon，飞地不会被当成洞 */
function buildOverlays(
  amap: AmapSdk,
  feature: MapFeature,
  fallback: string,
  selected: boolean,
): AMapOverlay[] {
  if (feature.kind === "point") {
    return [new amap.CircleMarker(pointOptions(feature, fallback, selected))];
  }
  if (feature.kind === "line") {
    return [new amap.Polyline(lineOptions(feature, fallback, selected))];
  }
  return featureRings(feature).map(
    (ring) => new amap.Polygon(areaOptions(feature, ring, fallback, selected)),
  );
}

/** 覆盖物复用时就地改样式；任一失败就返回 false，由调用方整组重建 */
function applyOverlayOptions(
  overlays: AMapOverlay[],
  feature: MapFeature,
  fallback: string,
  selected: boolean,
): boolean {
  if (feature.kind === "point") {
    const overlay = overlays[0];
    if (!overlay?.setOptions) return false;
    try {
      overlay.setOptions(pointOptions(feature, fallback, selected));
      return true;
    } catch {
      return false;
    }
  }

  if (feature.kind === "line") {
    const overlay = overlays[0];
    if (!overlay?.setOptions) return false;
    try {
      overlay.setOptions(lineOptions(feature, fallback, selected));
      return true;
    } catch {
      return false;
    }
  }

  const rings = featureRings(feature);
  if (overlays.length !== rings.length) return false;
  return overlays.every((overlay, index) => {
    if (!overlay.setOptions) return false;
    try {
      overlay.setOptions(areaOptions(feature, rings[index], fallback, selected));
      return true;
    } catch {
      return false;
    }
  });
}

/** 判断覆盖物是否需要重建：几何（含全部环）或颜色变了才重建，改名字不动图 */
function featureSignature(feature: MapFeature): string {
  return JSON.stringify([
    feature.kind,
    feature.kind === "point" ? feature.coord : featureRings(feature),
    feature.color ?? null,
  ]);
}

/** 覆盖物表里的一组：行政区一个要素会挂多个 Polygon */
type LiveOverlayGroup = {
  overlays: AMapOverlay[];
  signature: string;
  selected: boolean;
  onClick: (event: AMapOverlayEvent) => void;
};

const newId = () => `f${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

const samePoint = (a: [number, number], b: [number, number]) =>
  Math.abs(a[0] - b[0]) < 1e-7 && Math.abs(a[1] - b[1]) < 1e-7;

export default function AmapMap({
  onCoordChange,
  tool = null,
  features = EMPTY_FEATURES,
  onFeatureAdd,
  selectedId = null,
  onFeatureSelect,
  draftColor,
  focus = null,
  onToolEnd,
}: AmapMapProps) {
  // 回调与覆盖物表都放进 ref，避免父级重渲染时重建地图或重画
  const coordHandler = useRef(onCoordChange);
  const featureHandler = useRef(onFeatureAdd);
  const selectHandler = useRef(onFeatureSelect);
  const toolEndHandler = useRef(onToolEnd);
  // 覆盖物点击时要知道当前是不是在绘制，绘制中不能抢落点
  const toolRef = useRef(tool);
  const overlaysRef = useRef<Map<string, LiveOverlayGroup>>(new Map());
  // 记录已经定位过的空间，避免父级重渲染时反复调整视野
  const focusKeyRef = useRef<string | null>(null);

  const handleMove = (e: AMapMouseEvent) => {
    const lnglat = e.lnglat;
    if (!lnglat) return;
    coordHandler.current?.([lnglat.getLng(), lnglat.getLat()]);
  };

  // 拉 SDK、等容器尺寸、建图、跟随 resize、切底图主题都在 hook 里
  const { containerRef, mapRef, amapRef, status, errorMsg } = useAmapInstance({
    center: DEFAULT_CENTER,
    zoom: DEFAULT_ZOOM,
    mapOptions: {
      // 双击是「结束绘制」的手势：构造时就关掉双击放大，
      // 否则定稿的那一刻地图会跟着缩放一级（缩放/滚轮照常可用）
      doubleClickZoom: false,
    },
    onReady: (map: AMapMapInstance) => {
      map.on("mousemove", handleMove);
      coordHandler.current?.(DEFAULT_CENTER);
    },
    onDestroy: () => {
      overlaysRef.current.clear();
    },
  });

  useEffect(() => {
    coordHandler.current = onCoordChange;
  }, [onCoordChange]);

  useEffect(() => {
    featureHandler.current = onFeatureAdd;
  }, [onFeatureAdd]);

  useEffect(() => {
    selectHandler.current = onFeatureSelect;
  }, [onFeatureSelect]);

  useEffect(() => {
    toolEndHandler.current = onToolEnd;
  }, [onToolEnd]);

  useEffect(() => {
    toolRef.current = tool;
  }, [tool]);

  // 定稿要素 → 覆盖物：按 id 增量补齐，消失的摘掉；
  // 几何 / 颜色变了重建，只有选中态变化时走 setOptions 就地改样式。
  useEffect(() => {
    const map = mapRef.current;
    const amap = amapRef.current;
    if (status !== "ready" || !map || !amap) return;

    const accent = accentColor();
    const live = overlaysRef.current;
    const keep = new Set<string>();

    const remove = (id: string) => {
      const entry = live.get(id);
      if (!entry) return;
      entry.overlays.forEach((overlay) => {
        overlay.off?.("click", entry.onClick);
        map.remove(overlay);
      });
      live.delete(id);
    };

    features.forEach((feature) => {
      keep.add(feature.id);
      const selected = feature.id === selectedId;
      const signature = featureSignature(feature);
      const entry = live.get(feature.id);

      if (entry && entry.signature === signature) {
        if (entry.selected === selected) return;
        if (applyOverlayOptions(entry.overlays, feature, accent, selected)) {
          entry.selected = selected;
          return;
        }
        remove(feature.id);
      } else if (entry) {
        remove(feature.id);
      }

      const overlays = buildOverlays(amap, feature, accent, selected);
      const onClick = () => {
        // 绘制工具激活时，点击属于落点 / 加节点，不抢选中
        if (toolRef.current) return;
        selectHandler.current?.(feature.id);
      };
      overlays.forEach((overlay) => {
        overlay.on?.("click", onClick);
        map.add(overlay);
      });
      live.set(feature.id, { overlays, signature, selected, onClick });
    });

    Array.from(live.keys()).forEach((id) => {
      if (!keep.has(id)) remove(id);
    });
  }, [features, selectedId, status, mapRef, amapRef]);

  // 切换空间 → 把视野挪到该空间的数据范围。
  // 空空间不传 focus，视线保持原位；同时在切回来时把记录清掉，能再次定位。
  useEffect(() => {
    const map = mapRef.current;
    if (status !== "ready" || !map) return;

    if (!focus) {
      focusKeyRef.current = null;
      return;
    }
    if (focusKeyRef.current === focus.key) return;
    focusKeyRef.current = focus.key;

    const amap = amapRef.current;
    const [southWest, northEast] = focus.bounds;
    // 优先用 Bounds 对象，SDK 版本差异时退回两角数组
    const bounds =
      amap && typeof amap.Bounds === "function"
        ? new amap.Bounds(southWest, northEast)
        : focus.bounds;
    // 四边留 80px 免得要素贴边；immediately = false 走平滑过渡
    map.setBounds?.(bounds, false, [80, 80, 80, 80]);
  }, [focus, status, mapRef, amapRef]);

  // 绘制：点单击即落；线 / 面单击累积节点，双击或回车定稿，Esc 取消
  useEffect(() => {
    const map = mapRef.current;
    const amap = amapRef.current;
    if (status !== "ready" || !map || !amap || !tool) return;

    // 草稿跟随当前图层配色，没给就回落到主题主色
    const accent = draftColor ?? accentColor();
    let path: [number, number][] = [];
    let draft: AMapOverlay[] = [];

    const clearDraft = () => {
      draft.forEach((overlay) => map.remove(overlay));
      draft = [];
      path = [];
    };

    // 顶点用白底小圆点标出，和定稿后的观感一致
    const drawDraft = () => {
      draft.forEach((overlay) => map.remove(overlay));
      draft = [];
      if (path.length === 0) return;

      const shape =
        tool === "area" && path.length >= 3
          ? new amap.Polygon({
              path,
              strokeColor: accent,
              strokeWeight: 2,
              strokeOpacity: 1,
              fillColor: accent,
              fillOpacity: 0.12,
              lineJoin: "round",
              zIndex: 100,
            })
          : new amap.Polyline({
              path,
              strokeColor: accent,
              strokeWeight: 2,
              strokeOpacity: 1,
              lineJoin: "round",
              lineCap: "round",
              zIndex: 110,
            });
      map.add(shape);
      draft.push(shape);

      path.forEach((point) => {
        const dot = new amap.CircleMarker({
          center: point,
          radius: 3.5,
          strokeColor: accent,
          strokeWeight: 1.5,
          fillColor: VERTEX_FILL,
          fillOpacity: 1,
          zIndex: 130,
        });
        map.add(dot);
        draft.push(dot);
      });
    };

    map.setDefaultCursor?.("crosshair");

    // 高德的 click 会把 500ms 内的连续两次点击吞成一次，快速落点会丢节点；
    // 所以不走 map.on("click")，直接监听容器的原生 click，自己把像素换成经纬度。
    const container = containerRef.current;
    if (!container) return;

    let down: { x: number; y: number } | null = null;
    let lastClick: { time: number; x: number; y: number } | null = null;

    const onMouseDown = (event: MouseEvent) => {
      down = { x: event.clientX, y: event.clientY };
    };

    // 拖地图、点缩放控件都不算落点
    const isMapClick = (event: MouseEvent) => {
      if (event.button !== 0) return false;
      if (down && (Math.abs(event.clientX - down.x) > 4 || Math.abs(event.clientY - down.y) > 4)) {
        return false;
      }
      const target = event.target as HTMLElement | null;
      return !target?.closest?.(".amap-control, .amap-logo, .amap-copyright");
    };

    const toCoord = (event: MouseEvent): [number, number] | null => {
      const rect = container.getBoundingClientRect();
      const lnglat = map.containerToLngLat?.([
        event.clientX - rect.left,
        event.clientY - rect.top,
      ]);
      return lnglat ? [lnglat.getLng(), lnglat.getLat()] : null;
    };

    // 点：单击即落，工具保持激活，方便连续标注；Esc 退出
    if (tool === "point") {
      const onPointClick = (event: MouseEvent) => {
        if (!container.contains(event.target as Node)) return;
        if (!isMapClick(event)) return;
        const coord = toCoord(event);
        if (!coord) return;
        featureHandler.current?.({ id: newId(), kind: "point", coord });
      };
      const onPointKey = (event: KeyboardEvent) => {
        if (event.key === "Escape") toolEndHandler.current?.();
      };
      document.addEventListener("mousedown", onMouseDown, true);
      document.addEventListener("click", onPointClick, true);
      document.addEventListener("keydown", onPointKey);
      return () => {
        document.removeEventListener("mousedown", onMouseDown, true);
        document.removeEventListener("click", onPointClick, true);
        document.removeEventListener("keydown", onPointKey);
        map.setDefaultCursor?.("default");
      };
    }

    const finish = () => {
      // 双击前一定会补发两次 click，末尾会留下重复点，定稿时去掉
      while (path.length > 1 && samePoint(path[path.length - 1], path[path.length - 2])) {
        path.pop();
      }
      const minimum = tool === "area" ? 3 : 2;
      if (path.length >= minimum) {
        featureHandler.current?.({ id: newId(), kind: tool, path: [...path] });
      }
      clearDraft();
      toolEndHandler.current?.();
    };

    const onClick = (event: MouseEvent) => {
      if (!container.contains(event.target as Node)) return;
      if (!isMapClick(event)) return;

      // 双击收尾：时间近 + 屏幕位移极小才算，避免把靠得近的两个节点误判成双击
      const now = Date.now();
      if (
        lastClick &&
        now - lastClick.time < 400 &&
        Math.abs(event.clientX - lastClick.x) <= 6 &&
        Math.abs(event.clientY - lastClick.y) <= 6
      ) {
        lastClick = null;
        finish();
        return;
      }

      const coord = toCoord(event);
      if (!coord) return;
      lastClick = { time: now, x: event.clientX, y: event.clientY };
      path.push(coord);
      drawDraft();
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        clearDraft();
        toolEndHandler.current?.();
        return;
      }
      if (event.key === "Enter") {
        event.preventDefault();
        finish();
        return;
      }
      if (event.key === "Backspace" && path.length > 0) {
        event.preventDefault();
        path.pop();
        drawDraft();
      }
    };

    document.addEventListener("mousedown", onMouseDown, true);
    document.addEventListener("click", onClick, true);
    document.addEventListener("keydown", onKeyDown);

    return () => {
      document.removeEventListener("mousedown", onMouseDown, true);
      document.removeEventListener("click", onClick, true);
      document.removeEventListener("keydown", onKeyDown);
      map.setDefaultCursor?.("default");
      clearDraft();
    };
  }, [tool, status, draftColor, mapRef, amapRef, containerRef]);

  return (
    <div className="absolute inset-0">
      {/*
        注意：高德 SDK 会给这个节点加上 `.amap-container` 类，其自带 CSS 把
        position 覆盖成 relative，导致 Tailwind 的 absolute inset-0 不再产生尺寸，
        容器高度会塌陷成 0（canvas 变 0×0，地图一片空白）。
        因此这里必须用内联 width/height: 100%（内联优先级高于类样式），
        由父级 `absolute inset-0` 提供确定高度。
      */}
      <div ref={containerRef} style={{ width: "100%", height: "100%" }} />

      {status === "loading" ? (
        <div className="app-map-state">
          <p className="app-map-state-label">正在载入地图</p>
        </div>
      ) : null}

      {status === "error" ? (
        <div className="app-map-state">
          <div className="app-map-error">
            <p className="app-map-error-title">地图未能载入</p>
            {errorMsg ? <code className="app-map-error-code">{errorMsg}</code> : null}
            <p className="app-map-error-hint">
              检查 .env.local 里的高德 Key 与安全密钥，并确认域名白名单包含当前访问地址
            </p>
          </div>
        </div>
      ) : null}
    </div>
  );
}
