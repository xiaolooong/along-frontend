"use client";

import { useSyncExternalStore } from "react";
import {
  CircleCheck,
  CircleExclamationPoint,
  Info,
  TriangleExclamationPoint,
} from "lucide-react";
import {
  dismissToast,
  getToasts,
  subscribeToast,
  type ToastItem,
  type ToastKind,
} from "@/lib/toast";

/**
 * 提示宿主：挂在 layout 里唯一一份，订阅 lib/toast 的总线。
 *
 * 用 useSyncExternalStore 而不是自己 useState + useEffect：
 * 前者在并发渲染与 SSR 下行为确定，也不需要额外处理订阅时序。
 */

/** 服务端没有提示，返回同一个空数组常量，避免 getSnapshot 每次给新引用 */
const EMPTY: ToastItem[] = [];
const getServerSnapshot = () => EMPTY;

const ICONS: Record<ToastKind, typeof Info> = {
  success: CircleCheck,
  info: Info,
  warning: TriangleExclamationPoint,
  error: CircleExclamationPoint,
};

export function ToastHost() {
  const items = useSyncExternalStore(subscribeToast, getToasts, getServerSnapshot);
  if (items.length === 0) return null;

  return (
    <div className="app-toast-host" role="status" aria-live="polite">
      {items.map((item) => {
        const Icon = ICONS[item.kind];
        return (
          <div
            key={item.id}
            className={`app-toast app-toast--${item.kind}`}
            // 点一下直接关掉，不额外放关闭按钮（提示本身不承载操作）
            onClick={() => dismissToast(item.id)}
          >
            <Icon className="app-toast-icon" size={16} strokeWidth={1.75} aria-hidden />
            <span className="app-toast-text">
              <span className="app-toast-content">{item.content}</span>
              {item.description ? (
                <span className="app-toast-desc">{item.description}</span>
              ) : null}
            </span>
          </div>
        );
      })}
    </div>
  );
}

export default ToastHost;
