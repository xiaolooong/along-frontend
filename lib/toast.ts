"use client";

import { toast } from "@heroui/react/toast";

export type ToastKind = "success" | "info" | "warning" | "error";

/** 停留时长：错误多留两秒，让人能读完 */
const DURATION: Record<ToastKind, number> = {
  success: 3000,
  info: 3000,
  warning: 4000,
  error: 5000,
};

/**
 * 同文案去重表：key = kind + content，value = HeroUI toast key。
 * HeroUI 队列本身不去重，这里补上原来的行为：连点同一个操作只留最新一条。
 */
const active = new Map<string, string>();

/**
 * 全站提示入口：底层使用 `@heroui/react/toast`。
 *
 * 保留 `showMessage(kind, content, description)` 这个跨模块签名，
 * 让 `lib/request.ts` 等非组件代码和现有调用点不用改；
 * 真正的渲染、队列、关闭按钮、出入场动画都交给 HeroUI Toast。
 */
export function showMessage(
  kind: ToastKind,
  content: string,
  description?: string,
): string {
  const key = `${kind}\u0000${content}`;
  const previous = active.get(key);
  if (previous) toast.close(previous);

  const method =
    kind === "error"
      ? toast.danger
      : kind === "success"
        ? toast.success
        : kind === "warning"
          ? toast.warning
          : toast.info;

  let id = "";
  id = method(content, {
    description,
    timeout: DURATION[kind],
    onClose: () => {
      if (active.get(key) === id) active.delete(key);
    },
  });
  active.set(key, id);
  return id;
}
