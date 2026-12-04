"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronDown, LogOut, User } from "lucide-react";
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
 * 未登录是一个描边「登录」按钮；已登录是「头像 + 昵称」，点开下拉只有退出登录。
 * 下拉自己实现，不引 HeroUI Dropdown：里面要放双行资料头，用菜单项拼会变形。
 */
export default function AccountArea({
  session,
  onLogin,
  onLogout,
}: AccountAreaProps) {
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

  if (!session) {
    return (
      <button className="app-login-btn" type="button" onClick={onLogin}>
        <User size={15} {...ICON} aria-hidden />
        登录
      </button>
    );
  }

  const name = session.name || session.email?.split("@")[0] || "账号";
  const initial = name.slice(0, 1).toUpperCase();

  return (
    <div className="app-account" ref={wrapRef}>
      <button
        className="app-account-trigger"
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        aria-haspopup="menu"
      >
        <span className="app-avatar">{initial}</span>
        <span className="app-account-name">{name}</span>
        <ChevronDown size={14} {...ICON} aria-hidden />
      </button>

      {open && (
        <div className="app-account-menu" role="menu">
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
          <button
            className="app-account-item app-account-item--danger"
            type="button"
            role="menuitem"
            onClick={() => {
              setOpen(false);
              onLogout();
            }}
          >
            <LogOut size={14} {...ICON} aria-hidden />
            退出登录
          </button>
        </div>
      )}
    </div>
  );
}
