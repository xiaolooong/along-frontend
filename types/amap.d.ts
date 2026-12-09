export interface AMapLngLat {
  getLng: () => number;
  getLat: () => number;
}

/** 行政区查询返回的坐标，可能是 LngLat 对象、[lng, lat] 或 "lng,lat" 字符串 */
export type AMapDistrictLevel =
  | "country"
  | "province"
  | "city"
  | "district"
  | "street";

export interface AMapDistrict {
  name: string;
  adcode: string;
  level: AMapDistrictLevel;
  center?: AMapLngLat;
  /** 多环边界；具体形态由 amap 版本决定，统一交给 district.ts 归一化 */
  boundaries?: unknown;
  districtList?: AMapDistrict[];
}

export interface AMapDistrictSearchResult {
  info?: string;
  infocode?: string;
  districtList?: AMapDistrict[];
}

export interface AMapDistrictSearch {
  search: (
    keyword: string,
    callback: (status: string, result?: AMapDistrictSearchResult) => void,
  ) => void;
}

export interface AMapMouseEvent {
  lnglat?: AMapLngLat;
}

export interface AMapOverlayEvent {
  originEvent?: MouseEvent;
  stopPropagation?: () => void;
}

/** 所有覆盖物的公共能力：挂到地图上 / 从地图上摘掉 / 改样式 / 点选 */
export interface AMapOverlay {
  setMap: (map: unknown) => void;
  on?: (event: string, handler: (e: AMapOverlayEvent) => void) => void;
  off?: (event: string, handler: (e: AMapOverlayEvent) => void) => void;
  setOptions?: (options: Record<string, unknown>) => void;
}

/** 线、面这类需要整体换路径的覆盖物 */
export interface AMapShape extends AMapOverlay {
  setPath: (path: [number, number][]) => void;
}

export interface AMapMapInstance {
  destroy: () => void;
  /** 地图容器 DOM；截图插件由它取宽高 */
  getContainer?: () => HTMLElement;
  setZoom: (zoom: number) => void;
  setCenter: (center: [number, number]) => void;
  getZoom: () => number;
  resize?: () => void;
  /** 运行时切换底图主题，不必重建地图 */
  setMapStyle?: (style: string) => void;
  /** 未选择工具时地图的默认光标，绘制时切成十字准星 */
  setDefaultCursor?: (cursor: string) => void;
  add: (overlay: AMapOverlay) => void;
  remove: (overlay: AMapOverlay) => void;
  /**
   * 把视野调整到给定范围。
   * avoid 是四边留白（顺序 [上, 下, 左, 右]，高德文档写作 [上,右,下,左]，以实测为准）。
   */
  setBounds?: (
    bounds: unknown,
    immediately?: boolean,
    avoid?: [number, number, number, number],
  ) => void;
  /** 容器内像素 → 经纬度；绘制走原生 click 时用它换算 */
  containerToLngLat?: (pixel: [number, number]) => AMapLngLat | null;
  on: (event: string, handler: (e: AMapMouseEvent) => void) => void;
  off: (event: string, handler: (e: AMapMouseEvent) => void) => void;
}
