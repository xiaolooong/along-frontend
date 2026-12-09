/**
 * 高德 JS API 2.0 与 Loca 2.0 的唯一加载入口。
 *
 * 绘图页（AmapMap）只用 JS API；热力图页（HeatMapCanvas）在 JS API 之上再叠 Loca。
 * 两者共用同一个 Key 与安全密钥，但底图样式、图层、交互各自独立。
 *
 * 四条硬约束：
 * 1. 安全密钥必须在 script 注入前写到 window._AMapSecurityConfig；
 * 2. 容器 0 尺寸时高德会兜底成 500×255 且不再修正，调用方要自己等布局；
 * 3. HeatMap 是异步插件，只有 plugin("AMap.HeatMap") 的回调里才有构造器；
 * 4. Loca 必须排在 JS API 之后加载（它读 window.AMap），且自带一份 key。
 */
import type {
  AMapDistrictLevel,
  AMapDistrictSearch,
  AMapMapInstance,
  AMapOverlay,
  AMapShape,
} from "@/types/amap";

const RAW_KEY = process.env.NEXT_PUBLIC_AMAP_KEY?.trim();
const RAW_SECRET = process.env.NEXT_PUBLIC_AMAP_SECURITY_CODE?.trim();

/** 两个页面共用一份环境变量判断 */
export const HAS_AMAP_KEY = Boolean(RAW_KEY) && Boolean(RAW_SECRET);

export const AMAP_KEY_MISSING =
  "未配置 NEXT_PUBLIC_AMAP_KEY 或 NEXT_PUBLIC_AMAP_SECURITY_CODE";

/** 热力层：高德未给 HeatMap 实例公开类型，只声明我们用到的方法 */
export type AmapHeatLayer = {
  setDataSet: (dataset: {
    data: { lng: number; lat: number; count: number }[];
    max?: number;
  }) => void;
  setOptions: (options: Record<string, unknown>) => void;
  show: () => void;
  hide: () => void;
  setMap?: (map: unknown) => void;
};

/** SDK 上我们真正用到的那部分构造函数 */
export type AmapSdk = {
  Map: new (
    container: HTMLElement,
    options: Record<string, unknown>,
  ) => AMapMapInstance;
  Bounds: new (southWest: [number, number], northEast: [number, number]) => unknown;
  CircleMarker: new (options: Record<string, unknown>) => AMapOverlay;
  Polyline: new (options: Record<string, unknown>) => AMapShape;
  Polygon: new (options: Record<string, unknown>) => AMapShape;
  /** 行政区查询插件，plugin("AMap.DistrictSearch") 回调后才挂上来 */
  DistrictSearch?: new (options: {
    level: AMapDistrictLevel;
    subdistrict: number;
    extensions: "base" | "all";
  }) => AMapDistrictSearch;
  plugin: (name: string | string[], callback: () => void) => void;
  /** 仅 plugin("AMap.HeatMap") 回调后存在 */
  HeatMap?: new (
    map: AMapMapInstance,
    options: Record<string, unknown>,
  ) => AmapHeatLayer;
};

/** GeoJSON 数据源，Loca 2.0 只吃标准 GeoJSON */
export type LocaGeoJsonSource = unknown;

export type LocaLayer = {
  /** Loca 2.0 的样式跟数据一起传；setStyle 用于后续只改样式 */
  setSource: (source: LocaGeoJsonSource, style?: Record<string, unknown>) => void;
  setStyle?: (style: Record<string, unknown>) => void;
  show?: () => void;
  hide?: () => void;
  destroy?: () => void;
};

export type LocaContainer = {
  add: (layer: LocaLayer) => void;
  remove?: (layer: LocaLayer) => void;
  animate: { start: () => void; stop: () => void };
  destroy?: () => void;
  resize?: () => void;
};

export type LocaSdk = {
  Container: new (options: { map: unknown }) => LocaContainer;
  /** 密度热力（平面或按高度隆起） */
  HeatMapLayer: new (options: Record<string, unknown>) => LocaLayer;
  /** 蜂窝聚合：点按六边形分箱，高度/颜色映射聚合值 */
  HexagonLayer: new (options: Record<string, unknown>) => LocaLayer;
  /** 网格聚合：正方形分箱 */
  GridLayer: new (options: Record<string, unknown>) => LocaLayer;
  /** 棱柱：一个点一根柱子，高度/颜色按数值 */
  PrismLayer: new (options: Record<string, unknown>) => LocaLayer;
  /** 弧线：两点之间的抛物弧（静态） */
  LinkLayer: new (options: Record<string, unknown>) => LocaLayer;
  /** 飞线：弧线 + 沿线流动的光点，飞线形态用这个 */
  PulseLinkLayer: new (options: Record<string, unknown>) => LocaLayer;
  GeoJSONSource: new (options: { data?: unknown; url?: string }) => LocaGeoJsonSource;
};

declare global {
  interface Window {
    __amapOnReady?: () => void;
    Loca?: LocaSdk;
  }
}

const AMAP_CALLBACK = "__amapOnReady";
const AMAP_TIMEOUT = 12000;
const LOCA_TIMEOUT = 15000;

const GL_TYPES = new Set(["webgl", "webgl2", "experimental-webgl"]);
let capturePatched = false;

/**
 * 让页面上所有 WebGL 画布可被截图。
 *
 * 高德 2.0 的底图、Loca 的图层都是 WebGL 画的。默认 preserveDrawingBuffer=false，
 * 浏览器合成完这一帧就把绘图缓冲清掉，此时 canvas.toDataURL() / html2canvas
 * 只能拿到空白图。高德自己的 `WebGLParams` 只作用于它的渲染器，Loca 自建的
 * context 不读那个参数，所以只能在 SDK 注入前把 getContext 包一层，给
 * webgl / webgl2 都补上该标志。
 *
 * 代价是每帧保留绘制缓冲（显存略升），对本项目一张地图可忽略。
 * 必须在 loadAmap 之前调用，context 建好后再补就没用了。
 */
export function enableCanvasCapture() {
  if (capturePatched || typeof window === "undefined") return;
  capturePatched = true;

  const proto = HTMLCanvasElement.prototype;
  const origin = proto.getContext as unknown as (
    type: string,
    attrs?: Record<string, unknown>,
  ) => unknown;

  proto.getContext = function (
    this: HTMLCanvasElement,
    type: string,
    attrs?: Record<string, unknown>,
  ) {
    if (GL_TYPES.has(type)) {
      return origin.call(this, type, { ...attrs, preserveDrawingBuffer: true });
    }
    return origin.call(this, type, attrs);
  } as unknown as typeof proto.getContext;
}

let sdkPromise: Promise<AmapSdk> | null = null;
let locaPromise: Promise<LocaSdk> | null = null;

const keyParam = () => (HAS_AMAP_KEY ? encodeURIComponent(RAW_KEY as string) : "PLACEHOLDER");

/** 拉起 JS API；同一个页面生命周期内只加载一次，失败会清空缓存允许重试 */
export function loadAmap(): Promise<AmapSdk> {
  // 截图用的 WebGL 补丁要先于任何 context 创建
  enableCanvasCapture();

  if (sdkPromise) return sdkPromise;

  sdkPromise = new Promise<AmapSdk>((resolve, reject) => {
    const w = window as unknown as { AMap?: Partial<AmapSdk> };

    // 已经就绪（比如上一页留下的）直接复用
    if (w.AMap && typeof w.AMap.Map === "function") {
      resolve(w.AMap as AmapSdk);
      return;
    }

    let settled = false;

    const settle = (amap: AmapSdk | null, err?: Error) => {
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
      const amap = (window as unknown as { AMap?: AmapSdk }).AMap;
      if (amap && typeof amap.Map === "function") settle(amap);
    };

    // 2021-12-02 之后申请的 Key 必须配安全密钥，且要在 script 之前设置
    (
      window as unknown as { _AMapSecurityConfig?: { securityJsCode: string } }
    )._AMapSecurityConfig = {
      securityJsCode: HAS_AMAP_KEY ? (RAW_SECRET as string) : "PLACEHOLDER",
    };

    window[AMAP_CALLBACK] = tryResolve;

    const script = document.createElement("script");
    script.src = `https://webapi.amap.com/maps?v=2.0&key=${keyParam()}&callback=${AMAP_CALLBACK}`;
    script.charset = "utf-8";
    script.async = true;
    // callback 是官方推荐的就绪时机；onload 兜底（AMap 已就绪但回调未触发时）
    script.onload = tryResolve;
    script.onerror = () =>
      settle(null, new Error("SDK 脚本加载失败，请检查网络或 Key"));

    const timer = setTimeout(() => {
      settle(null, new Error("SDK 加载超时：请检查网络、Key/安全密钥，或浏览器控制台报错"));
    }, AMAP_TIMEOUT);

    document.head.appendChild(script);
  });

  return sdkPromise;
}

/**
 * 拉起 Loca 2.0 可视化库。
 * 必须等 JS API 就绪后再注入——Loca 在初始化时会读 window.AMap。
 * Loca 只适用于 JS API 2.0，和 1.3.x 不兼容。
 */
export function loadLoca(): Promise<LocaSdk> {
  if (locaPromise) return locaPromise;

  locaPromise = loadAmap()
    .then(
      () =>
        new Promise<LocaSdk>((resolve, reject) => {
          const existing = (window as unknown as { Loca?: LocaSdk }).Loca;
          if (existing && typeof existing.Container === "function") {
            resolve(existing);
            return;
          }

          let settled = false;
          const settle = (sdk: LocaSdk | null, err?: Error) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            if (sdk) resolve(sdk);
            else reject(err ?? new Error("Loca 加载失败"));
          };

          const script = document.createElement("script");
          script.src = `https://webapi.amap.com/loca?v=2.0.0&key=${keyParam()}`;
          script.charset = "utf-8";
          script.async = true;
          script.onload = () => {
            const sdk = (window as unknown as { Loca?: LocaSdk }).Loca;
            if (sdk && typeof sdk.Container === "function") settle(sdk);
            else settle(null, new Error("Loca 脚本已加载，但未挂载 window.Loca"));
          };
          script.onerror = () =>
            settle(null, new Error("Loca 脚本加载失败，请检查网络或 Key"));

          const timer = setTimeout(() => {
            settle(null, new Error("Loca 加载超时（15s）：请检查网络或 Key 权限"));
          }, LOCA_TIMEOUT);

          document.head.appendChild(script);
        }),
    )
    .catch((err: unknown) => {
      // 失败要清缓存，否则这个页面再也重试不了
      locaPromise = null;
      throw err;
    });

  return locaPromise;
}
