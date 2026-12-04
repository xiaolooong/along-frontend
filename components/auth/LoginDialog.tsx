"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { AlertCircle, Eye, EyeOff, X } from "lucide-react";
import { authApi } from "@/lib/api/auth";
import { patchSessionProfile, setSession } from "@/lib/auth";
import { showMessage } from "@/lib/toast";

/** 图标尺寸走 lucide 的 size 属性；HeroUI 的 svg 规则不作用于这些按钮 */
const ICON = { strokeWidth: 1.75 } as const;

type Mode = "login" | "register";

type LoginDialogProps = {
  open: boolean;
  onClose: () => void;
};

/**
 * 邮箱登录 / 注册弹窗。
 *
 * 提交成功后写会话（token 落 localStorage），页面据此把数据仓储从浏览器本地
 * 切到数据库。昵称不在登录返回里，需要再调一次 /cms/user/me 回填。
 *
 * 关闭时整棵子树卸载，所以每次打开都是干净状态，不用在 effect 里重置表单。
 */
export default function LoginDialog({ open, onClose }: LoginDialogProps) {
  if (!open) return null;
  return <LoginDialogForm onClose={onClose} />;
}

function LoginDialogForm({ onClose }: { onClose: () => void }) {
  const [mode, setMode] = useState<Mode>("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const emailRef = useRef<HTMLInputElement>(null);

  // 打开即聚焦邮箱
  useEffect(() => {
    const timer = window.setTimeout(() => emailRef.current?.focus(), 60);
    return () => window.clearTimeout(timer);
  }, []);

  // Esc 关闭；请求进行中不打断
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !loading) onClose();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [loading, onClose]);

  const switchMode = () => {
    setMode((prev) => (prev === "login" ? "register" : "login"));
    setError(null);
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (loading) return;

    const account = email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(account)) {
      setError("请输入邮箱地址");
      emailRef.current?.focus();
      return;
    }
    if (password.length < 6) {
      setError("密码至少 6 位");
      return;
    }
    if (mode === "register" && !name.trim()) {
      setError("请输入昵称");
      return;
    }

    setError(null);
    setLoading(true);
    try {
      if (mode === "register") {
        // 昵称后端必填，先注册再自动登录
        await authApi.register(account, password, name.trim());
      }

      const result = await authApi.login(account, password);
      setSession(result);

      // 昵称和邮箱回填到会话，顶栏与账号菜单直接用；失败不影响登录
      try {
        const profile = await authApi.me();
        patchSessionProfile({ name: profile.name, email: profile.email });
      } catch {
        patchSessionProfile({ email: account });
      }

      showMessage("success", mode === "register" ? "注册成功" : "登录成功");
      onClose();
    } catch (caught) {
      setError(
        caught instanceof Error && caught.message
          ? caught.message
          : "操作失败，请稍后重试",
      );
    } finally {
      setLoading(false);
    }
  };

  const submitLabel = loading
    ? mode === "register"
      ? "注册中…"
      : "登录中…"
    : mode === "register"
      ? "注册"
      : "登录";

  return (
    <div
      className="auth-overlay"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !loading) onClose();
      }}
    >
      <div
        className="auth-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="auth-title"
      >
        <button
          className="auth-close"
          type="button"
          onClick={onClose}
          disabled={loading}
          aria-label="关闭"
        >
          <X size={16} {...ICON} aria-hidden />
        </button>

        <h2 className="auth-title" id="auth-title">
          {mode === "login" ? "登录" : "注册"}
        </h2>

        <form className="auth-form" onSubmit={submit} noValidate>
          <div className="auth-field">
            <label className="auth-label" htmlFor="auth-email">
              邮箱
            </label>
            <input
              id="auth-email"
              ref={emailRef}
              className="auth-input"
              type="email"
              inputMode="email"
              autoComplete="email"
              spellCheck={false}
              placeholder="请输入邮箱"
              value={email}
              disabled={loading}
              onChange={(event) => {
                setEmail(event.target.value);
                setError(null);
              }}
            />
          </div>

          {mode === "register" && (
            <div className="auth-field">
              <label className="auth-label" htmlFor="auth-name">
                昵称
              </label>
              <input
                id="auth-name"
                className="auth-input"
                type="text"
                autoComplete="nickname"
                placeholder="请输入昵称"
                value={name}
                maxLength={50}
                disabled={loading}
                onChange={(event) => {
                  setName(event.target.value);
                  setError(null);
                }}
              />
            </div>
          )}

          <div className="auth-field">
            <label className="auth-label" htmlFor="auth-password">
              密码
            </label>
            <div className="auth-input-wrap">
              <input
                id="auth-password"
                className="auth-input"
                type={passwordVisible ? "text" : "password"}
                autoComplete={mode === "login" ? "current-password" : "new-password"}
                placeholder="请输入密码"
                value={password}
                disabled={loading}
                onChange={(event) => {
                  setPassword(event.target.value);
                  setError(null);
                }}
              />
              <button
                className="auth-eye"
                type="button"
                onClick={() => setPasswordVisible((prev) => !prev)}
                disabled={loading}
                aria-label={passwordVisible ? "隐藏密码" : "显示密码"}
              >
                {passwordVisible ? (
                  <EyeOff size={16} {...ICON} aria-hidden />
                ) : (
                  <Eye size={16} {...ICON} aria-hidden />
                )}
              </button>
            </div>
          </div>

          {error && (
            <div className="auth-error" role="alert">
              <AlertCircle size={14} {...ICON} aria-hidden />
              <span>{error}</span>
            </div>
          )}

          <button className="auth-submit" type="submit" disabled={loading}>
            {submitLabel}
          </button>
        </form>

        <p className="auth-foot">
          {mode === "login" ? "还没有账号？" : "已有账号？"}
          <button
            className="auth-link"
            type="button"
            onClick={switchMode}
            disabled={loading}
          >
            {mode === "login" ? "立即注册" : "去登录"}
          </button>
        </p>
      </div>
    </div>
  );
}
