"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

type VirtualListProps<T> = {
  items: T[];
  itemHeight: number;
  height: number;
  overscan?: number;
  className?: string;
  getKey: (item: T, index: number) => string;
  renderItem: (item: T, index: number) => ReactNode;
  /** 选中项 / 目标项，自动滚进可视区 */
  scrollToIndex?: number | null;
};

/**
 * 固定行高的轻量虚拟列表。
 *
 * 不引第三方依赖：只渲染可视区 + overscan 行，用绝对定位撑出总高度。
 * 面板要素行 / 导入错误清单都是固定行高，够用。
 */
export default function VirtualList<T>({
  items,
  itemHeight,
  height,
  overscan = 8,
  className,
  getKey,
  renderItem,
  scrollToIndex,
}: VirtualListProps<T>) {
  const ref = useRef<HTMLDivElement>(null);
  const [scrollTop, setScrollTop] = useState(0);

  const start = Math.max(0, Math.floor(scrollTop / itemHeight) - overscan);
  const end = Math.min(
    items.length,
    Math.ceil((scrollTop + height) / itemHeight) + overscan,
  );

  useEffect(() => {
    if (scrollToIndex === undefined || scrollToIndex === null) return;
    const node = ref.current;
    if (!node || scrollToIndex < 0) return;
    const itemTop = scrollToIndex * itemHeight;
    const itemBottom = itemTop + itemHeight;
    if (itemTop < node.scrollTop || itemBottom > node.scrollTop + height) {
      node.scrollTop = Math.max(
        0,
        itemTop - Math.floor(height / 2) + Math.floor(itemHeight / 2),
      );
    }
  }, [height, itemHeight, scrollToIndex]);

  useEffect(() => {
    // 数据量变少时把滚动位置夹回有效范围
    const node = ref.current;
    if (!node) return;
    const max = Math.max(0, items.length * itemHeight - height);
    if (node.scrollTop > max) {
      node.scrollTop = max;
      setScrollTop(max);
    }
  }, [height, itemHeight, items.length]);

  return (
    <div
      ref={ref}
      className={className}
      style={{ height, overflowY: "auto", position: "relative" }}
      onScroll={(event) => setScrollTop(event.currentTarget.scrollTop)}
    >
      <div style={{ height: items.length * itemHeight, position: "relative" }}>
        {items.slice(start, end).map((item, offset) => {
          const index = start + offset;
          return (
            <div
              key={getKey(item, index)}
              style={{
                position: "absolute",
                top: index * itemHeight,
                left: 0,
                right: 0,
                height: itemHeight,
              }}
            >
              {renderItem(item, index)}
            </div>
          );
        })}
      </div>
    </div>
  );
}
