"use client";

import { Navbar } from "@heroui-pro/react/navbar";
import AccountArea from "@/components/auth/AccountArea";
import type { AuthSession } from "@/lib/auth";

export type MenuKey = "home" | "map" | "heatmap";

const MENU: { id: MenuKey; label: string }[] = [
  { id: "home", label: "首页" },
  { id: "map", label: "地图" },
  { id: "heatmap", label: "热力图" },
];

type MapHeaderProps = {
  /** 当前视图由页面持有：首页不渲染地图 */
  active: MenuKey;
  onChange: (key: MenuKey) => void;
  /** 登录态；null 为游客，数据存浏览器本地 */
  session: AuthSession | null;
  onLogin: () => void;
  onLogout: () => void;
};

/**
 * 顶部导航。
 * 原先「电子围栏 / 地图标记」是两个并列视图，引入地图空间后它们只是图层里的要素，
 * 语义重复，因此收敛为「首页 / 地图 / 热力图」三个一级项。
 *
 * 栅格是 1fr / auto / 1fr：右侧列放账号区，导航仍然相对整栏居中。
 */
export default function MapHeader({
  active,
  onChange,
  session,
  onLogin,
  onLogout,
}: MapHeaderProps) {
  return (
    <Navbar
      position="static"
      size="md"
      height="3.5rem"
      maxWidth="full"
      className="app-header-bar"
    >
      <Navbar.Header className="app-header-inner">
        <Navbar.Content className="app-nav-content">
          {MENU.map((item) => (
            <Navbar.Item
              key={item.id}
              className="app-nav-item"
              isCurrent={active === item.id}
              onClick={() => onChange(item.id)}
            >
              {item.label}
            </Navbar.Item>
          ))}
        </Navbar.Content>

        <div className="app-header-account">
          {/* key 跟 token 走：登录 / 退出 / 换账号时重建，下拉菜单自然收起 */}
          <AccountArea
            key={session?.tokenValue ?? "guest"}
            session={session}
            onLogin={onLogin}
            onLogout={onLogout}
          />
        </div>
      </Navbar.Header>
    </Navbar>
  );
}
