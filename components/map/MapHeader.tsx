"use client";

import { usePathname, useRouter } from "next/navigation";
import { Navbar } from "@heroui-pro/react/navbar";
import { Dropdown } from "@heroui/react/dropdown";
import { ChevronDown } from "lucide-react";
import AccountArea from "@/components/auth/AccountArea";
import type { AuthSession } from "@/lib/auth";

/** 地图二级菜单：电子围栏沿用原地图页，热力图保持原路由 */
const MAP_MENU: { href: string; label: string }[] = [
  { href: "/map", label: "电子围栏" },
  { href: "/heatmap", label: "热力图" },
];

type MapHeaderProps = {
  /** 登录态；null 为游客，数据存浏览器本地 */
  session: AuthSession | null;
  onLogin: () => void;
  onLogout: () => void;
};

/**
 * 顶部导航。
 *
 * 一级只有「首页 / 地图」；地图是 HeroUI Dropdown，二级放电子围栏与热力图。
 * 进入 /map 或 /heatmap 时一级「地图」保持当前态，二级项标出当前路由。
 *
 * 栅格是 1fr / auto / 1fr：右侧列放账号区，导航仍然相对整栏居中。
 */
export default function MapHeader({ session, onLogin, onLogout }: MapHeaderProps) {
  const pathname = usePathname();
  const router = useRouter();
  const inMapSection = pathname === "/map" || pathname === "/heatmap";

  return (
    <Navbar
      position="static"
      size="md"
      height="3.5rem"
      maxWidth="full"
      className="app-header-bar"
      navigate={(href) => router.push(href)}
    >
      <Navbar.Header className="app-header-inner">
        <Navbar.Content className="app-nav-content">
          <Navbar.Item
            href="/"
            isCurrent={pathname === "/"}
            className="app-nav-item"
          >
            首页
          </Navbar.Item>

          <Dropdown.Root>
            <Dropdown.Trigger
              className={`app-nav-item app-nav-parent${inMapSection ? " is-current" : ""}`}
              aria-label="地图"
            >
              地图
              <ChevronDown size={14} strokeWidth={1.75} aria-hidden />
            </Dropdown.Trigger>

            <Dropdown.Popover className="app-nav-menu" placement="bottom">
              <Dropdown.Menu
                aria-label="地图"
                onAction={(key) => router.push(String(key))}
              >
                {MAP_MENU.map((item) => (
                  <Dropdown.Item
                    key={item.href}
                    id={item.href}
                    textValue={item.label}
                    aria-current={pathname === item.href ? "page" : undefined}
                    className={`app-nav-subitem${pathname === item.href ? " is-current" : ""}`}
                  >
                    {item.label}
                  </Dropdown.Item>
                ))}
              </Dropdown.Menu>
            </Dropdown.Popover>
          </Dropdown.Root>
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
