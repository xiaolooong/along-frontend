"use client";

import { ChevronDown, LogOut, User } from "lucide-react";
import { Button } from "@heroui/react/button";
import { Dropdown } from "@heroui/react/dropdown";
import type { AuthSession } from "@/lib/auth";

const ICON = { strokeWidth: 1.75 } as const;

type AccountAreaProps = {
  session: AuthSession | null;
  onLogin: () => void;
  onLogout: () => void;
};

/**
 * 顶栏右侧账号区。
 *
 * 未登录是 HeroUI Button；已登录是头像 + 昵称，菜单交给 HeroUI Dropdown。
 * 资料头放在 Popover 内、Menu 之外，双行信息不会被菜单项的行高挤变形。
 */
export default function AccountArea({
  session,
  onLogin,
  onLogout,
}: AccountAreaProps) {
  if (!session) {
    return (
      <Button className="app-login-btn" variant="ghost" onPress={onLogin}>
        <User size={15} {...ICON} aria-hidden />
        登录
      </Button>
    );
  }

  const name = session.name || session.email?.split("@")[0] || "账号";
  const initial = name.slice(0, 1).toUpperCase();

  return (
    <div className="app-account">
      <Dropdown.Root>
        <Dropdown.Trigger className="app-account-trigger" aria-label="账号菜单">
          <span className="app-avatar">{initial}</span>
          <span className="app-account-name">{name}</span>
          <ChevronDown size={14} {...ICON} aria-hidden />
        </Dropdown.Trigger>

        <Dropdown.Popover className="app-account-menu" placement="bottom end">
          <div className="app-account-head">
            <span className="app-avatar app-avatar--lg">{initial}</span>
            <div className="app-account-meta">
              <div className="app-account-fullname">{name}</div>
              {session.email && (
                <div className="app-account-email">{session.email}</div>
              )}
            </div>
          </div>
          <div className="app-account-sep" />

          <Dropdown.Menu
            aria-label="账号"
            onAction={(key) => {
              if (key === "logout") onLogout();
            }}
          >
            <Dropdown.Item
              id="logout"
              textValue="退出登录"
              className="app-account-item app-account-item--danger"
            >
              <LogOut size={14} {...ICON} aria-hidden />
              退出登录
            </Dropdown.Item>
          </Dropdown.Menu>
        </Dropdown.Popover>
      </Dropdown.Root>
    </div>
  );
}
