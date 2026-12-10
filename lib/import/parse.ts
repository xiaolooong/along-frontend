import { readSheet } from "read-excel-file/browser";
import type { LngLat } from "@/types/map-feature";
import type { MapLayer, MapSpace } from "@/types/map-space";
import { LAYER_COLORS } from "@/types/map-space";
import type { NewFeature } from "@/lib/store/types";
import type {
  ImportBadItem,
  ImportKind,
  ImportLayerPlan,
  ParsedImport,
} from "./types";

/**
 * 要素导入解析器。
 *
 * 只读第一个 sheet、第一行是表头；类型必填，不再根据行数猜。
 * 线 / 面按「图层 + 名称」归组；点每行独立。
 */

type Cell = string | number | boolean | Date | null | undefined;

const MAX_FILE_BYTES = 5 * 1024 * 1024;
const MAX_ROWS = 5000;

const LAYER_KEYS = ["图层", "所属图层", "layer"];
const TYPE_KEYS = ["类型", "要素类型", "type"];
const LNG_KEYS = ["经度", "lng", "lon", "longitude"];
const LAT_KEYS = ["纬度", "lat", "latitude"];
const NAME_KEYS = ["名称", "要素名称", "name"];
const COLOR_KEYS = ["色号", "颜色", "color"];
const VISIBLE_KEYS = ["显隐", "可见", "visible"];

const normalize = (value: Cell) =>
  String(value ?? "")
    .replace(/^\uFEFF/, "")
    .replace(/[\s_]/g, "")
    .toLowerCase();

const cellText = (value: Cell) =>
  value === null || value === undefined ? "" : String(value).trim();

const findColumn = (row: Cell[], keys: string[]) => {
  for (let index = 0; index < row.length; index += 1) {
    if (keys.includes(normalize(row[index]))) return index;
  }
  return -1;
};

function toNumber(value: Cell): number | null {
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value === "string") {
    const text = value.trim();
    if (!text) return null;
    const number = Number(text);
    return Number.isFinite(number) ? number : null;
  }
  return null;
}

function inRange(value: number | null, limit: number): value is number {
  return value !== null && value >= -limit && value <= limit;
}

function parseKind(value: Cell): ImportKind | null {
  const text = normalize(value);
  if (["点", "点要素", "point", "p"].includes(text)) return "point";
  if (["线", "线要素", "折线", "line", "polyline"].includes(text)) {
    return "line";
  }
  if (["面", "面要素", "多边形", "area", "polygon"].includes(text)) {
    return "area";
  }
  return null;
}

function parseColor(value: Cell): { value?: string; error?: string } {
  const text = cellText(value);
  if (!text) return {};
  const matched = /^#?([0-9a-f]{6})$/i.exec(text);
  if (!matched) return { error: `色号「${text}」不是 #RRGGBB` };
  return { value: `#${matched[1].toUpperCase()}` };
}

function parseVisible(value: Cell): { value?: boolean; error?: string } {
  const text = normalize(value);
  if (!text) return {};
  if (["显示", "可见", "true", "1", "是", "y", "yes"].includes(text)) {
    return { value: true };
  }
  if (["隐藏", "不可见", "false", "0", "否", "n", "no"].includes(text)) {
    return { value: false };
  }
  return { error: `显隐值「${cellText(value)}」无法识别（用 显示/隐藏、1/0）` };
}

function dedupePath(points: LngLat[]): LngLat[] {
  const result: LngLat[] = [];
  for (const point of points) {
    const last = result[result.length - 1];
    if (!last || last[0] !== point[0] || last[1] !== point[1]) {
      result.push(point);
    }
  }
  return result;
}

function ringArea(points: LngLat[]): number {
  if (points.length < 3) return 0;
  let sum = 0;
  for (let index = 0; index < points.length; index += 1) {
    const current = points[index];
    const next = points[(index + 1) % points.length];
    sum += current[0] * next[1] - next[0] * current[1];
  }
  return Math.abs(sum / 2);
}

function rowLabel(row: number) {
  return `第 ${row} 行`;
}

type RawRow = {
  row: number;
  layer: string;
  name: string;
  kind: ImportKind;
  coord: LngLat | null;
  color?: string;
  visible?: boolean;
  errors: string[];
};

/**
 * 解析 xlsx，返回可提交的图层 / 要素计划和坏行清单。
 *
 * 坐标问题、类型问题、色号 / 显隐问题都只影响当前点行或线 / 面组；
 * 线 / 面组内任一顶点有问题，整组坏，避免静默改变几何。
 */
export async function parseImportFile(
  file: File,
  space: MapSpace,
): Promise<ParsedImport> {
  if (/\.xls$/i.test(file.name)) {
    throw new Error("不支持 .xls 老格式，请用 Excel 另存为 .xlsx 再导入");
  }
  if (!/\.xlsx$/i.test(file.name)) {
    throw new Error("只支持 .xlsx 文件");
  }
  if (file.size > MAX_FILE_BYTES) {
    throw new Error("文件超过 5 MB，请先筛选或拆分后再导入");
  }

  let rows: Cell[][];
  try {
    rows = (await readSheet(file)) as Cell[][];
  } catch {
    throw new Error("文件解析失败，请确认是有效的 .xlsx");
  }

  if (rows.length === 0) throw new Error("表格是空的");
  if (rows.length - 1 > MAX_ROWS) {
    throw new Error(
      `最多 ${MAX_ROWS.toLocaleString()} 行，当前 ${(rows.length - 1).toLocaleString()} 行，请先拆分`,
    );
  }

  const header = rows[0] ?? [];
  const layerAt = findColumn(header, LAYER_KEYS);
  const typeAt = findColumn(header, TYPE_KEYS);
  const lngAt = findColumn(header, LNG_KEYS);
  const latAt = findColumn(header, LAT_KEYS);
  const nameAt = findColumn(header, NAME_KEYS);
  const colorAt = findColumn(header, COLOR_KEYS);
  const visibleAt = findColumn(header, VISIBLE_KEYS);

  if (layerAt < 0) throw new Error("文件缺少『图层』列，无法确定要素归属");
  if (typeAt < 0) throw new Error("文件缺少『类型』列，无法确定要素类型");
  if (lngAt < 0 || latAt < 0) {
    throw new Error("文件缺少『经度』或『纬度』列，无法确定要素位置");
  }

  const layersByName = new Map<string, MapLayer[]>();
  for (const layer of space.layers) {
    const key = layer.name.trim();
    const list = layersByName.get(key) ?? [];
    list.push(layer);
    layersByName.set(key, list);
  }

  const badItems: ImportBadItem[] = [];
  const addBad = (rowsInGroup: number[], group: string | undefined, message: string) => {
    badItems.push({
      rows: [...new Set(rowsInGroup)].sort((a, b) => a - b),
      group,
      message,
    });
  };

  const layerPlans = new Map<string, ImportLayerPlan>();
  let newLayerOrder = 0;

  const getLayerPlan = (name: string): ImportLayerPlan | string => {
    const existing = layerPlans.get(name);
    if (existing) return existing;

    const matched = layersByName.get(name) ?? [];
    if (matched.length > 1) {
      return `当前空间有多个同名图层「${name}」，请先改图层名后再导入`;
    }

    if (matched.length === 1) {
      const layer = matched[0];
      const plan: ImportLayerPlan = {
        name,
        existingLayerId: layer.id,
        color: layer.color,
        isNew: false,
        hidden: !layer.visible,
        features: [],
      };
      layerPlans.set(name, plan);
      return plan;
    }

    const color = LAYER_COLORS[(space.layers.length + newLayerOrder) % LAYER_COLORS.length];
    newLayerOrder += 1;
    const plan: ImportLayerPlan = {
      name,
      color,
      isNew: true,
      hidden: false,
      features: [],
    };
    layerPlans.set(name, plan);
    return plan;
  };

  const groups = new Map<string, RawRow[]>();
  const typeIssueRows = new Map<string, number[]>();

  for (let index = 1; index < rows.length; index += 1) {
    const row = rows[index] ?? [];
    if (row.every((cell) => cell === null || cell === undefined || String(cell).trim() === "")) {
      continue;
    }

    const rowNumber = index + 1;
    const layer = cellText(row[layerAt]);
    const type = parseKind(row[typeAt]);
    const name = nameAt >= 0 ? cellText(row[nameAt]) : "";
    const groupKey = `${layer}\u0000${name}`;

    if (!layer) {
      addBad([rowNumber], name || undefined, "图层名为空");
      continue;
    }
    if (layer.length > 64) {
      addBad([rowNumber], name || undefined, `图层名超过 64 个字符：${layer}`);
      continue;
    }
    if (!type) {
      if (name) {
        const list = typeIssueRows.get(groupKey) ?? [];
        list.push(rowNumber);
        typeIssueRows.set(groupKey, list);
      }
      addBad([rowNumber], name || undefined, "类型缺失或不是点 / 线 / 面");
      continue;
    }

    if (type !== "point" && !name) {
      addBad([rowNumber], undefined, "线 / 面必须填写名称");
      continue;
    }
    if (name.length > 100) {
      addBad([rowNumber], name, "要素名称超过 100 个字符");
      continue;
    }

    const lng = toNumber(row[lngAt]);
    const lat = toNumber(row[latAt]);
    const color = colorAt >= 0 ? parseColor(row[colorAt]) : {};
    const visible = visibleAt >= 0 ? parseVisible(row[visibleAt]) : {};
    const errors: string[] = [];

    if (!inRange(lng, 180)) errors.push("经度缺失或超出范围（-180 ~ 180）");
    if (!inRange(lat, 90)) errors.push("纬度缺失或超出范围（-90 ~ 90）");
    if (color.error) errors.push(color.error);
    if (visible.error) errors.push(visible.error);

    const coord: LngLat | null =
      inRange(lng, 180) && inRange(lat, 90) ? [lng, lat] : null;

    if (type === "point") {
      if (errors.length > 0 || !coord) {
        addBad([rowNumber], name || undefined, errors.join("；") || "点位无效");
        continue;
      }
      const layerPlan = getLayerPlan(layer);
      if (typeof layerPlan === "string") {
        addBad([rowNumber], name || undefined, layerPlan);
        continue;
      }
      layerPlan.features.push({
        kind: "point",
        name: name || undefined,
        rows: [rowNumber],
        feature: {
          kind: "point",
          coord,
          name: name || undefined,
          color: color.value,
          visible: visible.value,
        },
      });
      continue;
    }

    const list = groups.get(groupKey) ?? [];
    list.push({
      row: rowNumber,
      layer,
      name,
      kind: type,
      coord,
      color: color.value,
      visible: visible.value,
      errors,
    });
    groups.set(groupKey, list);
  }

  const duplicateNames = new Map<string, Set<string>>();
  for (const layer of space.layers) {
    const names = new Set(
      layer.features
        .map((feature) => feature.name?.trim())
        .filter((name): name is string => Boolean(name)),
    );
    duplicateNames.set(layer.id, names);
  }

  let duplicates = 0;

  for (const [key, group] of groups) {
    const first = group[0];
    if (first.kind === "point") continue;
    const kind = first.kind;
    const rowsInGroup = group.map((item) => item.row);
    const reasons: string[] = [];

    const issueRows = typeIssueRows.get(key);
    if (issueRows?.length) {
      reasons.push(`组内存在类型缺失 / 非法行：${issueRows.map(rowLabel).join("、")}`);
    }

    const kinds = new Set(group.map((item) => item.kind));
    if (kinds.size > 1) reasons.push("组内类型不一致");

    for (const item of group) {
      if (item.errors.length > 0) {
        reasons.push(`${rowLabel(item.row)}：${item.errors.join("；")}`);
      }
    }

    if (reasons.length > 0) {
      addBad(rowsInGroup, first.name, reasons.join("；"));
      continue;
    }

    const rawPoints = group
      .map((item) => item.coord)
      .filter((point): point is LngLat => point !== null);
    const unique = dedupePath(rawPoints);
    const minimum = kind === "line" ? 2 : 3;

    if (unique.length < minimum) {
      addBad(
        rowsInGroup,
        first.name,
        `${kind === "line" ? "线" : "面"}至少需要 ${minimum} 个不同点，当前 ${unique.length} 个`,
      );
      continue;
    }

    const colors = [...new Set(group.map((item) => item.color).filter(Boolean))];
    if (colors.length > 1) {
      addBad(rowsInGroup, first.name, "同组色号不一致");
      continue;
    }

    const visibles = [...new Set(group.map((item) => item.visible).filter((value) => value !== undefined))];
    if (visibles.length > 1) {
      addBad(rowsInGroup, first.name, "同组显隐不一致");
      continue;
    }

    let path = unique;
    if (kind === "area") {
      const ring = unique[0][0] === unique[unique.length - 1][0] && unique[0][1] === unique[unique.length - 1][1]
        ? unique.slice(0, -1)
        : unique;
      if (ring.length < 3 || ringArea(ring) <= 1e-12) {
        addBad(rowsInGroup, first.name, "面面积必须大于 0");
        continue;
      }
      path = [...ring, ring[0]];
    }

    const layerPlan = getLayerPlan(first.layer);
    if (typeof layerPlan === "string") {
      addBad(rowsInGroup, first.name, layerPlan);
      continue;
    }

    if (layerPlan.existingLayerId) {
      const names = duplicateNames.get(layerPlan.existingLayerId);
      if (names?.has(first.name)) {
        duplicates += 1;
        continue;
      }
      names?.add(first.name);
    }

    const feature: NewFeature = {
      kind,
      path,
      name: first.name,
      color: colors[0] as string | undefined,
      visible: visibles[0] as boolean | undefined,
    };
    layerPlan.features.push({
      kind,
      name: first.name,
      rows: rowsInGroup,
      feature,
    });
  }

  const layers = [...layerPlans.values()].filter((layer) => layer.features.length > 0);
  const totalFeatures = layers.reduce((sum, layer) => sum + layer.features.length, 0);
  let pointCount = 0;
  let lineCount = 0;
  let areaCount = 0;

  for (const layer of layers) {
    for (const item of layer.features) {
      if (item.kind === "point") pointCount += 1;
      else if (item.kind === "line") lineCount += 1;
      else areaCount += 1;
    }
  }

  return {
    fileName: file.name,
    layers,
    totalFeatures,
    pointCount,
    lineCount,
    areaCount,
    duplicates,
    badItems,
    newLayerNames: layers.filter((layer) => layer.isNew).map((layer) => layer.name),
    hiddenLayerNames: layers.filter((layer) => layer.hidden).map((layer) => layer.name),
  };
}
