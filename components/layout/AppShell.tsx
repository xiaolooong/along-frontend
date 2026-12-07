"use client";

import type { ReactNode } from "react";
import LoginDialog from "@/components/auth/LoginDialog";
import MapHeader from "@/components/map/MapHeader";
import { useAuth } from "@/lib/hooks/use-auth";

/**
 * 三个页面共用的外壳：顶栏 + 内容区 + 登录弹窗。
 *
 * 挂在 (main) 路由分组的布局上，只实例化一次：
 * 顶栏不再由各页面传 active / onChange（它自己按 pathname 判断当前项），
 * 登录弹窗的开关也在这里，切路由不会把弹窗关掉。
 */
export default function AppShell({ children }: { children: ReactNode }) {
  const { session, loginOpen, openLogin, closeLogin, logout } = useAuth();

  return (
    <div className="app-shell">
      <MapHeader session={session} onLogin={openLogin} onLogout={logout} />
      {children}
      <LoginDialog open={loginOpen} onClose={closeLogin} />
    </div>
  );
}
