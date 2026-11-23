"use client";

import { useEffect, useRef, useState } from "react";
import type { AMapMapInstance, AMapMouseEvent } from "@/types/amap";

const RAW_KEY = process.env.NEXT_PUBLIC_AMAP_KEY?.trim();
const RAW_SECRET = process.env.NEXT_PUBLIC_AMAP_SECURITY_CODE?.trim();
const HAS_KEY = Boolean(RAW_KEY) && Boolean(RAW_SECRET);

// 高德 GCJ-02 坐标，顺序是 [经度, 纬度]（与腾讯的纬度在前相反）
const DEFAULT_CENTER: [number, number] = [116.307503, 39.984104];
const DEFAULT_ZOOM = 12;

type Status = "loading" | "ready" | "error";

type AMapGlobal = {
  Map: new (container: HTMLElement, options: Record<string, unknown>) => AMapMapInstance;
};

declare global {
  interface Window {
    __amapOnReady?: () => void;
  }
}

let sdkPromise: Promise<AMapGlobal> | null = null;

function loadSdk(): Promise<AMapGlobal> {
  if (sdkPromise) return sdkPromise;
  sdkPromise = new Promise<AMapGlobal>((resolve, reject) => {
    const callbackName = "__amapOnReady";
    const w = window as unknown as { AMap?: Partial<AMapGlobal> };

    if (w.AMap && typeof w.AMap.Map === "function") {
      resolve(w.AMap as AMapGlobal);
      return;
    }

    let settled = false;
    let timer: ReturnType<typeof setTimeout>;

    const settle = (amap: AMapGlobal | null, err?: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (amap) {
        resolve(amap);
      } else {
        sdkPromise = null;
        reject(err ?? new Error("SDK 加载失败"));
      }
    };

    const tryResolve = () => {
      const amap = (window as unknown as { AMap?: AMapGlobal }).AMap;
      if (amap && typeof amap.Map === "function") {
        settle(amap);
      }
    };

    // 安全密钥必须在 SDK 加载前设置（2021-12-02 之后申请的 Key 必须配）
    (window as unknown as { _AMapSecurityConfig?: { securityJsCode: string } })._AMapSecurityConfig = {
      securityJsCode: HAS_KEY ? (RAW_SECRET as string) : "PLACEHOLDER",
    };

    window[callbackName] = tryResolve;

    const script = document.createElement("script");
    const key = HAS_KEY ? encodeURIComponent(RAW_KEY as string) : "PLACEHOLDER";
    script.src = `https://webapi.amap.com/maps?v=2.0&key=${key}&callback=${callbackName}`;
    script.charset = "utf-8";
    script.async = true;
    // callback 是官方推荐的就绪时机；onload 兜底（AMap 已就绪但回调未触发时）
    script.onload = tryResolve;
    script.onerror = () => settle(null, new Error("SDK 脚本加载失败，请检查网络或 Key"));
    timer = setTimeout(() => {
      settle(null, new Error("SDK 加载超时：请检查网络、Key/安全密钥，或浏览器控制台报错"));
    }, 12000);
    document.head.appendChild(script);
  });
  return sdkPromise;
}

export default function AmapMap() {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<AMapMapInstance | null>(null);
  const [status, setStatus] = useState<Status>(HAS_KEY ? "loading" : "error");
  const [errorMsg, setErrorMsg] = useState<string>("");
  const [coord, setCoord] = useState<[number, number]>(DEFAULT_CENTER);

  useEffect(() => {
    if (!HAS_KEY) {
      setErrorMsg("未配置 NEXT_PUBLIC_AMAP_KEY 或 NEXT_PUBLIC_AMAP_SECURITY_CODE");
      return;
    }
    let disposed = false;
    let observer: ResizeObserver | null = null;
    let fallback: ReturnType<typeof setTimeout> | null = null;

    const handleMove = (e: AMapMouseEvent) => {
      const lnglat = e.lnglat;
      if (!lnglat) return;
      setCoord([lnglat.getLng(), lnglat.getLat()]);
    };

    loadSdk()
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
            // 缩放控件由高德 SDK 内置提供（右下角），不自行绘制
            resizeEnable: true,
          });
          mapRef.current = map;
          map.on("mousemove", handleMove);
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

        // 兜底：布局异常时也保证地图能出来，避免永久停在「地图加载中」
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
    };
  }, []);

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

      {status === "ready" ? (
        <div className="app-coord" aria-hidden="true">
          <span className="app-coord-cross" />
          <span className="app-coord-value">
            {coord[0].toFixed(6)}, {coord[1].toFixed(6)}
          </span>
        </div>
      ) : null}

      {status === "loading" ? (
        <div className="absolute inset-0 z-10 grid place-items-center bg-neutral-100 text-sm text-neutral-500">
          地图加载中…
        </div>
      ) : null}

      {status === "error" ? (
        <div className="absolute inset-0 z-10 grid place-items-center bg-neutral-100 px-6">
          <div className="max-w-lg text-center text-sm leading-6 text-neutral-600">
            <p className="font-medium text-neutral-900">地图未加载</p>
            {errorMsg ? (
              <code className="mt-2 block break-words rounded-xl bg-neutral-900/5 px-3 py-2 text-left text-xs text-neutral-700">
                {errorMsg}
              </code>
            ) : null}
            <p className="mt-2">
              请在 .env.local 配置高德 Web 端 JS API 的 Key 与安全密钥，并确认域名白名单包含当前访问地址。
            </p>
          </div>
        </div>
      ) : null}
    </div>
  );
}
