"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Check, Palette } from "lucide-react";
import {
  DEFAULT_MAP_THEME,
  MAP_THEMES,
  getMapTheme,
  setMapTheme,
  subscribeMapTheme,
  themeOf,
} from "@/lib/map-theme";

const ICON = { strokeWidth: 1.75 } as const;

/**
 * 顶栏右侧的底图主题选择器。
 *
 * 放在顶栏而不是地图面板里：底图是跨页面的视觉偏好，
 * 绘图页和热力图页共用一份，切一次两页都变。
 * 下拉自己实现，和 AccountArea 保持一致，不引 HeroUI Dropdown。
 */
export default function MapThemePicker() {
  const theme = useSyncExternalStore(
    subscribeMapTheme,
    getMapTheme,
    () => DEFAULT_MAP_THEME,
  );
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  // 点外面或按 Esc 收起
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!wrapRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  return (
    <div className="app-theme" ref={wrapRef}>
      <button
        type="button"
        className="app-theme-trigger"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        aria-haspopup="menu"
        title={`底图主题：${themeOf(theme).name}`}
      >
        <Palette size={15} {...ICON} aria-hidden />
        <span className="app-theme-name">底图</span>
      </button>

      {open ? (
        <div className="app-theme-menu" role="menu">
          {MAP_THEMES.map((item) => (
            <button
              key={item.key}
              type="button"
              role="menuitemradio"
              aria-checked={theme === item.key}
              className={`app-theme-item${theme === item.key ? " is-on" : ""}`}
              onClick={() => {
                setMapTheme(item.key);
                setOpen(false);
              }}
            >
              <span
                className="app-theme-swatch"
                style={{ background: item.swatch }}
                aria-hidden
              />
              <span className="app-theme-label">{item.name}</span>
              {theme === item.key ? <Check size={13} {...ICON} aria-hidden /> : null}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
