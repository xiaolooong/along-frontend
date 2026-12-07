"use client";

import { useCallback, useState, useSyncExternalStore } from "react";
import { authApi } from "@/lib/api/auth";
import { clearSession, getSession, subscribeSession } from "@/lib/auth";
import { showMessage } from "@/lib/toast";

/**
 * 登录态与登录弹窗的唯一入口。
 *
 * session 来自 lib/auth 的外部 store，谁调 useAuth 都会同步到同一份：
 * AppShell 用它渲染顶栏与弹窗，地图页只读 session 来决定换仓储重载。
 * 弹窗开关与退出登录只在 AppShell 那一份实例里用，页面不用再各自开弹窗。
 */
export function useAuth() {
  const session = useSyncExternalStore(subscribeSession, getSession, () => null);
  const [loginOpen, setLoginOpen] = useState(false);

  const openLogin = useCallback(() => setLoginOpen(true), []);
  const closeLogin = useCallback(() => setLoginOpen(false), []);

  /** 先注销服务端会话；本地会话无论成败都清掉（token 可能已过期） */
  const logout = useCallback(() => {
    void authApi
      .logout()
      .catch(() => undefined)
      .finally(() => {
        clearSession();
        showMessage("info", "已退出登录");
      });
  }, []);

  return { session, loginOpen, openLogin, closeLogin, logout };
}
