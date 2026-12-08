"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import HeatMapCanvas from "@/components/heatmap/HeatMapCanvas";
import HeatPanel, { HeatEntry } from "@/components/heatmap/HeatPanel";
import MapThemePicker from "@/components/map/MapThemePicker";
import { useSurfaceMorph } from "@/lib/hooks/use-surface-morph";
import {
  parseHeatFile,
  type HeatDataset,
  type HeatKind,
  type HeatLink,
  type HeatPoint,
} from "@/lib/heat/excel";
import type { HeatRampKey } from "@/lib/heat/ramp";
import {
  DEFAULT_HEIGHTS,
  DEFAULT_SIZES,
  HEAT_SHAPE_KEYS,
  LINK_SHAPE_KEYS,
  type HeatShape,
} from "@/lib/heat/shape";
import { showMessage } from "@/lib/toast";

const EMPTY_POINTS: HeatPoint[] = [];
const EMPTY_LINKS: HeatLink[] = [];

export default function HeatmapPage() {
  // 面板默认收起，左上角只留入口按钮
  const [panelOpen, setPanelOpen] = useState(false);
  // 打开/关闭过程中面板先隐藏，由 morph 表面承担外观
  const [panelMorphing, setPanelMorphing] = useState(false);
  const [panelClosing, setPanelClosing] = useState(false);
  const entryRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLElement>(null);
  const { morph } = useSurfaceMorph();
  // 两种数据类型：单点（热力/蜂窝/网格/棱柱）与来回（飞线）
  const [mode, setMode] = useState<HeatKind>("point");
  // 可以导入多个文件：datasets 是全部（两种都放一起），visibleIds 决定哪些参与渲染
  const [datasets, setDatasets] = useState<HeatDataset[]>([]);
  const [visibleIds, setVisibleIds] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  const [shape, setShape] = useState<HeatShape>("heat");
  // 各种形态的量纲不同，各记一套
  const [sizes, setSizes] = useState<Record<HeatShape, number>>(DEFAULT_SIZES);
  const [heights, setHeights] = useState<Record<HeatShape, number>>(DEFAULT_HEIGHTS);
  const [opacity, setOpacity] = useState(85);
  const [ramp, setRamp] = useState<HeatRampKey>("classic");

  const radius = sizes[shape];
  const height = heights[shape];
  const setRadius = (value: number) =>
    setSizes((prev) => ({ ...prev, [shape]: value }));
  const setHeight = (value: number) =>
    setHeights((prev) => ({ ...prev, [shape]: value }));

  // 蜂窝 / 网格 / 棱柱都是 3D 柱体，height 为 0 时一层都画不出来，
  // 切过去时先给一个能看见的高度，用户再自己调
  const changeShape = (next: HeatShape) => {
    setShape(next);
    if (next === "heat" || next === "link") return;
    const fallback = next === "prism" ? 160 : 600;
    setHeights((prev) => (prev[next] > 0 ? prev : { ...prev, [next]: fallback }));
  };

  // 切数据类型时形态要跟着换：来回只有飞线，单点没有飞线
  const changeMode = useCallback((next: HeatKind) => {
    setMode(next);
    setShape((prev) =>
      next === "link" ? "link" : prev === "link" ? "heat" : prev,
    );
  }, []);

  const modeDatasets = useMemo(
    () => datasets.filter((item) => item.kind === mode),
    [datasets, mode],
  );

  const visible = useMemo(() => {
    const on = new Set(visibleIds);
    return modeDatasets.filter((item) => on.has(item.id));
  }, [modeDatasets, visibleIds]);

  // 参与渲染的数据：单点拼点、来回拼线，两者不会同时出现
  const points = useMemo(() => {
    if (mode !== "point" || !visible.length) return EMPTY_POINTS;
    const list: HeatPoint[] = [];
    for (const dataset of visible) list.push(...dataset.points);
    return list;
  }, [mode, visible]);

  const links = useMemo(() => {
    if (mode !== "link" || !visible.length) return EMPTY_LINKS;
    const list: HeatLink[] = [];
    for (const dataset of visible) list.push(...dataset.links);
    return list;
  }, [mode, visible]);

  const visibleCount = mode === "link" ? links.length : points.length;
  const modeShapeKeys = mode === "link" ? LINK_SHAPE_KEYS : HEAT_SHAPE_KEYS;

  // 可见集合一变就重新贴合视野，否则切文件时还停在上一个文件的范围
  const visibleKey = visible.map((item) => item.id).join("|");
  const fitKey = visibleKey ? `${mode}:${visibleKey}` : null;

  const fileRef = useRef<HTMLInputElement>(null);
  const busyRef = useRef(false);

  const pick = useCallback(() => {
    if (busyRef.current) return;
    fileRef.current?.click();
  }, []);

  const importFiles = useCallback(
    async (files: File[]) => {
      if (busyRef.current || !files.length) return;
      busyRef.current = true;
      setBusy(true);

      const added: HeatDataset[] = [];
      let skipped = 0;
      let firstError = "";

      // 逐个解析：一个失败不影响其它文件
      for (const file of files) {
        try {
          const next = await parseHeatFile(file);
          added.push(next);
          skipped += next.skipped;
          if (!firstError && next.errors[0]) firstError = next.errors[0];
        } catch (error) {
          const reason =
            error instanceof Error && error.message ? error.message : "导入失败";
          showMessage("error", `${file.name}：${reason}`);
        }
      }

      if (added.length) {
        setDatasets((prev) => [...prev, ...added]);
        setVisibleIds((prev) => [...prev, ...added.map((item) => item.id)]);
        setPanelOpen(true);

        // 表格可能是单点也可能是来回，按解析出来的类型切过去，
        // 否则用户刚传完看不见东西
        const kind = added[0].kind;
        changeMode(kind);

        const total = added.reduce(
          (sum, item) =>
            sum + (item.kind === "link" ? item.links.length : item.points.length),
          0,
        );
        const count = total.toLocaleString();
        const unit = kind === "link" ? " 条" : " 个点";
        const scope = added.length > 1 ? `${added.length} 个文件 · ` : "";
        if (skipped > 0) {
          const reason = firstError ? `，如 ${firstError}` : "";
          showMessage(
            "warning",
            `已导入 ${scope}${count}${unit}，跳过 ${skipped} 行${reason}`,
          );
        } else {
          showMessage("success", `已导入 ${scope}${count}${unit}`);
        }
      }

      busyRef.current = false;
      setBusy(false);
    },
    [changeMode],
  );

  const toggle = useCallback((id: string) => {
    setVisibleIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  }, []);

  const remove = useCallback((id: string) => {
    setDatasets((prev) => prev.filter((item) => item.id !== id));
    setVisibleIds((prev) => prev.filter((item) => item !== id));
  }, []);

  const closePanel = useCallback(() => {
    if (!panelOpen || panelClosing || panelMorphing) return;
    morph({
      sourceRef: panelRef,
      targetRef: entryRef,
      clipRef: panelRef,
      prepare: () => {
        setPanelMorphing(true);
        setPanelClosing(true);
      },
      onDone: () => {
        setPanelOpen(false);
        setPanelClosing(false);
        setPanelMorphing(false);
      },
    });
  }, [morph, panelClosing, panelMorphing, panelOpen]);

  const openPanel = useCallback(() => {
    if (panelOpen || panelMorphing || panelClosing) return;
    morph({
      sourceRef: entryRef,
      targetRef: panelRef,
      clipRef: panelRef,
      prepare: () => {
        setPanelMorphing(true);
        setPanelOpen(true);
      },
      onDone: () => setPanelMorphing(false),
    });
  }, [morph, panelClosing, panelMorphing, panelOpen]);

  useEffect(() => {
    if (!panelOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") closePanel();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [panelOpen, closePanel]);

  const hasData = modeDatasets.length > 0;

  return (
    <div className="map-canvas">
    <HeatMapCanvas
      points={points}
      links={links}
      fitKey={fitKey}
      shape={shape}
      radius={radius}
      opacity={opacity}
      height={height}
      ramp={ramp}
    />

    {/* 底图主题：地图右上角 */}
    <MapThemePicker />

    {!panelOpen || panelClosing ? (
      <HeatEntry
        buttonRef={entryRef}
        morphing={panelClosing}
        hasData={hasData}
        count={visibleCount}
        unit={mode === "link" ? " 条" : " 点"}
        label={mode === "link" ? "飞线数据" : "热力数据"}
        onClick={openPanel}
      />
    ) : null}

    {panelOpen ? (
      <HeatPanel
        panelRef={panelRef}
        morphing={panelMorphing}
        closing={panelClosing}
        mode={mode}
        datasets={modeDatasets}
        visibleIds={visibleIds}
        visibleCount={visibleCount}
        shapeKeys={modeShapeKeys}
        busy={busy}
        shape={shape}
        radius={radius}
        opacity={opacity}
        height={height}
        ramp={ramp}
        onClose={closePanel}
        onMode={changeMode}
        onAdd={pick}
        onToggle={toggle}
        onRemove={remove}
        onShape={changeShape}
        onRadius={setRadius}
        onOpacity={setOpacity}
        onHeight={setHeight}
        onRamp={setRamp}
        onFiles={(files) => void importFiles(files)}
      />
    ) : null}


    <input
      ref={fileRef}
      type="file"
      accept=".xlsx"
      multiple
      hidden
      onChange={(event) => {
        const files = Array.from(event.target.files ?? []);
        event.target.value = "";
        if (files.length) void importFiles(files);
      }}
    />
    </div>
  );
}
