/**
 * 把一个浮动表面从源矩形 morph 到目标矩形。
 *
 * 只动一个空表面（背景、边框、圆角），不复制内容，所以文字不会被拉伸。
 * 调用方把真实面板设为「背景/边框透明、内容可见」，再传 clipTarget：
 * 内容会跟着表面尺寸一起用 clip-path 展开/收起。
 */

export type MorphSurfaceOptions = {
  from: DOMRect;
  to: DOMRect;
  /** 目标元素，用来读取背景 / 边框 / 圆角 / 阴影 */
  target?: Element | null;
  /** 目标处于透明态时的回退表面（通常取源元素的样式） */
  fallbackSurface?: {
    background?: string;
    border?: string;
    boxShadow?: string;
  };
  /** 需要跟着表面裁剪的内容容器（通常是最终面板） */
  clipTarget?: HTMLElement | null;
  /** 源圆角，默认 8 */
  fromRadius?: number;
  duration?: number;
  zIndex?: number;
  className?: string;
  onDone?: () => void;
};

const EASING = "cubic-bezier(0.22, 1, 0.36, 1)";
const DEFAULT_DURATION = 220;
const DEFAULT_Z_INDEX = 35;

function reducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

function isTransparent(color: string | undefined): boolean {
  if (!color || color === "transparent") return true;
  return (
    /rgba?\([^)]*,\s*0(?:\.0+)?\)$/.test(color) ||
    /\/\s*0(?:\.0+)?\)$/.test(color)
  );
}

export function morphSurface({
  from,
  to,
  target,
  fallbackSurface,
  clipTarget,
  fromRadius = 8,
  duration = DEFAULT_DURATION,
  zIndex = DEFAULT_Z_INDEX,
  className = "",
  onDone,
}: MorphSurfaceOptions): () => void {
  if (typeof document === "undefined" || reducedMotion()) {
    onDone?.();
    return () => undefined;
  }

  const targetStyle = target ? window.getComputedStyle(target) : null;
  const radiusTo = targetStyle
    ? Number.parseFloat(targetStyle.borderTopLeftRadius) || 12
    : 12;
  const targetBackground =
    targetStyle && !isTransparent(targetStyle.backgroundColor)
      ? targetStyle.backgroundColor
      : undefined;
  const targetHasBorder =
    !!targetStyle &&
    Number.parseFloat(targetStyle.borderTopWidth) > 0 &&
    !isTransparent(targetStyle.borderTopColor);

  const clipRect = clipTarget?.getBoundingClientRect();
  const clipPathOf = (rect: DOMRect, radius: number) => {
    if (!clipRect) return "";
    const top = Math.max(0, Math.round(rect.top - clipRect.top));
    const left = Math.max(0, Math.round(rect.left - clipRect.left));
    const right = Math.max(0, Math.round(clipRect.right - rect.right));
    const bottom = Math.max(0, Math.round(clipRect.bottom - rect.bottom));
    return `inset(${top}px ${right}px ${bottom}px ${left}px round ${radius}px)`;
  };

  if (clipTarget && clipRect) {
    clipTarget.style.clipPath = clipPathOf(from, fromRadius);
    clipTarget.style.transition = `clip-path ${duration}ms ${EASING}`;
    void clipTarget.getBoundingClientRect();
  }

  const surface = document.createElement("div");
  surface.className = `app-morph-surface${className ? ` ${className}` : ""}`;
  surface.setAttribute("aria-hidden", "true");

  surface.style.background =
    targetBackground || fallbackSurface?.background || "var(--surface)";
  surface.style.border = targetHasBorder
    ? targetStyle?.border || fallbackSurface?.border || "1px solid var(--border)"
    : fallbackSurface?.border || "1px solid var(--border)";
  surface.style.boxShadow =
    targetStyle?.boxShadow && targetStyle.boxShadow !== "none"
      ? targetStyle.boxShadow
      : fallbackSurface?.boxShadow || "none";
  surface.style.borderRadius = `${fromRadius}px`;
  surface.style.left = `${from.left}px`;
  surface.style.top = `${from.top}px`;
  surface.style.width = `${from.width}px`;
  surface.style.height = `${from.height}px`;
  surface.style.zIndex = String(zIndex);
  surface.style.transition = [
    `left ${duration}ms ${EASING}`,
    `top ${duration}ms ${EASING}`,
    `width ${duration}ms ${EASING}`,
    `height ${duration}ms ${EASING}`,
    `border-radius ${duration}ms ${EASING}`,
  ].join(", ");

  document.body.appendChild(surface);

  // 先落一帧初始状态，保证浏览器从源矩形开始过渡
  void surface.offsetWidth;
  requestAnimationFrame(() => {
    surface.style.left = `${to.left}px`;
    surface.style.top = `${to.top}px`;
    surface.style.width = `${to.width}px`;
    surface.style.height = `${to.height}px`;
    surface.style.borderRadius = `${radiusTo}px`;
    if (clipTarget && clipRect) {
      clipTarget.style.clipPath = clipPathOf(to, radiusTo);
    }
  });

  let cancelled = false;
  let timer = 0;

  const finish = () => {
    if (cancelled) return;
    cancelled = true;
    window.clearTimeout(timer);
    onDone?.();
    // 给 React 一帧把真实面板显示出来，再撤掉表面
    requestAnimationFrame(() => surface.remove());
  };

  timer = window.setTimeout(finish, duration + 40);

  return () => {
    if (cancelled) return;
    cancelled = true;
    window.clearTimeout(timer);
    surface.remove();
  };
}
