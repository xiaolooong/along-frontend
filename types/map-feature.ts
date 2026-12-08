/** 绘制工具：同一时刻只能激活一个，null 表示地图处在常态浏览 */
export type DrawTool = "point" | "line" | "area" | null;

/** 要素的公共字段；坐标一律 GCJ-02，与底图一致 */
type FeatureBase = {
  id: string;
  /** 用户命名的要素名称；旧数据可能没有 */
  name?: string;
  /** 是否渲染；缺省 true。登录后持久化在远端 properties.visible */
  visible?: boolean;
  /** 后端扩展属性 JSON；可见性使用保留键 visible */
  properties?: Record<string, unknown>;
  /** 渲染色，由所属图层决定；缺省时回落到主题主色 */
  color?: string;
};

/** 已定稿的要素：点只有单个坐标，线/面是坐标序列 */
export type MapFeature =
  | (FeatureBase & { kind: "point"; coord: [number, number] })
  | (FeatureBase & { kind: "line" | "area"; path: [number, number][] });

/** 要素类型的中文名，用于列表兜底 */
export function featureKindLabel(kind: MapFeature["kind"]): string {
  if (kind === "point") return "点";
  if (kind === "line") return "线";
  return "面";
}

/** 列表显示名：优先用户命名；旧数据没有名字时给「未命名 + 类型」 */
export function featureDisplayName(feature: MapFeature, index?: number): string {
  const name = feature.name?.trim();
  if (name) return name;
  const suffix = index === undefined ? "" : ` ${index + 1}`;
  return `未命名${featureKindLabel(feature.kind)}${suffix}`;
}
