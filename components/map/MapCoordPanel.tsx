"use client";

import { Card } from "@heroui/react/card";
import { Crosshair } from "lucide-react";

type MapCoordPanelProps = {
  /** 指针所在的 GCJ-02 经纬度；地图就绪前为 null，整块不渲染 */
  coord: [number, number] | null;
};

/**
 * 地图右上角的坐标浮窗。
 * 外壳用 HeroUI Card（浮在内容之上的「一块面」，自带 surface 底色与浮层阴影），
 * 内部读数沿用等宽数字 + 分隔线，避免数字跳动时整块宽度变化。
 */
export default function MapCoordPanel({ coord }: MapCoordPanelProps) {
  if (!coord) return null;

  return (
    <Card className="app-coord-panel">
      <Crosshair className="app-coord-cross" size={14} strokeWidth={1.75} aria-hidden />
      <span className="app-coord-value">
        {coord[0].toFixed(6)}, {coord[1].toFixed(6)}
      </span>
      <span className="app-coord-crs">GCJ-02</span>
    </Card>
  );
}
