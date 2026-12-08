"use client";

import { useCallback, useEffect, useRef } from "react";
import { flushSync } from "react-dom";
import { morphSurface } from "@/lib/motion/surface-morph";

type ElementRef = { readonly current: Element | null };

type MorphOpenArgs = {
  sourceRef: ElementRef;
  targetRef: ElementRef;
  /** 同步挂载目标；调用方把目标设为不可见，交给 morph 表面显示 */
  open: () => void;
  onDone?: () => void;
};

type UseSurfaceMorphOptions = {
  duration?: number;
  zIndex?: number;
};

/**
 * 触发一次「源元素 → 目标面板」的表面 morph。
 *
 * 调用方在 open 里同时挂载目标并把它设为 is-morphing；onDone 里解除隐藏。
 * 目标必须在 open 之后同步存在，所以这里用 flushSync 强制提交再测量。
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

  const morphOpen = useCallback(
    ({ sourceRef, targetRef, open, onDone }: MorphOpenArgs) => {
      const from = sourceRef.current?.getBoundingClientRect();
      flushSync(open);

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

  return { morphOpen, cancel };
}
