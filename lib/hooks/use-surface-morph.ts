"use client";

import { useCallback, useEffect, useRef } from "react";
import { flushSync } from "react-dom";
import { morphSurface } from "@/lib/motion/surface-morph";

type ElementRef = { readonly current: Element | null };

type MorphArgs = {
  sourceRef: ElementRef;
  targetRef: ElementRef;
  /** 跟着表面一起裁剪的内容容器；通常就是最终面板 */
  clipRef?: { readonly current: HTMLElement | null };
  /** 同步挂载目标；调用方把源/目标表面设为透明，交给 morph 表面显示 */
  prepare: () => void;
  onDone?: () => void;
};

type UseSurfaceMorphOptions = {
  duration?: number;
  zIndex?: number;
};

/**
 * 触发一次「源元素 ↔ 目标面板」的表面 morph。
 *
 * 调用方在 prepare 里同步挂载目标并让表面透明；onDone 里恢复最终状态。
 * 目标必须在 prepare 之后同步存在，所以这里用 flushSync 强制提交再测量。
 */
export function useSurfaceMorph({
  duration = 220,
  zIndex = 35,
}: UseSurfaceMorphOptions = {}) {
  const cancelRef = useRef<(() => void) | null>(null);

  useEffect(
    () => () => {
      cancelRef.current?.();
      cancelRef.current = null;
    },
    [],
  );

  const morph = useCallback(
    ({ sourceRef, targetRef, clipRef, prepare, onDone }: MorphArgs) => {
      const source = sourceRef.current;
      const from = source?.getBoundingClientRect();
      const sourceStyle = source ? window.getComputedStyle(source) : null;
      const fromRadius = sourceStyle
        ? Number.parseFloat(sourceStyle.borderTopLeftRadius) || 8
        : 8;

      flushSync(prepare);

      const target = targetRef.current;
      if (!from || !target) {
        onDone?.();
        return;
      }

      cancelRef.current?.();
      cancelRef.current = morphSurface({
        from,
        to: target.getBoundingClientRect(),
        target,
        fallbackSurface: {
          background: sourceStyle?.backgroundColor,
          border: sourceStyle?.border,
          boxShadow: sourceStyle?.boxShadow,
        },
        clipTarget: clipRef?.current,
        fromRadius,
        duration,
        zIndex,
        onDone: () => {
          cancelRef.current = null;
          onDone?.();
        },
      });
    },
    [duration, zIndex],
  );

  const cancel = useCallback(() => {
    cancelRef.current?.();
    cancelRef.current = null;
  }, []);

  return { morph, cancel };
}
