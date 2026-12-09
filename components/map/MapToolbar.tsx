"use client";

import { Toolbar } from "@heroui/react/toolbar";
import { ToggleButtonGroup } from "@heroui/react/toggle-button-group";
import { ToggleButton } from "@heroui/react/toggle-button";
import { Separator } from "@heroui/react/separator";
import { Button } from "@heroui/react/button";
import { CircleDot, LandPlot, Pentagon, Spline } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { DrawTool } from "@/types/map-feature";

/** 尺寸交给 HeroUI：.toggle-button / .button 的 svg 规则在 ≥640px 定 16px、窄屏 20px，这里只定描边 */
const ICON_PROPS = { strokeWidth: 1.75 } as const;

const TOOLS: { id: Exclude<DrawTool, null>; icon: LucideIcon; name: string }[] = [
  { id: "point", icon: CircleDot, name: "点标记" },
  { id: "line", icon: Spline, name: "线标记" },
  { id: "area", icon: Pentagon, name: "面标记" },
];

function toTool(key: unknown): DrawTool {
  return key === "point" || key === "line" || key === "area" ? key : null;
}

type MapToolbarProps = {
  tool: DrawTool;
  onToolChange: (tool: DrawTool) => void;
  onDistrict: () => void;
};

/**
 * 地图底部的范围标记工具条。
 * Toolbar 负责工具栏语义与方向键漫游，ToggleButtonGroup 单选保证三个工具互斥；
 * 再点一次已选中的工具即取消（selectedKeys 变空）。
 * 行政区是独立动作，不参与绘制状态机，用分隔线和工具组分开。
 */
export default function MapToolbar({
  tool,
  onToolChange,
  onDistrict,
}: MapToolbarProps) {
  return (
    <Toolbar className="app-map-toolbar" isAttached aria-label="范围标记工具">
      <ToggleButtonGroup
        className="app-map-tool-group"
        selectionMode="single"
        selectedKeys={new Set<string>(tool ? [tool] : [])}
        onSelectionChange={(keys) => onToolChange(toTool(Array.from(keys)[0]))}
      >
        {TOOLS.map(({ id, icon: Icon, name }) => (
          <ToggleButton
            key={id}
            id={id}
            className="app-map-tool"
            aria-label={name}
            variant="ghost"
          >
            <Icon {...ICON_PROPS} aria-hidden />
          </ToggleButton>
        ))}
      </ToggleButtonGroup>

      <Separator className="app-map-tool-divider" />

      <Button
        className="app-map-district"
        variant="ghost"
        aria-label="行政区"
        onPress={onDistrict}
      >
        <LandPlot size={18} strokeWidth={1.75} aria-hidden />
      </Button>
    </Toolbar>
  );
}
