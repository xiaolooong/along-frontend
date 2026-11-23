"use client";

import { useState } from "react";
import { Navbar } from "@heroui-pro/react/navbar";
import { Dropdown } from "@heroui/react/dropdown";

type MenuKey = "home" | "fence" | "marker";

const SUBMENU: { id: Exclude<MenuKey, "home">; label: string }[] = [
  { id: "fence", label: "电子围栏" },
  { id: "marker", label: "地图标记" },
];

export default function MapHeader() {
  const [active, setActive] = useState<MenuKey>("fence");

  return (
    <Navbar
      position="static"
      size="md"
      height="4rem"
      maxWidth="full"
      className="app-header-bar"
    >
      <Navbar.Header className="app-header-inner">
        {/* 品牌标记：产品名待定，先只放一个扁平标记 */}
        <span className="app-brand-mark" aria-hidden="true" />

        <Navbar.Content className="app-nav-content">
          <Navbar.Item
            className="app-nav-item"
            isCurrent={active === "home"}
            onClick={() => setActive("home")}
          >
            首页
          </Navbar.Item>

          <Dropdown.Root>
            <Dropdown.Trigger
              className={`app-nav-trigger${
                active === "home" ? "" : " app-nav-trigger--active"
              }`}
            >
              地图
              <span className="app-caret" aria-hidden="true" />
            </Dropdown.Trigger>

            <Dropdown.Popover
              placement="bottom"
              offset={24}
              className="app-nav-popover"
            >
              <Dropdown.Menu
                className="app-nav-menu"
                selectionMode="single"
                selectedKeys={active === "home" ? [] : [active]}
                onAction={(key) => {
                  if (key === "fence" || key === "marker") {
                    setActive(key);
                  }
                }}
              >
                {SUBMENU.map((item) => (
                  <Dropdown.Item key={item.id} id={item.id} textValue={item.label}>
                    {item.label}
                  </Dropdown.Item>
                ))}
              </Dropdown.Menu>
            </Dropdown.Popover>
          </Dropdown.Root>
        </Navbar.Content>

        {/* 坐标系标识：地图工具的技术元信息 */}
        <span className="app-header-meta">GCJ-02</span>
      </Navbar.Header>
    </Navbar>
  );
}
