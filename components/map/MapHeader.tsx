"use client";

import { usePathname, useRouter } from "next/navigation";
import { Navbar } from "@heroui-pro/react/navbar";
import AccountArea from "@/components/auth/AccountArea";
import type { AuthSession } from "@/lib/auth";

/** 一级导航：三个都是真路由，当前项由 pathname 判定，页面不用再传 active */
const MENU: { href: string; label: string }[] = [
  { href: "/", label: "首页" },
  { href: "/map", label: "地图" },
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
 * 三个一级项都是真路由（/ /map /heatmap），用 Pro Navbar.Item 承载：
 * navigate 交给 Next router，保留客户端跳转；当前项用 isCurrent，
 * HeroUI 会同步 aria-current 与 data-current。
 *
 * 栅格是 1fr / auto / 1fr：右侧列放账号区，导航仍然相对整栏居中。
 */
export default function MapHeader({ session, onLogin, onLogout }: MapHeaderProps) {
  const pathname = usePathname();
  const router = useRouter();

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
          {MENU.map((item) => (
            <Navbar.Item
              key={item.href}
              href={item.href}
              isCurrent={pathname === item.href}
              className="app-nav-item"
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
