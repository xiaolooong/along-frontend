import { readSheet } from "read-excel-file/browser";

/**
 * Excel → 热力数据。
 *
 * 支持两种表格，靠表头自动识别：
 * - 单点：经度 / 纬度 / 数据（数据可省，按 1）→ `kind: "point"`
 * - 来回：起点经度 / 起点纬度 / 终点经度 / 终点纬度 / 数据 → `kind: "link"`
 *
 * 只读第一个 sheet，第 1 行必须是表头；列顺序不限，按表头文字定位，
 * 这样用户拿别的系统导出的表也能直接用，不必先改成我们的模板。
 */

export type HeatPoint = {
  lng: number;
  lat: number;
  count: number;
};

export type HeatLink = {
  fromLng: number;
  fromLat: number;
  toLng: number;
  toLat: number;
  count: number;
};

export type HeatKind = "point" | "link";

export type HeatDataset = {
  /** 每次导入生成一个，用它触发 fitView，不随参数调整重复定位 */
  id: string;
  fileName: string;
  kind: HeatKind;
  /** kind === "point" 时有值，否则为空数组 */
  points: HeatPoint[];
  /** kind === "link" 时有值，否则为空数组 */
  links: HeatLink[];
  totalValue: number;
  /** 归一化上限，全 0 时兜底为 1 */
  max: number;
  /** 被跳过的行数（不含空行） */
  skipped: number;
  /** 前几条错误原因，给提示用 */
  errors: string[];
};

type Cell = string | number | boolean | Date | null | undefined;

const MAX_FILE_BYTES = 5 * 1024 * 1024;
export const MAX_HEAT_POINTS = 20000;

const LON_KEYS = ["经度", "lng", "lon", "longitude"];
const LAT_KEYS = ["纬度", "lat", "latitude"];
const VALUE_KEYS = ["数据", "数值", "value", "count"];

const FROM_LON_KEYS = [
  "起点经度",
  "起始经度",
  "出发经度",
  "startlng",
  "startlon",
  "fromlng",
  "fromlon",
];
const FROM_LAT_KEYS = [
  "起点纬度",
  "起始纬度",
  "出发纬度",
  "startlat",
  "fromlat",
];
const TO_LON_KEYS = [
  "终点经度",
  "到达经度",
  "结束经度",
  "endlng",
  "endlon",
  "tolng",
  "tolon",
];
const TO_LAT_KEYS = [
  "终点纬度",
  "到达纬度",
  "结束纬度",
  "endlat",
  "tolat",
];

const normalize = (value: Cell) =>
  String(value ?? "")
    .replace(/[\s_]/g, "")
    .toLowerCase();

const findColumn = (row: Cell[], keys: string[]) => {
  for (let i = 0; i < row.length; i += 1) {
    if (keys.includes(normalize(row[i]))) return i;
  }
  return -1;
};

/** 单元格 → 数字；空、布尔、日期、乱码一律返回 null，交给调用方决定是跳过还是按默认值 */
function toNumber(value: Cell): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "string") {
    const text = value.trim();
    if (!text) return null;
    const num = Number(text);
    return Number.isFinite(num) ? num : null;
  }
  return null;
}

const isEmptyRow = (row: Cell[]) =>
  row.every(
    (cell) => cell === null || cell === undefined || String(cell).trim() === "",
  );

const formatRow = (index: number) => `第 ${index + 1} 行`;

const inRange = (value: number | null, limit: number): value is number =>
  value === null ? false : value >= -limit && value <= limit;

export async function parseHeatFile(file: File): Promise<HeatDataset> {
  if (/\.xls$/i.test(file.name)) {
    throw new Error("不支持 .xls 老格式，请用 Excel 另存为 .xlsx 再上传");
  }
  if (!/\.xlsx$/i.test(file.name)) {
    throw new Error("只支持 .xlsx 文件");
  }
  if (file.size > MAX_FILE_BYTES) {
    throw new Error("文件超过 5 MB，请先筛选或拆分后再导入");
  }

  let rows: Cell[][];
  try {
    rows = await readSheet(file);
  } catch {
    throw new Error("文件解析失败，请确认是有效的 .xlsx");
  }

  if (!rows.length) throw new Error("表格是空的");

  const header = rows[0] ?? [];
  const fromLonAt = findColumn(header, FROM_LON_KEYS);
  const fromLatAt = findColumn(header, FROM_LAT_KEYS);
  const toLonAt = findColumn(header, TO_LON_KEYS);
  const toLatAt = findColumn(header, TO_LAT_KEYS);
  const lonAt = findColumn(header, LON_KEYS);
  const latAt = findColumn(header, LAT_KEYS);
  const valueAt = findColumn(header, VALUE_KEYS);

  const isLink = fromLonAt >= 0 && fromLatAt >= 0 && toLonAt >= 0 && toLatAt >= 0;

  if (!isLink && (lonAt < 0 || latAt < 0)) {
    throw new Error(
      "第 1 行没找到表头：单点要「经度 / 纬度」，来回要「起点经度 / 起点纬度 / 终点经度 / 终点纬度」",
    );
  }
  if (rows.length - 1 > MAX_HEAT_POINTS) {
    throw new Error(
      `最多 ${MAX_HEAT_POINTS.toLocaleString()} 行，当前 ${(rows.length - 1).toLocaleString()} 行，请先拆分`,
    );
  }

  const points: HeatPoint[] = [];
  const links: HeatLink[] = [];
  const errors: string[] = [];
  let skipped = 0;
  let totalValue = 0;
  let max = 0;

  const skip = (rowIndex: number, reason: string) => {
    skipped += 1;
    if (errors.length < 5) errors.push(`${formatRow(rowIndex)}：${reason}`);
  };

  const readValue = (row: Cell[]) => {
    const rawValue = valueAt >= 0 ? row[valueAt] : null;
    const isEmptyValue =
      valueAt < 0 ||
      rawValue === null ||
      rawValue === undefined ||
      String(rawValue).trim() === "";
    // 数据列留空按 1；整列不存在也按 1
    return isEmptyValue ? 1 : toNumber(rawValue);
  };

  for (let i = 1; i < rows.length; i += 1) {
    const row = rows[i] ?? [];
    if (isEmptyRow(row)) continue;

    if (isLink) {
      const fromLng = toNumber(row[fromLonAt]);
      const fromLat = toNumber(row[fromLatAt]);
      const toLng = toNumber(row[toLonAt]);
      const toLat = toNumber(row[toLatAt]);

      if (!inRange(fromLng, 180)) {
        skip(i, "起点经度缺失或超出范围（-180 ~ 180）");
        continue;
      }
      if (!inRange(fromLat, 90)) {
        skip(i, "起点纬度缺失或超出范围（-90 ~ 90）");
        continue;
      }
      if (!inRange(toLng, 180)) {
        skip(i, "终点经度缺失或超出范围（-180 ~ 180）");
        continue;
      }
      if (!inRange(toLat, 90)) {
        skip(i, "终点纬度缺失或超出范围（-90 ~ 90）");
        continue;
      }

      const count = readValue(row);
      if (count === null || count < 0) {
        skip(i, "数据必须是 ≥ 0 的数字");
        continue;
      }

      links.push({ fromLng, fromLat, toLng, toLat, count });
      totalValue += count;
      if (count > max) max = count;
      continue;
    }

    const lng = toNumber(row[lonAt]);
    const lat = toNumber(row[latAt]);

    if (!inRange(lng, 180)) {
      skip(i, "经度缺失或超出范围（-180 ~ 180）");
      continue;
    }
    if (!inRange(lat, 90)) {
      skip(i, "纬度缺失或超出范围（-90 ~ 90）");
      continue;
    }

    const count = readValue(row);
    if (count === null || count < 0) {
      skip(i, "数据必须是 ≥ 0 的数字");
      continue;
    }

    points.push({ lng, lat, count });
    totalValue += count;
    if (count > max) max = count;
  }

  const used = isLink ? links.length : points.length;
  if (!used) {
    const reason = errors[0] ? `（${errors[0]}）` : "";
    throw new Error(
      `没有可用数据${reason}，请检查${isLink ? "起终点经纬度" : "经纬度"}列`,
    );
  }

  return {
    id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    fileName: file.name,
    kind: isLink ? "link" : "point",
    points,
    links,
    totalValue,
    max: Math.max(1, max),
    skipped,
    errors,
  };
}
