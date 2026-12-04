"use client";

import { Toolbar } from "@heroui/react/toolbar";
import { ToggleButtonGroup } from "@heroui/react/toggle-button-group";
import { ToggleButton } from "@heroui/react/toggle-button";
import { Separator } from "@heroui/react/separator";
import { Button } from "@heroui/react/button";
import { CircleDot, Pentagon, Spline, Trash2 } from "lucide-react";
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
  /** 已定稿的要素数量，决定「清除」是否可用 */
  count: number;
  onClear: () => void;
};

/**
 * 地图底部的范围标记工具条。
 * Toolbar 负责工具栏语义与方向键漫游，ToggleButtonGroup 单选保证三个工具互斥；
 * 再点一次已选中的工具即取消（selectedKeys 变空）。
 * 三个工具是纯图标按钮，可访问名称由 aria-label 提供。
 */
export default function MapToolbar({ tool, onToolChange, count, onClear }: MapToolbarProps) {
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
        className="app-map-clear"
        variant="ghost"
        isDisabled={count === 0}
        onPress={onClear}
      >
        <Trash2 strokeWidth={1.75} aria-hidden />
        清除
      </Button>
    </Toolbar>
  );
}
