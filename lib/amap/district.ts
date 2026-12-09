/**
 * 行政区查询：DistrictSearch + 边界归一化 + Douglas-Peucker 抽稀 + 本地缓存。
 *
 * 实测约束：
 * - boundaries 是 AMap.LngLat 对象数组，其他 SDK 版本可能给 [lng,lat] 或 "lng,lat"；
 * - 廊坊市是 2 环（北三县连成一块 + 主城），不是 4 个独立 Polygon；
 * - 关键词用 level:"city" 最稳；根节点用 "中国" 拉 34 个省级；
 * - DistrictSearch 有 QPS 限制，连续请求会返回 error。
 */
import { loadAmap, type AmapSdk } from "@/lib/amap/loader";
import type { AMapDistrict, AMapDistrictLevel } from "@/types/amap";
import type { LngLat } from "@/types/map-feature";

export type DistrictSummary = {
  name: string;
  adcode: string;
  level: AMapDistrictLevel;
  /** 还有下级可下钻；street 不算 */
  hasChildren: boolean;
  /** 由 adcode 前缀推出来的省级名，用于搜索候选消歧 */
  province?: string;
};

export type DistrictBoundary = DistrictSummary & {
  /** 抽稀后的全部环，[[lng,lat],...][] */
  rings: LngLat[][];
};

type DistrictSearchCtor = NonNullable<AmapSdk["DistrictSearch"]>;

const ROOT_KEYWORD = "中国";
const SEARCH_LEVEL: AMapDistrictLevel = "city";
const CACHE_KEY = "along.map.district.v1";
const CACHE_VERSION = 1;
const CACHE_TTL = 30 * 24 * 60 * 60 * 1000;
const CACHE_MAX = 40;
const BASE_TOLERANCE = 0.0002;
const MAX_TOLERANCE = 0.002;
const MAX_POINTS = 1800;
const SEARCH_LIMIT = 12;

/** 直筒子市：city 级别但没有区县，行尾不显示下钻箭头 */
const DIRECT_CITIES = new Set(["441900", "442000", "620200", "460400"]);

/** adcode 前两位 → 省级名；搜索「朝阳区」这类重名时用来消歧 */
const PROVINCES: Record<string, string> = {
  "11": "北京市",
  "12": "天津市",
  "13": "河北省",
  "14": "山西省",
  "15": "内蒙古自治区",
  "21": "辽宁省",
  "22": "吉林省",
  "23": "黑龙江省",
  "31": "上海市",
  "32": "江苏省",
  "33": "浙江省",
  "34": "安徽省",
  "35": "福建省",
  "36": "江西省",
  "37": "山东省",
  "41": "河南省",
  "42": "湖北省",
  "43": "湖南省",
  "44": "广东省",
  "45": "广西壮族自治区",
  "46": "海南省",
  "50": "重庆市",
  "51": "四川省",
  "52": "贵州省",
  "53": "云南省",
  "54": "西藏自治区",
  "61": "陕西省",
  "62": "甘肃省",
  "63": "青海省",
  "64": "宁夏回族自治区",
  "65": "新疆维吾尔自治区",
  "71": "台湾省",
  "81": "香港特别行政区",
  "82": "澳门特别行政区",
};

function provinceOf(adcode?: string): string | undefined {
  return adcode ? PROVINCES[adcode.slice(0, 2)] : undefined;
}

let ctorPromise: Promise<DistrictSearchCtor> | null = null;

function getCtor(): Promise<DistrictSearchCtor> {
  if (ctorPromise) return ctorPromise;
  ctorPromise = loadAmap()
    .then(
      (amap) =>
        new Promise<DistrictSearchCtor>((resolve, reject) => {
          try {
            amap.plugin("AMap.DistrictSearch", () => {
              const Ctor = amap.DistrictSearch;
              if (Ctor) resolve(Ctor);
              else reject(new Error("行政区查询插件未就绪"));
            });
          } catch {
            reject(new Error("行政区查询插件加载失败"));
          }
        }),
    )
    .catch((error: unknown) => {
      ctorPromise = null;
      throw error;
    });
  return ctorPromise;
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function searchOnce(
  level: AMapDistrictLevel,
  keyword: string,
  subdistrict: number,
  extensions: "base" | "all",
): Promise<AMapDistrict[]> {
  return getCtor().then(
    (Ctor) =>
      new Promise<AMapDistrict[]>((resolve, reject) => {
        const run = () =>
          new Promise<AMapDistrict[]>((innerResolve, innerReject) => {
            try {
              const search = new Ctor({ level, subdistrict, extensions });
              search.search(keyword, (status, result) => {
                if (status === "complete") {
                  innerResolve(result?.districtList ?? []);
                  return;
                }
                if (status === "no_data") {
                  innerResolve([]);
                  return;
                }
                innerReject(
                  new Error(result?.info || "行政区查询失败，请稍后再试"),
                );
              });
            } catch (error) {
              innerReject(
                error instanceof Error ? error : new Error("行政区查询失败"),
              );
            }
          });

        // QPS 被限流时给一次退避重试，避免用户刚打开就报错
        run()
          .catch(async () => {
            await wait(700);
            return run();
          })
          .then(resolve, reject);
      }),
  );
}

function isPointValue(value: unknown): boolean {
  if (Array.isArray(value)) return typeof value[0] === "number";
  if (typeof value === "string") return value.includes(",");
  if (value && typeof value === "object") {
    const point = value as { lng?: number; getLng?: () => number };
    return typeof point.getLng === "function" || typeof point.lng === "number";
  }
  return false;
}

function toLngLat(value: unknown): LngLat | null {
  if (Array.isArray(value)) {
    const lng = Number(value[0]);
    const lat = Number(value[1]);
    return Number.isFinite(lng) && Number.isFinite(lat) ? [lng, lat] : null;
  }

  if (typeof value === "string") {
    const [lng, lat] = value.split(",").map((part) => Number(part.trim()));
    return Number.isFinite(lng) && Number.isFinite(lat) ? [lng, lat] : null;
  }

  if (value && typeof value === "object") {
    const point = value as {
      lng?: number;
      lat?: number;
      getLng?: () => number;
      getLat?: () => number;
    };
    const lng =
      typeof point.getLng === "function" ? point.getLng() : point.lng;
    const lat =
      typeof point.getLat === "function" ? point.getLat() : point.lat;
    return typeof lng === "number" &&
      typeof lat === "number" &&
      Number.isFinite(lng) &&
      Number.isFinite(lat)
      ? [lng, lat]
      : null;
  }

  return null;
}

function closeRing(ring: LngLat[]): LngLat[] {
  if (ring.length === 0) return ring;
  const first = ring[0];
  const last = ring[ring.length - 1];
  return first[0] === last[0] && first[1] === last[1]
    ? ring
    : [...ring, first];
}

function normalizeRing(value: unknown): LngLat[] | null {
  if (!Array.isArray(value)) return null;
  const points = value
    .map(toLngLat)
    .filter((point): point is LngLat => point !== null);
  if (points.length < 3) return null;
  return closeRing(points);
}

function ringFromString(value: string): LngLat[] | null {
  const points = value
    .split(";")
    .map((part) => toLngLat(part))
    .filter((point): point is LngLat => point !== null);
  if (points.length < 3) return null;
  return closeRing(points);
}

/** 把 AMap 的 boundaries 统一成多环；点 / 单环 / 多环 / 字符串都兼容 */
export function normalizeBoundaries(value: unknown): LngLat[][] {
  if (typeof value === "string") {
    const ring = ringFromString(value);
    return ring ? [ring] : [];
  }
  if (!Array.isArray(value) || value.length === 0) return [];

  const first = value[0];
  if (typeof first === "string") {
    const rings = value
      .map((item) =>
        typeof item === "string" ? ringFromString(item) : normalizeRing(item),
      )
      .filter((ring): ring is LngLat[] => ring !== null);
    return rings;
  }

  if (isPointValue(first)) {
    const ring = normalizeRing(value);
    return ring ? [ring] : [];
  }

  return value
    .map(normalizeRing)
    .filter((ring): ring is LngLat[] => ring !== null);
}

function roundPoint(point: LngLat): LngLat {
  return [
    Math.round(point[0] * 1e5) / 1e5,
    Math.round(point[1] * 1e5) / 1e5,
  ];
}

function samePoint(a: LngLat, b: LngLat): boolean {
  return a[0] === b[0] && a[1] === b[1];
}

function squareSegmentDistance(
  point: LngLat,
  start: LngLat,
  end: LngLat,
): number {
  const dx = end[0] - start[0];
  const dy = end[1] - start[1];
  if (dx === 0 && dy === 0) {
    const px = point[0] - start[0];
    const py = point[1] - start[1];
    return px * px + py * py;
  }
  const t =
    ((point[0] - start[0]) * dx + (point[1] - start[1]) * dy) /
    (dx * dx + dy * dy);
  if (t <= 0) {
    const px = point[0] - start[0];
    const py = point[1] - start[1];
    return px * px + py * py;
  }
  if (t >= 1) {
    const px = point[0] - end[0];
    const py = point[1] - end[1];
    return px * px + py * py;
  }
  const px = point[0] - (start[0] + t * dx);
  const py = point[1] - (start[1] + t * dy);
  return px * px + py * py;
}

/** 对一条闭合环做 Douglas-Peucker；首尾点保留，输出仍闭合 */
export function simplifyRing(ring: LngLat[], tolerance: number): LngLat[] {
  if (ring.length <= 4) return closeRing(ring.map(roundPoint));

  const open = samePoint(ring[0], ring[ring.length - 1])
    ? ring.slice(0, -1)
    : ring.slice();
  if (open.length <= 3) return closeRing(open.map(roundPoint));

  const keep = new Uint8Array(open.length);
  keep[0] = 1;
  keep[open.length - 1] = 1;
  const threshold = tolerance * tolerance;
  const stack: [number, number][] = [[0, open.length - 1]];

  while (stack.length > 0) {
    const [start, end] = stack.pop() as [number, number];
    let maxDistance = threshold;
    let index = -1;
    for (let i = start + 1; i < end; i += 1) {
      const distance = squareSegmentDistance(open[i], open[start], open[end]);
      if (distance > maxDistance) {
        maxDistance = distance;
        index = i;
      }
    }
    if (index >= 0) {
      keep[index] = 1;
      stack.push([start, index], [index, end]);
    }
  }

  const simplified = open
    .filter((_, index) => keep[index] === 1)
    .map(roundPoint)
    .filter((point, index, list) => index === 0 || !samePoint(point, list[index - 1]));

  return closeRing(simplified.length >= 3 ? simplified : ring.map(roundPoint));
}

/** 全部环抽稀，总点数超过上限时自适应放大容差 */
export function simplifyRings(rings: LngLat[][]): LngLat[][] {
  let tolerance = BASE_TOLERANCE;
  let result = rings.map((ring) => simplifyRing(ring, tolerance));
  let total = result.reduce((sum, ring) => sum + ring.length, 0);

  while (total > MAX_POINTS && tolerance < MAX_TOLERANCE) {
    tolerance *= 2;
    result = rings.map((ring) => simplifyRing(ring, tolerance));
    total = result.reduce((sum, ring) => sum + ring.length, 0);
  }

  return result;
}

type CacheItem = {
  name: string;
  adcode: string;
  level: AMapDistrictLevel;
  province?: string;
  rings: LngLat[][];
  savedAt: number;
};

type CacheFile = { version: number; items: Record<string, CacheItem> };

const memoryCache = new Map<string, DistrictBoundary>();

function readCacheFile(): CacheFile {
  if (typeof window === "undefined") return { version: CACHE_VERSION, items: {} };
  try {
    const raw = window.localStorage.getItem(CACHE_KEY);
    if (!raw) return { version: CACHE_VERSION, items: {} };
    const parsed = JSON.parse(raw) as CacheFile;
    if (
      parsed?.version !== CACHE_VERSION ||
      !parsed.items ||
      typeof parsed.items !== "object"
    ) {
      return { version: CACHE_VERSION, items: {} };
    }
    return parsed;
  } catch {
    return { version: CACHE_VERSION, items: {} };
  }
}

function writeCacheFile(file: CacheFile) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(CACHE_KEY, JSON.stringify(file));
  } catch {
    // 配额满时丢掉整份缓存，下一次重新请求即可
    try {
      window.localStorage.removeItem(CACHE_KEY);
    } catch {
      // ignore
    }
  }
}

function getCachedBoundary(adcode: string): DistrictBoundary | null {
  const memory = memoryCache.get(adcode);
  if (memory) return memory;

  const file = readCacheFile();
  const item = file.items[adcode];
  if (!item) return null;
  if (Date.now() - item.savedAt > CACHE_TTL) {
    delete file.items[adcode];
    writeCacheFile(file);
    return null;
  }

  const boundary: DistrictBoundary = {
    name: item.name,
    adcode: item.adcode,
    level: item.level,
    hasChildren: false,
    province: item.province,
    rings: item.rings,
  };
  memoryCache.set(adcode, boundary);
  return boundary;
}

function storeCachedBoundary(boundary: DistrictBoundary) {
  memoryCache.set(boundary.adcode, boundary);
  const file = readCacheFile();
  file.items[boundary.adcode] = {
    name: boundary.name,
    adcode: boundary.adcode,
    level: boundary.level,
    province: boundary.province,
    rings: boundary.rings,
    savedAt: Date.now(),
  };
  const entries = Object.entries(file.items)
    .sort(([, a], [, b]) => b.savedAt - a.savedAt)
    .slice(0, CACHE_MAX);
  file.items = Object.fromEntries(entries);
  writeCacheFile(file);
}

function toSummary(district: AMapDistrict): DistrictSummary {
  // subdistrict:1 只返回一层，子的 districtList 通常为空；按层级判断是否可下钻，
  // 直筒子市没有区县，单独排掉。
  const hasChildren =
    district.level === "province" ||
    (district.level === "city" && !DIRECT_CITIES.has(district.adcode));
  return {
    name: district.name,
    adcode: district.adcode,
    level: district.level,
    hasChildren,
    province: provinceOf(district.adcode),
  };
}

/** 浏览列表按 adcode 排，省 / 区县会回到官方顺序，不会每次刷新都换一排 */
function sortByAdcode(items: DistrictSummary[]): DistrictSummary[] {
  return [...items].sort((a, b) => a.adcode.localeCompare(b.adcode));
}

function isSelectableSummary(district: AMapDistrict): boolean {
  if (district.level === "country" || district.level === "street") return false;
  if (district.name === "市辖区") return false;
  // 「上海城区 / 北京城区」是直辖市的中转节点，选它等于选整个市域
  if (district.level === "city" && district.name.endsWith("城区")) return false;
  return true;
}

/** 关键词搜索：用 city 级别最宽容，省市县都能命中；adcode 再补两级兜底 */
export async function searchDistricts(
  keyword: string,
): Promise<DistrictSummary[]> {
  const query = keyword.trim();
  if (!query) return [];

  const levels: AMapDistrictLevel[] = /^\d{6}$/.test(query)
    ? ["city", "district", "province"]
    : [SEARCH_LEVEL];

  for (const level of levels) {
    const list = await searchOnce(level, query, 1, "base");
    const seen = new Set<string>();
    const items = list
      .filter(isSelectableSummary)
      .filter((district) => {
        if (seen.has(district.adcode)) return false;
        seen.add(district.adcode);
        return true;
      })
      .slice(0, SEARCH_LIMIT)
      .map(toSummary);
    if (items.length > 0) return items;
  }

  return [];
}

/** 浏览下级；根节点传 undefined；直辖市「XX城区」会平铺成区县 */
export async function browseDistricts(
  parent?: DistrictSummary,
): Promise<DistrictSummary[]> {
  if (!parent || parent.level === "country") {
    const list = await searchOnce("country", ROOT_KEYWORD, 1, "base");
    const country = list[0];
    return sortByAdcode(
      (country?.districtList ?? [])
        .filter((child) => child.level !== "street")
        .map(toSummary),
    );
  }

  const list = await searchOnce(parent.level, parent.adcode, 1, "base");
  const node = list[0];
  let children = (node?.districtList ?? []).filter(
    (child) => child.level !== "street",
  );

  if (parent.level === "province") {
    const urban = children.find(
      (child) => child.level === "city" && child.name.endsWith("城区"),
    );
    if (urban) {
      const inner = await searchOnce("city", urban.adcode, 1, "base");
      const districts = (inner[0]?.districtList ?? []).filter(
        (child) => child.level !== "street",
      );
      children = [...districts, ...children.filter((child) => child !== urban)];
    }
  }

  return sortByAdcode(children.map(toSummary));
}

/** 拉取并缓存一个行政区的多环边界；返回抽稀后的 rings */
export async function loadDistrictBoundary(
  item: DistrictSummary,
): Promise<DistrictBoundary> {
  const cached = getCachedBoundary(item.adcode);
  if (cached) return cached;

  const list = await searchOnce(item.level, item.adcode, 0, "all");
  const node = list[0];
  if (!node) throw new Error("没查到该行政区域");

  const rings = simplifyRings(normalizeBoundaries(node.boundaries));
  if (rings.length === 0) throw new Error("该行政区域没有边界数据");

  const boundary: DistrictBoundary = {
    name: node.name || item.name,
    adcode: node.adcode || item.adcode,
    level: node.level || item.level,
    hasChildren: false,
    province: item.province ?? provinceOf(item.adcode),
    rings,
  };
  storeCachedBoundary(boundary);
  return boundary;
}

/** 测试 / 手动清缓存用 */
export function clearDistrictCache() {
  memoryCache.clear();
  if (typeof window !== "undefined") {
    try {
      window.localStorage.removeItem(CACHE_KEY);
    } catch {
      // ignore
    }
  }
}
