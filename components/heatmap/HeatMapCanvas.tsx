"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { AMapMapInstance } from "@/types/amap";
import type { HeatLink, HeatPoint } from "@/lib/heat/excel";
import { HEAT_RAMPS, type HeatRampKey } from "@/lib/heat/ramp";import {
  DEFAULT_MAP_THEME,
  getMapTheme,
  mapStyleOf,
  subscribeMapTheme,
} from "@/lib/map-theme";

import {
  gradientToColors,
  HEAT_SHAPES,
  type HeatShape,
} from "@/lib/heat/shape";
import {
  AMAP_KEY_MISSING,
  HAS_AMAP_KEY,
  loadAmap,
  loadLoca,
  type AmapSdk,
  type LocaContainer,
  type LocaGeoJsonSource,
  type LocaLayer,
  type LocaSdk,
} from "@/lib/amap/loader";



// ---- 热力图自己的视野 ----
// 底图主题跟全站一致（顶栏可切），这里只固定初始中心与缩放级别
const DEFAULT_CENTER: [number, number] = [116.397, 39.909];
const DEFAULT_ZOOM = 11;

type Status = "loading" | "ready" | "error";

/** Loca 的取数函数；提到模块级，避免每次渲染换新引用触发重算 */
const readCount = (_index: number, feature: { properties?: { count?: number } }) =>
  feature?.properties?.count ?? 1;

const EMPTY_GEO: { type: "FeatureCollection"; features: unknown[] } = {
  type: "FeatureCollection",
  features: [],
};

/** 两点大圆距离（米），用来定弧顶高度与视野范围 */
function haversine(
  aLng: number,
  aLat: number,
  bLng: number,
  bLat: number,
): number {
  const R = 6371000;
  const rad = Math.PI / 180;
  const dLat = (bLat - aLat) * rad;
  const dLng = (bLng - aLng) * rad;
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(aLat * rad) * Math.cos(bLat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * Loca 的回调在不同图层拿到的东西不一样：
 * 聚合层（蜂窝 / 网格）给的是格子对象 { coordinates: [{ properties }] }，
 * 棱柱给的是原始 feature { properties: { count } }。
 * 这里统一取值：能按格子求和就求和，否则读 properties.count。
 */
type LocaCell = {
  coordinates?: unknown[];
  properties?: { count?: number };
  count?: number;
};

function countOf(cell?: LocaCell | null): number {
  if (!cell) return 0;
  const coords = cell.coordinates;
  if (Array.isArray(coords) && coords.length) {
    const first = coords[0] as { properties?: { count?: number } } | undefined;
    if (first && typeof first === "object" && "properties" in first) {
      let sum = 0;
      for (const item of coords as { properties?: { count?: number } }[]) {
        sum += item?.properties?.count ?? 0;
      }
      return sum;
    }
  }
  return cell.properties?.count ?? cell.count ?? 0;
}

type HeatMapCanvasProps = {
  points: HeatPoint[];
  /** 来回数据的起终点；和 points 二选一 */
  links: HeatLink[];
  /** 每次导入换一个 id，触发一次 fitView；调参数不重新定位 */
  fitKey: string | null;
  shape: HeatShape;
  /** 当前形态的尺寸：热力是像素半径，蜂窝/网格是米 */
  radius: number;
  /** 0 ~ 100 */
  opacity: number;
  /** 抬升高度；热力是 px，蜂窝/网格是米。0 就是平面 */
  height: number;
  ramp: HeatRampKey;
};

export default function HeatMapCanvas({
  points,
  links,
  fitKey,
  shape,
  radius,
  opacity,
  height,
  ramp,
}: HeatMapCanvasProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<AMapMapInstance | null>(null);
  const amapRef = useRef<AmapSdk | null>(null);
  const locaSdkRef = useRef<LocaSdk | null>(null);
  const locaRef = useRef<LocaContainer | null>(null);
  const layerRef = useRef<LocaLayer | null>(null);
  const sourceRef = useRef<LocaGeoJsonSource | null>(null);
  const addedRef = useRef(false);
  /** 已建图层对应的形态；和当前 shape 不一致时要重建图层 */
  const shapeRef = useRef<HeatShape | null>(null);
  const fittedRef = useRef<string | null>(null);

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
  const [errorMsg, setErrorMsg] = useState(HAS_AMAP_KEY ? "" : AMAP_KEY_MISSING);
  const [ready, setReady] = useState(false);

  const heatMax = useMemo(
    () => points.reduce((max, point) => Math.max(max, point.count), 0),
    [points],
  );

  // Loca 只吃标准 GeoJSON，这里把点转成 FeatureCollection
  const pointGeo = useMemo(
    () => ({
      type: "FeatureCollection" as const,
      features: points.map((point) => ({
        type: "Feature" as const,
        properties: { count: point.count },
        geometry: {
          type: "Point" as const,
          coordinates: [point.lng, point.lat],
        },
      })),
    }),
    [points],
  );

  // 飞线：PulseLinkLayer 吃的是「两点 LineString」，直接用表格里的起终点。
  const linkData = useMemo(() => {
    if (shape !== "link" || !links.length) {
      return { geo: EMPTY_GEO, maxDist: 0 };
    }
    let maxDist = 0;
    const features = links.map((link) => {
      const dist = haversine(
        link.fromLng,
        link.fromLat,
        link.toLng,
        link.toLat,
      );
      if (dist > maxDist) maxDist = dist;
      return {
        type: "Feature" as const,
        properties: { count: link.count },
        geometry: {
          type: "LineString" as const,
          coordinates: [
            [link.fromLng, link.fromLat],
            [link.toLng, link.toLat],
          ],
        },
      };
    });

    return {
      geo: { type: "FeatureCollection" as const, features },
      maxDist,
    };
  }, [shape, links]);

  const geojson = shape === "link" ? linkData.geo : pointGeo;

  // 三种形态的样式口径不同：
  // - HeatMapLayer：gradient 对象，unit 决定 radius/height 的量纲
  // - Hexagon/GridLayer：color 只能是等距色带数组，radius 是格子尺寸
  const style = useMemo(() => {
    const meta = HEAT_SHAPES[shape];
    const base = {
      radius,
      unit: meta.unit,
      height,
      // 从最低点到最高点的变化曲线，默认偏「上凸」，看着更像柱体
      heightBezier: [0.4, 0.2, 0.4, 0.8],
      opacity: [0, opacity / 100] as [number, number],
      max: Math.max(1, heatMax),
      value: readCount,
    };

    if (shape === "heat") {
      return { ...base, gradient: HEAT_RAMPS[ramp].gradient };
    }

    // 飞线用 PulseLink：纯 LinkLayer 只有 1px 细线，浅色底图上几乎看不见。
    // 弧顶给成「最远那条线的距离 x 比例」，短弧也不会塌成直线。
    if (shape === "link") {
      return {
        lineColors: gradientToColors(HEAT_RAMPS[ramp].gradient),
        // [起点宽, 终点宽]，单位 px
        lineWidth: [3, 7],
        // 弧顶 = 最远那条线的距离 x 弧高比例。
        // 试过传函数（按 properties、按 feature.distance）和传字段名（"h"），
        // Loca 都不认：函数被忽略、字段名直接让整层不渲染。只能传常量，
        // 所以比例默认调小到 25%，否则短弧会被拱到最长弧的高度、糊成扇面。
        height: Math.max(50, linkData.maxDist * (radius / 100)),
        // 光点沿线飞的速度与拖尾长度，单位都是 px
        speed: 24,
        flowLength: 36,
        smoothSteps: 60,
        unit: "px",
      };
    }

    // Hexagon / Grid 的样式 schema 和热力层完全不同（读 Loca 源码确认）：
    // 没有 gradient，也没有 color 数组，颜色只能走 topColor / sideTopColor /
    // sideBottomColor；而且 height 默认 0，零高度的棱柱根本不会画出来。
    const colors = gradientToColors(HEAT_RAMPS[ramp].gradient);
    // 饱和映射的基准：格子是求和后的量级，用单点最大值当分母会一片红
    const span = Math.max(1, heatMax) * 1.5;

    // 色带只有几个离散节点，直接按档取色会变成「信号灯」，
    // 这里在相邻节点之间做 rgb 线性插值，过渡才连续。
    const toRgb = (hex: string): [number, number, number] => [
      parseInt(hex.slice(1, 3), 16),
      parseInt(hex.slice(3, 5), 16),
      parseInt(hex.slice(5, 7), 16),
    ];
    const pickColor = (t: number) => {
      const clamped = Math.min(1, Math.max(0, t));
      const last = colors.length - 1;
      const pos = clamped * last;
      const index = Math.min(last - 1, Math.max(0, Math.floor(pos)));
      const frac = pos - index;
      const a = toRgb(colors[index]);
      const b = toRgb(colors[index + 1] ?? colors[index]);
      const mixed = [
        Math.round(a[0] + (b[0] - a[0]) * frac),
        Math.round(a[1] + (b[1] - a[1]) * frac),
        Math.round(a[2] + (b[2] - a[2]) * frac),
      ];
      return `rgb(${mixed.join(",")})`;
    };

    // topColor 的回调拿到的不是原始点，而是聚合后的格子：
    //   { rowCol, center, coordinates: [{ lnglat, properties }], value, min, max }
    // 实测 value / min / max 在没有 DataSet 配置时恒为 0，
    // 可靠的做法是自己把格子里的点求和。
    const colorOf = (
      _i: number,
      cell: { coordinates?: { properties?: { count?: number } }[] },
    ) => {
      let sum = 0;
      for (const point of cell?.coordinates ?? []) {
        sum += point?.properties?.count ?? 0;
      }
      // 饱和映射：sum/(sum+span) 到不了 1，高低两端都留得住层次
      return pickColor(sum / (sum + span));
    };

    // 棱柱是「一个点一根柱子」，不走聚合：回调拿到的是原始 feature，
    // 没有 coordinates 数组，颜色按单点数值归一化。
    if (shape === "prism") {
      // 回调签名和蜂窝一致：(index, feature)。第一个参数是序号，
      // 写成单参会把序号当 feature，取不到 count，柱子全是最低色
      const colorOfPoint = (_i: number, cell: LocaCell) =>
        pickColor(countOf(cell) / Math.max(1, heatMax));
      // 柱子高度跟着数值走，统一高度只能看出「有柱子」，看不出「谁更高」。
      // height 是 attribute 字段，可以传函数；低值留一点基础高度，不然小点会消失。
      const heightOf = (_i: number, cell: LocaCell) => {
        if (height <= 0) return 0;
        const ratio = Math.max(0, Math.min(1, countOf(cell) / Math.max(1, heatMax)));
        return Math.max(6, height * ratio);
      };
      return {
        radius,
        unit: meta.unit,
        height: heightOf,
        // 6 边就是常见的六棱柱，立体感比 3 边稳
        sideNumber: 6,
        altitude: 0,
        topColor: colorOfPoint,
        sideTopColor: colorOfPoint,
        sideBottomColor: colorOfPoint,
      };
    }

    return {
      radius,
      unit: meta.unit,
      gap: 0,
      altitude: 0,
      height,
      value: "count",
      // 格子内聚合口径：sum 按数据列求和，换成 count 就是数点个数
      mode: "sum" as const,
      topColor: colorOf,
      sideTopColor: colorOf,
      sideBottomColor: colorOf,
    };
  }, [shape, radius, height, ramp, opacity, heatMax, linkData.maxDist]);

  // 建图是异步的，回调里要拿最新数据与样式；这里只存，不参与渲染
  const geojsonRef = useRef(geojson);
  useEffect(() => {
    geojsonRef.current = geojson;
  }, [geojson]);

  const styleRef = useRef(style);
  useEffect(() => {
    styleRef.current = style;
  }, [style]);

  useEffect(() => {
    if (!HAS_AMAP_KEY) return;
    let disposed = false;
    let observer: ResizeObserver | null = null;
    let fallback: ReturnType<typeof setTimeout> | null = null;

    Promise.all([loadAmap(), loadLoca()])
      .then(([AMap, Loca]) => {
        if (disposed) return;
        const el = containerRef.current;
        if (!el) return;

        amapRef.current = AMap;
        locaSdkRef.current = Loca;

        // 容器为 0 尺寸时高德会兜底成 500×255 且不再修正，必须等布局就绪再建
        const create = (force: boolean) => {
          if (disposed || mapRef.current) return;
          if (!force && (el.clientWidth === 0 || el.clientHeight === 0)) return;

          const map = new AMap.Map(el, {
            zoom: DEFAULT_ZOOM,
            center: DEFAULT_CENTER,
            mapStyle: mapStyleOf(themeRef.current),
            // 3D 才能让 height 生效；pitch 0 保证默认仍是正俯视，
            // 用户自己拖动才会倾斜，不拖和 2D 看起来一样
            viewMode: "3D",
            pitch: 0,
            rotateEnable: true,
            resizeEnable: true,
            doubleClickZoom: true,
          });
          mapRef.current = map;

          const loca = new Loca.Container({ map });
          locaRef.current = loca;
          // 图层延迟到有数据时再建。Loca 的图层在 setSource 之前没有
          // 内部渲染对象，提前 new / add / hide 会抛 "reading 'LC'"。
          // Loca 是持续渲染的，不 start 就什么都看不到
          loca.animate.start();



          setReady(true);
          setStatus("ready");
        };

        create(false);

        observer = new ResizeObserver(() => {
          if (disposed) return;
          if (mapRef.current) {
            mapRef.current.resize?.();
            locaRef.current?.resize?.();
          } else {
            create(false);
          }
        });
        observer.observe(el);

        fallback = setTimeout(() => {
          if (!disposed && !mapRef.current) create(true);
        }, 1500);
      })
      .catch((err: unknown) => {
        if (disposed) return;
        console.error("[loca-heat] init failed:", err);
        setErrorMsg(err instanceof Error ? err.message : String(err));
        setStatus("error");
      });

    return () => {
      disposed = true;
      observer?.disconnect();
      if (fallback) clearTimeout(fallback);
      // Loca 要先停动画再销毁，否则 rAF 会继续跑一帧访问已销毁的 canvas
      locaRef.current?.animate?.stop?.();
      locaRef.current?.destroy?.();
      locaRef.current = null;
      layerRef.current = null;
      sourceRef.current = null;
      addedRef.current = false;
      shapeRef.current = null;
      mapRef.current?.destroy();
      mapRef.current = null;
      amapRef.current = null;
      locaSdkRef.current = null;
    };
  }, []);

  // Loca 是持续 rAF 渲染，页面切到后台时该停下来，否则白耗 GPU
  useEffect(() => {
    const onVisibility = () => {
      const loca = locaRef.current;
      if (!loca) return;
      if (document.hidden) loca.animate.stop();
      else loca.animate.start();
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, []);

  // 数据或形态变化 → 建/换图层。
  // 形态换了要销毁旧图层：三种图层的构造函数与样式口径都不同，不能复用。
  useEffect(() => {
    const loca = locaRef.current;
    const Loca = locaSdkRef.current;
    if (!loca || !Loca || !ready) return;

    if (layerRef.current && shapeRef.current !== shape) {
      const old = layerRef.current;
      if (typeof loca.remove === "function") loca.remove(old);
      else old.destroy?.();
      layerRef.current = null;
      sourceRef.current = null;
      addedRef.current = false;
    }
    shapeRef.current = shape;

    if (!geojson.features.length) {
      layerRef.current?.hide?.();
      sourceRef.current = null;
      return;
    }

    let layer = layerRef.current;
    if (!layer) {
      const Ctor =
        shape === "hexagon"
          ? Loca.HexagonLayer
          : shape === "grid"
            ? Loca.GridLayer
            : shape === "prism"
              ? Loca.PrismLayer
              : shape === "link"
                ? Loca.PulseLinkLayer
                : Loca.HeatMapLayer;
      layer = new Ctor({
        loca,
        zIndex: 130,
        opacity: 1,
        visible: true,
        zooms: [2, 22],
      });
      layerRef.current = layer;
    }

    const source = new Loca.GeoJSONSource({ data: geojson });
    sourceRef.current = source;
    // Loca 2.0 的标准顺序：setSource 喂数据 → setStyle 设样式 → add。
    // 不能把样式塞进 setSource 的第二个参数——HeatMapLayer 能吃，
    // Hexagon / Grid 不吃，表现为图层建了但一层都画不出来。
    if (layer.setStyle) {
      layer.setSource(source);
      layer.setStyle(styleRef.current);
    } else {
      layer.setSource(source, styleRef.current);
    }
    if (!addedRef.current) {
      loca.add(layer);
      addedRef.current = true;
    }
    layer.show?.();
  }, [geojson, shape, ready]);

  // 参数变化 → 只改样式，不重建数据源
  useEffect(() => {
    const layer = layerRef.current;
    if (!layer || !ready) return;
    if (layer.setStyle) {
      layer.setStyle(style);
    } else if (sourceRef.current) {
      layer.setSource(sourceRef.current, style);
    }
  }, [style, ready]);

  // 新数据集 → 把视野装进数据范围；avoid 顺序是 [上, 下, 左, 右]，左侧留 340px 给面板
  useEffect(() => {
    const map = mapRef.current;
    const AMap = amapRef.current;
    if (!map || !AMap || !fitKey) return;
    if (points.length === 0 && links.length === 0) return;
    if (fittedRef.current === fitKey) return;
    fittedRef.current = fitKey;

    let minLng = Infinity;
    let minLat = Infinity;
    let maxLng = -Infinity;
    let maxLat = -Infinity;
    for (const point of points) {
      if (point.lng < minLng) minLng = point.lng;
      if (point.lng > maxLng) maxLng = point.lng;
      if (point.lat < minLat) minLat = point.lat;
      if (point.lat > maxLat) maxLat = point.lat;
    }
    // 来回数据没有点，范围要由起终点决定
    for (const link of links) {
      for (const [lng, lat] of [
        [link.fromLng, link.fromLat],
        [link.toLng, link.toLat],
      ] as [number, number][]) {
        if (lng < minLng) minLng = lng;
        if (lng > maxLng) maxLng = lng;
        if (lat < minLat) minLat = lat;
        if (lat > maxLat) maxLat = lat;
      }
    }

    // 单点 / 近似单点时给一个最小跨度，否则 setBounds 会怼到最大级别
    const MIN_SPAN = 0.01;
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

    const bounds = new AMap.Bounds([minLng, minLat], [maxLng, maxLat]);
    // avoid 顺序是 [上, 下, 左, 右]，单位像素。
    // 桌面左侧面板 300 + 边距，要留 340；窄屏面板铺在上面，再留 340 会把点顶出屏幕。
    const width = containerRef.current?.clientWidth ?? 0;
    const avoid: [number, number, number, number] =
      width > 0 && width < 900 ? [64, 64, 32, 32] : [80, 80, 340, 80];
    map.setBounds?.(bounds, false, avoid);
  }, [fitKey, points, links]);

  return (
    <div className="absolute inset-0">
      {/*
        高德会给这个节点加 .amap-container（position: relative），
        Tailwind 的尺寸会被覆盖，必须用内联 width/height 撑开。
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
