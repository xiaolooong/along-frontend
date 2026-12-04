/**
 * 全站提示总线。
 *
 * 为什么不用现成的 toast 库：用户端只依赖 HeroUI，而 @heroui/react 3.2.5
 * 没有导出 toast 组件；为一个错误提示再装一个库不划算。
 * 这里用「模块级订阅 + 一个挂载在 layout 的 ToastHost」实现，
 * 好处是 lib/request.ts 这类非组件代码也能直接弹提示。
 */

export type ToastKind = "success" | "info" | "warning" | "error";

export interface ToastItem {
  id: number;
  kind: ToastKind;
  content: string;
  description?: string;
}

/** 停留时长：错误多留两秒，让人能读完 */
const DURATION: Record<ToastKind, number> = {
  success: 3000,
  info: 3000,
  warning: 4000,
  error: 5000,
};

type Listener = (items: ToastItem[]) => void;

const listeners = new Set<Listener>();
const timers = new Map<number, ReturnType<typeof setTimeout>>();

/** 快照必须是稳定引用：useSyncExternalStore 每帧会比较它，变了才重渲染 */
let items: ToastItem[] = [];
let seq = 0;

function emit() {
  for (const listener of listeners) listener(items);
}

/** 读取当前提示列表（给 useSyncExternalStore 当 getSnapshot 用） */
export function getToasts(): ToastItem[] {
  return items;
}

/** 订阅变化；返回取消订阅函数。挂载时立刻回调一次当前快照 */
export function subscribeToast(listener: Listener): () => void {
  listeners.add(listener);
  listener(items);
  return () => {
    listeners.delete(listener);
  };
}

/** 关掉某条提示，同时清掉它的定时器 */
export function dismissToast(id: number) {
  const timer = timers.get(id);
  if (timer) {
    clearTimeout(timer);
    timers.delete(id);
  }
  const next = items.filter((item) => item.id !== id);
  if (next.length === items.length) return;
  items = next;
  emit();
}

/**
 * 统一提示入口。
 *
 * 与 along-manage-frontend 的 showMessage(kind, content, description) 同签名，
 * 两个前端的调用写法保持一致。
 */
export function showMessage(
  kind: ToastKind,
  content: string,
  description?: string,
): number {
  // 同文案只留最新一条：连点新增、反复点同一个工具时不会堆一摞一样的提示
  const duplicate = items.find(
    (item) => item.kind === kind && item.content === content,
  );
  if (duplicate) dismissToast(duplicate.id);

  const id = ++seq;
  items = [...items, { id, kind, content, description }];
  emit();
  timers.set(
    id,
    setTimeout(() => dismissToast(id), DURATION[kind]),
  );
  return id;
}
