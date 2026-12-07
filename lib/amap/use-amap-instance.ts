"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { AMapMapInstance } from "@/types/amap";
import {
  DEFAULT_MAP_THEME,
  getMapTheme,
  mapStyleOf,
  subscribeMapTheme,
} from "@/lib/map-theme";
import { AMAP_KEY_MISSING, HAS_AMAP_KEY, loadAmap, type AmapSdk } from "./loader";

/**
 * 高德地图实例的创建与销毁。
 *
 * 绘图页（AmapMap）与热力图页（HeatMapCanvas）原本各写一遍：拉 SDK、
 * 等容器有尺寸再建图、ResizeObserver 跟随、1.5s 兜底、订阅底图主题、
 * 加载/失败两态渲染。现在收在这里，两个组件只管自己的覆盖物与图层。
 *
 * 只在挂载时建一次图：options 走 ref，改参数不会重建地图。
 */

export type AmapStatus = "loading" | "ready" | "error";

export type AmapInstanceOptions = {
  center: [number, number];
  zoom: number;
  /** 透传给 new AMap.Map 的其余参数：视图模式、交互开关等 */
  mapOptions?: Record<string, unknown>;
  /** 地图建好立刻调用一次：绑事件、建 Loca 容器 */
  onReady?: (map: AMapMapInstance, amap: AmapSdk) => void;
  /** 容器尺寸变化、地图已存在时调用（跟随 resize 的额外动作） */
  onResize?: () => void;
  /** 卸载时、地图销毁之前调用：停动画、销毁 Loca 容器等 */
  onDestroy?: () => void;
};

export function useAmapInstance(options: AmapInstanceOptions) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<AMapMapInstance | null>(null);
  const amapRef = useRef<AmapSdk | null>(null);

  const [status, setStatus] = useState<AmapStatus>(
    HAS_AMAP_KEY ? "loading" : "error",
  );
  const [errorMsg, setErrorMsg] = useState(HAS_AMAP_KEY ? "" : AMAP_KEY_MISSING);

  // 回调与参数都存 ref：建图 effect 只跑一次，不能被父级重渲染带着重建地图
  const optionsRef = useRef(options);
  useEffect(() => {
    optionsRef.current = options;
  });

  // 底图主题是跨页面的全局偏好，建图回调里要拿当前值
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

  useEffect(() => {
    if (!HAS_AMAP_KEY) return;

    let disposed = false;
    let observer: ResizeObserver | null = null;
    let fallback: ReturnType<typeof setTimeout> | null = null;

    loadAmap()
      .then((AMap) => {
        if (disposed) return;
        const el = containerRef.current;
        if (!el) return;
        const current = optionsRef.current;

        // 容器尺寸就绪后才创建。高德在容器为 0 尺寸时会兜底成 500×255，
        // 之后不再自动修正，表现为地图只占左上角一块、其余留白。
        const create = (force: boolean) => {
          if (disposed || mapRef.current) return;
          if (!force && (el.clientWidth === 0 || el.clientHeight === 0)) return;

          const map = new AMap.Map(el, {
            zoom: current.zoom,
            center: current.center,
            mapStyle: mapStyleOf(themeRef.current),
            resizeEnable: true,
            ...current.mapOptions,
          });
          amapRef.current = AMap;
          mapRef.current = map;
          optionsRef.current.onReady?.(map, AMap);
          setStatus("ready");
        };

        create(false);

        // 尺寸从 0 变为实际值后补建；已有地图时让地图跟随重算
        observer = new ResizeObserver(() => {
          if (disposed) return;
          if (mapRef.current) {
            mapRef.current.resize?.();
            optionsRef.current.onResize?.();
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
        console.error("[amap] init failed:", err);
        setErrorMsg(err instanceof Error ? err.message : String(err));
        setStatus("error");
      });

    return () => {
      disposed = true;
      observer?.disconnect();
      if (fallback) clearTimeout(fallback);
      optionsRef.current.onDestroy?.();
      mapRef.current?.destroy();
      mapRef.current = null;
      amapRef.current = null;
    };
  }, []);

  return { containerRef, mapRef, amapRef, theme, status, errorMsg };
}
