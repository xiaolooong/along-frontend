"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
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
 * 三个一级项都是真路由（/ /map /heatmap），用 next/link 跳转：
 * 浏览器前进后退、深链、预取都按 Next 的规则走，不再靠页面里的 view 状态
 * 加 ?view=map 参数模拟切换。
 *
 * 栅格是 1fr / auto / 1fr：右侧列放账号区，导航仍然相对整栏居中。
 */
export default function MapHeader({ session, onLogin, onLogout }: MapHeaderProps) {
  const pathname = usePathname();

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
          {MENU.map((item) => {
            const current = pathname === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                className="app-nav-item"
                // 样式靠 data-current 命中（见 globals.css），读屏靠 aria-current
                data-current={current}
                aria-current={current ? "page" : undefined}
              >
                {item.label}
              </Link>
            );
          })}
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
