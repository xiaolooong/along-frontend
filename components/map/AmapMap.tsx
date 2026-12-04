"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  AMAP_KEY_MISSING,
  HAS_AMAP_KEY,
  loadAmap,
  type AmapSdk,
} from "@/lib/amap/loader";
import type { AMapMapInstance, AMapMouseEvent, AMapOverlay } from "@/types/amap";
import type { DrawTool, MapFeature } from "@/types/map-feature";import {
  DEFAULT_MAP_THEME,
  getMapTheme,
  mapStyleOf,
  subscribeMapTheme,
} from "@/lib/map-theme";



// 高德 GCJ-02 坐标，顺序是 [经度, 纬度]（与腾讯的纬度在前相反）
// 演示数据落在杭州一带，默认视野先停在那里；接后端后改为按数据范围 fitView
const DEFAULT_CENTER: [number, number] = [120.045, 30.285];
const DEFAULT_ZOOM = 12;

// 地图画布不认 oklch，主色另给一份 sRGB 值（对应变量 --accent-solid）
const FALLBACK_ACCENT = "#0485F7";
const VERTEX_FILL = "#FFFFFF";

type Status = "loading" | "ready" | "error";

type AmapMapProps = {
  /** 指针位置变化时上报 GCJ-02 经纬度；地图创建后先上报一次中心点 */
  onCoordChange?: (coord: [number, number]) => void;
  /** 当前绘制工具；null 表示地图回到常态浏览 */
  tool?: DrawTool;
  /** 已定稿的要素（已按图层显隐筛过，并带上图层颜色），地图按 id 增量增删覆盖物 */
  features?: MapFeature[];
  onFeatureAdd?: (feature: MapFeature) => void;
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

/** 把一条要素画成覆盖物；样式只在这里定义一次，草稿与定稿共用同一套观感 */
function buildOverlay(amap: AmapSdk, feature: MapFeature, fallback: string): AMapOverlay {
  // 颜色由所属图层决定，缺省回落到主题主色
  const color = feature.color ?? fallback;

  if (feature.kind === "point") {
    return new amap.CircleMarker({
      center: feature.coord,
      radius: 5,
      strokeColor: VERTEX_FILL,
      strokeWeight: 2,
      fillColor: color,
      fillOpacity: 1,
      zIndex: 120,
    });
  }
  if (feature.kind === "area") {
    return new amap.Polygon({
      path: feature.path,
      strokeColor: color,
      strokeWeight: 2,
      strokeOpacity: 1,
      fillColor: color,
      fillOpacity: 0.12,
      lineJoin: "round",
      zIndex: 100,
    });
  }
  return new amap.Polyline({
    path: feature.path,
    strokeColor: color,
    strokeWeight: 2,
    strokeOpacity: 1,
    lineJoin: "round",
    lineCap: "round",
    zIndex: 110,
  });
}

const newId = () => `f${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

const samePoint = (a: [number, number], b: [number, number]) =>
  Math.abs(a[0] - b[0]) < 1e-7 && Math.abs(a[1] - b[1]) < 1e-7;

export default function AmapMap({
  onCoordChange,
  tool = null,
  features = EMPTY_FEATURES,
  onFeatureAdd,
  draftColor,
  focus = null,
  onToolEnd,
}: AmapMapProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<AMapMapInstance | null>(null);
  const amapRef = useRef<AmapSdk | null>(null);
  // 回调与覆盖物表都放进 ref，避免父级重渲染时重建地图或重画
  const coordHandler = useRef(onCoordChange);
  const featureHandler = useRef(onFeatureAdd);
  const toolEndHandler = useRef(onToolEnd);
  const overlaysRef = useRef<Map<string, AMapOverlay>>(new Map());
  // 记录已经定位过的空间，避免父级重渲染时反复调整视野
  const focusKeyRef = useRef<string | null>(null);

  const [status, setStatus] = useState<Status>(HAS_AMAP_KEY ? "loading" : "error");

  // 底图主题是全局偏好，顶栏实时切换。
  // 建图回调里要拿当前值，所以另存一份 ref。
  const theme = useSyncExternalStore(
    subscribeMapTheme,
    getMapTheme,
    () => DEFAULT_MAP_THEME,
  );
  const themeRef = useRef(theme);
  useEffect(() => {
    themeRef.current = theme;
  }, [theme]);

  // 主题变了就调 setMapStyle，不重建地图
  useEffect(() => {
    mapRef.current?.setMapStyle?.(mapStyleOf(theme));
  }, [theme]);
  const [errorMsg, setErrorMsg] = useState<string>(
    AMAP_KEY_MISSING,
  );

  useEffect(() => {
    coordHandler.current = onCoordChange;
  }, [onCoordChange]);

  useEffect(() => {
    featureHandler.current = onFeatureAdd;
  }, [onFeatureAdd]);

  useEffect(() => {
    toolEndHandler.current = onToolEnd;
  }, [onToolEnd]);

  useEffect(() => {
    if (!HAS_AMAP_KEY) return;
    let disposed = false;
    let observer: ResizeObserver | null = null;
    let fallback: ReturnType<typeof setTimeout> | null = null;
    // ref 的对象身份不变，先取出来给 cleanup 用，避免 exhaustive-deps 警告
    const liveOverlays = overlaysRef.current;

    const handleMove = (e: AMapMouseEvent) => {
      const lnglat = e.lnglat;
      if (!lnglat) return;
      coordHandler.current?.([lnglat.getLng(), lnglat.getLat()]);
    };

    loadAmap()
      .then((AMap) => {
        if (disposed) return;
        const el = containerRef.current;
        if (!el) return;

        // 容器尺寸就绪后才创建。高德在容器为 0 尺寸时会兜底成 500×255，
        // 之后不再自动修正，表现为地图只占左上角一块、其余留白。
        const create = (force: boolean) => {
          if (disposed || mapRef.current) return;
          if (!force && (el.clientWidth === 0 || el.clientHeight === 0)) return;
          const map = new AMap.Map(el, {
            zoom: DEFAULT_ZOOM,
            center: DEFAULT_CENTER,
            mapStyle: mapStyleOf(themeRef.current),
            // 缩放控件由高德 SDK 内置提供，不自行绘制
            resizeEnable: true,
            // 双击是「结束绘制」的手势：构造时就关掉双击放大，
            // 否则定稿的那一刻地图会跟着缩放一级（缩放/滚轮照常可用）
            doubleClickZoom: false,
          });
          amapRef.current = AMap;
          mapRef.current = map;
          map.on("mousemove", handleMove);
          coordHandler.current?.(DEFAULT_CENTER);
          setStatus("ready");
        };

        create(false);

        // 尺寸从 0 变为实际值后补建；已有地图时让地图跟随重算
        observer = new ResizeObserver(() => {
          if (disposed) return;
          if (mapRef.current) {
            mapRef.current.resize?.();
          } else {
            create(false);
          }
        });
        observer.observe(el);

        // 兜底：布局异常时也保证地图能出来，避免永久停在加载态
        fallback = setTimeout(() => {
          if (!disposed && !mapRef.current) create(true);
        }, 1500);
      })
      .catch((err: unknown) => {
        if (disposed) return;
        const msg = err instanceof Error ? err.message : String(err);
        console.error("[amap] init failed:", err);
        setErrorMsg(msg);
        setStatus("error");
      });

    return () => {
      disposed = true;
      observer?.disconnect();
      if (fallback) clearTimeout(fallback);
      mapRef.current?.destroy();
      mapRef.current = null;
      amapRef.current = null;
      liveOverlays.clear();
    };
  }, []);

  // 定稿要素 → 覆盖物：按 id 增量补齐，消失的摘掉，不整体重绘
  useEffect(() => {
    const map = mapRef.current;
    const amap = amapRef.current;
    if (status !== "ready" || !map || !amap) return;

    const accent = accentColor();
    const live = overlaysRef.current;
    const keep = new Set<string>();

    features.forEach((feature) => {
      keep.add(feature.id);
      if (live.has(feature.id)) return;
      const overlay = buildOverlay(amap, feature, accent);
      live.set(feature.id, overlay);
      map.add(overlay);
    });

    Array.from(live.keys()).forEach((id) => {
      if (keep.has(id)) return;
      const overlay = live.get(id);
      if (overlay) map.remove(overlay);
      live.delete(id);
    });
  }, [features, status]);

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
  }, [focus, status]);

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
  }, [tool, status, draftColor]);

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
