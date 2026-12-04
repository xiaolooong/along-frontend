/** 绘制工具：同一时刻只能激活一个，null 表示地图处在常态浏览 */
export type DrawTool = "point" | "line" | "area" | null;

/** 要素的公共字段；坐标一律 GCJ-02，与底图一致 */
type FeatureBase = {
  id: string;
  /** 渲染色，由所属图层决定；缺省时回落到主题主色 */
  color?: string;
};

/** 已定稿的要素：点只有单个坐标，线/面是坐标序列 */
export type MapFeature =
  | (FeatureBase & { kind: "point"; coord: [number, number] })
  | (FeatureBase & { kind: "line" | "area"; path: [number, number][] });
