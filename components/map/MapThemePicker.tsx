"use client";

import { useState, useSyncExternalStore } from "react";
import { Check, Palette } from "lucide-react";
import { Dropdown } from "@heroui/react/dropdown";
import {
  DEFAULT_MAP_THEME,
  MAP_THEMES,
  getMapTheme,
  setMapTheme,
  subscribeMapTheme,
  themeOf,
  type MapThemeKey,
} from "@/lib/map-theme";

const ICON = { strokeWidth: 1.75 } as const;

/**
 * 地图画布右下角的底图主题选择器。
 *
 * 放在顶栏而不是地图面板里：底图是跨页面的视觉偏好，
 * 绘图页和热力图页共用一份，切一次两页都变。
 * 下拉交给 HeroUI Dropdown，键盘漫游、外部点击与焦点管理不自己写。
 */
export default function MapThemePicker() {
  const theme = useSyncExternalStore(
    subscribeMapTheme,
    getMapTheme,
    () => DEFAULT_MAP_THEME,
  );
  const [open, setOpen] = useState(false);

  return (
    <div className="app-theme">
      <Dropdown.Root isOpen={open} onOpenChange={setOpen}>
        <Dropdown.Trigger
          className="app-theme-trigger"
          aria-label={`底图主题：${themeOf(theme).name}`}
        >
          <Palette size={15} {...ICON} aria-hidden />
          <span className="app-theme-name">底图</span>
        </Dropdown.Trigger>

        <Dropdown.Popover className="app-theme-menu" placement="bottom end">
          <Dropdown.Menu
            aria-label="底图主题"
            onAction={(key) => {
              setMapTheme(key as MapThemeKey);
              setOpen(false);
            }}
          >
            {MAP_THEMES.map((item) => (
              <Dropdown.Item
                key={item.key}
                id={item.key}
                textValue={item.name}
                className={`app-theme-item${theme === item.key ? " is-on" : ""}`}
              >
                <span
                  className="app-theme-swatch"
                  style={{ background: item.swatch }}
                  aria-hidden
                />
                <span className="app-theme-label">{item.name}</span>
                {theme === item.key ? (
                  <Check size={13} {...ICON} aria-hidden />
                ) : null}
              </Dropdown.Item>
            ))}
          </Dropdown.Menu>
        </Dropdown.Popover>
      </Dropdown.Root>
    </div>
  );
}
