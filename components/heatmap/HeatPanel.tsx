"use client";

import { useState, type Ref } from "react";
import {
  ChevronLeft,
  Download,
  Eye,
  EyeOff,
  Layers,
  Plus,
  Upload,
  X,
} from "lucide-react";
import type { HeatDataset, HeatKind } from "@/lib/heat/excel";
import {
  HEAT_RAMPS,
  HEAT_RAMP_KEYS,
  type HeatRampKey,
} from "@/lib/heat/ramp";
import { HEAT_SHAPES, type HeatShape } from "@/lib/heat/shape";

/** 面板收起时的入口：没数据是主色「导入数据」，有数据是白底「热力数据 · N」 */
export function HeatEntry({
  hasData,
  count,
  unit,
  label,
  onClick,
  buttonRef,
  morphing = false,
}: {
  hasData: boolean;
  count: number;
  unit: string;
  /** 有数据时的名字：单点是「热力数据」，来回是「飞线数据」 */
  label: string;
  onClick: () => void;
  buttonRef?: Ref<HTMLButtonElement>;
  morphing?: boolean;
}) {
  return (
    <button
      ref={buttonRef}
      type="button"
      className={`app-heat-entry${hasData ? "" : " is-primary"}${morphing ? " is-morphing" : ""}`}
      onClick={onClick}
    >
      {hasData ? <Layers aria-hidden /> : <Upload aria-hidden />}
      <span>{hasData ? label : "导入数据"}</span>
      {hasData ? (
        <span className="app-heat-entry-badge">
          {count.toLocaleString()}
          {unit}
        </span>
      ) : null}
    </button>
  );
}

type HeatPanelProps = {
  /** 当前数据类型：单点 / 来回 */
  mode: HeatKind;
  /** 当前模式下的文件（已按 kind 过滤过） */
  datasets: HeatDataset[];
  /** 当前参与渲染的文件 id */
  visibleIds: string[];
  /** 当前可见的要素数：单点是点数，来回是条数 */
  visibleCount: number;
  shapeKeys: HeatShape[];
  busy: boolean;
  shape: HeatShape;
  /** 当前形态的尺寸：热力是像素半径，蜂窝/网格是米，飞线是弧高百分比 */
  radius: number;
  /** 0 ~ 100 */
  opacity: number;
  /** 3D 抬升高度（px），0 为平面 */
  height: number;
  ramp: HeatRampKey;
  onClose: () => void;
  onMode: (mode: HeatKind) => void;
  onAdd: () => void;
  onToggle: (id: string) => void;
  onRemove: (id: string) => void;
  onShape: (value: HeatShape) => void;
  onRadius: (value: number) => void;
  onOpacity: (value: number) => void;
  onHeight: (value: number) => void;
  onRamp: (value: HeatRampKey) => void;
  onFiles: (files: File[]) => void;
  panelRef?: Ref<HTMLElement>;
  /** morph 期间由临时表面承担外观 */
  morphing?: boolean;
  /** 关闭方向：内容提前淡出，给入口按钮让位 */
  closing?: boolean;
};

const TABS: { key: HeatKind; name: string }[] = [
  { key: "point", name: "单点" },
  { key: "link", name: "来回" },
];

export default function HeatPanel({
  mode,
  datasets,
  visibleIds,
  visibleCount,
  shapeKeys,
  busy,
  shape,
  radius,
  opacity,
  height,
  ramp,
  onClose,
  onMode,
  onAdd,
  onToggle,
  onRemove,
  onShape,
  onRadius,
  onOpacity,
  onHeight,
  onRamp,
  onFiles,
  panelRef,
  morphing = false,
  closing = false,
}: HeatPanelProps) {
  const [over, setOver] = useState(false);
  const hasData = datasets.length > 0;
  const isLink = mode === "link";
  const unit = isLink ? " 条" : " 点";
  const meta = HEAT_SHAPES[shape];

  const pick = () => {
    if (busy) return;
    onAdd();
  };

  return (
    <aside
      ref={panelRef}
      className={`app-heat-panel${morphing ? " is-morphing" : ""}${closing ? " is-closing" : ""}`}
    >
      <header className="app-heat-head">
        <span className="app-heat-title">
          {hasData ? (isLink ? "飞线数据" : "热力数据") : "导入数据"}
        </span>
        {hasData ? (
          <span className="app-heat-count">
            {visibleCount.toLocaleString()}
            {unit}
            {visibleIds.length < datasets.length
              ? ` / ${datasets.length} 个文件`
              : ""}
          </span>
        ) : null}
        <span className="app-heat-gap" />
        <button
          type="button"
          className="app-heat-icon"
          onClick={onClose}
          aria-label="收起面板"
          title="收起"
        >
          <ChevronLeft aria-hidden />
        </button>
      </header>

      <div className="app-heat-body">
        <div className="app-heat-tabs" role="tablist" aria-label="数据类型">
          {TABS.map((tab) => (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={mode === tab.key}
              className={`app-heat-tab${mode === tab.key ? " is-on" : ""}`}
              onClick={() => onMode(tab.key)}
            >
              {tab.name}
            </button>
          ))}
        </div>

        {hasData ? (
          <>
            <div
              className={`app-heat-files${over ? " is-over" : ""}`}
              onDragOver={(event) => {
                event.preventDefault();
                setOver(true);
              }}
              onDragLeave={() => setOver(false)}
              onDrop={(event) => {
                event.preventDefault();
                setOver(false);
                const files = Array.from(event.dataTransfer.files ?? []);
                if (files.length) onFiles(files);
              }}
            >
              {datasets.map((dataset) => {
                const on = visibleIds.includes(dataset.id);
                const size =
                  dataset.kind === "link"
                    ? dataset.links.length
                    : dataset.points.length;
                return (
                  <div key={dataset.id} className="app-heat-item">
                    <button
                      type="button"
                      className={`app-heat-eye${on ? "" : " is-off"}`}
                      onClick={() => onToggle(dataset.id)}
                      aria-pressed={on}
                      aria-label={on ? "隐藏这个文件" : "显示这个文件"}
                      title={on ? "隐藏" : "显示"}
                    >
                      {on ? <Eye aria-hidden /> : <EyeOff aria-hidden />}
                    </button>
                    <div className="app-heat-item-main">
                      <div className="app-heat-item-name" title={dataset.fileName}>
                        {dataset.fileName}
                      </div>
                      <div className="app-heat-item-sub">
                        {size.toLocaleString()}
                        {dataset.kind === "link" ? " 条" : " 个点"} · 合计{" "}
                        {Math.round(dataset.totalValue).toLocaleString()}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="app-heat-del"
                      onClick={() => onRemove(dataset.id)}
                      aria-label={`移除 ${dataset.fileName}`}
                      title="移除"
                    >
                      <X aria-hidden />
                    </button>
                  </div>
                );
              })}
            </div>

            <button
              type="button"
              className="app-heat-add"
              onClick={pick}
              disabled={busy}
            >
              <Plus aria-hidden />
              {busy ? "正在解析…" : "添加文件"}
            </button>

            <div className="app-heat-sep" />

            <div className="app-heat-group">显示参数</div>

            {shapeKeys.length > 1 ? (
              <div className="app-heat-field">
                <div className="app-heat-field-head">
                  <span className="app-heat-field-label">形态</span>
                </div>
                <div className="app-heat-shapes">
                  {shapeKeys.map((key) => (
                    <button
                      key={key}
                      type="button"
                      className={`app-heat-shape${shape === key ? " is-on" : ""}`}
                      onClick={() => onShape(key)}
                      aria-pressed={shape === key}
                    >
                      {HEAT_SHAPES[key].name}
                    </button>
                  ))}
                </div>
                {meta.hint ? <p className="app-heat-hint">{meta.hint}</p> : null}
              </div>
            ) : null}

            <Slider
              label={meta.sizeLabel}
              value={radius}
              min={meta.sizeMin}
              max={meta.sizeMax}
              unit={meta.sizeUnit}
              onChange={onRadius}
            />
            {meta.hasOpacity ? (
              <Slider
                label="透明度"
                value={opacity}
                min={20}
                max={100}
                unit="%"
                onChange={onOpacity}
              />
            ) : null}

            {meta.hasHeight ? (
              <Slider
                label="高度"
                value={height}
                min={0}
                max={meta.heightMax}
                unit={meta.heightUnit}
                onChange={onHeight}
              />
            ) : null}

            <div className="app-heat-field">
              <div className="app-heat-field-head">
                <span className="app-heat-field-label">配色</span>
                <span className="app-heat-field-val">{HEAT_RAMPS[ramp].name}</span>
              </div>
              <div className="app-heat-ramps">
                {HEAT_RAMP_KEYS.map((key) => (
                  <button
                    key={key}
                    type="button"
                    className={`app-heat-ramp${ramp === key ? " is-on" : ""}`}
                    onClick={() => onRamp(key)}
                    aria-label={HEAT_RAMPS[key].name}
                    aria-pressed={ramp === key}
                    title={HEAT_RAMPS[key].name}
                    style={{ background: HEAT_RAMPS[key].css }}
                  />
                ))}
              </div>
            </div>

            <div className="app-heat-sep" />

            <div className="app-heat-legend">
              <span className="app-heat-legend-txt">低</span>
              <span
                className="app-heat-legend-bar"
                style={{ background: HEAT_RAMPS[ramp].css }}
              />
              <span className="app-heat-legend-txt">高</span>
            </div>
          </>
        ) : (
          <>
            <div
              className={`app-heat-drop${over ? " is-over" : ""}${busy ? " is-busy" : ""}`}
              role="button"
              tabIndex={0}
              aria-label="上传 Excel"
              aria-busy={busy}
              onClick={pick}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  pick();
                }
              }}
              onDragOver={(event) => {
                event.preventDefault();
                setOver(true);
              }}
              onDragLeave={() => setOver(false)}
              onDrop={(event) => {
                event.preventDefault();
                setOver(false);
                const files = Array.from(event.dataTransfer.files ?? []);
                if (files.length) onFiles(files);
              }}
            >
              <Upload className="app-heat-drop-icon" aria-hidden />
              <div className="app-heat-drop-title">
                {busy ? "正在解析…" : isLink ? "上传来回数据" : "上传 Excel"}
              </div>
              <div className="app-heat-drop-sub">
                {isLink
                  ? "起点经度 / 起点纬度 / 终点经度 / 终点纬度"
                  : "经度 / 纬度 / 数据（可多选）"}
              </div>
            </div>

            <div className="app-heat-foot">
              <span className="app-heat-foot-tip">.xlsx · ≤ 5 MB / 个</span>
              <a
                className="app-heat-tpl"
                href={
                  isLink
                    ? "/templates/heat-links.xlsx"
                    : "/templates/heat-points.xlsx"
                }
                download
              >
                <Download aria-hidden />
                下载模板
              </a>
            </div>
          </>
        )}
      </div>
    </aside>
  );
}

function Slider({
  label,
  value,
  min,
  max,
  unit,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  unit: string;
  onChange: (value: number) => void;
}) {
  const percent = ((value - min) / (max - min)) * 100;
  return (
    <div className="app-heat-field">
      <div className="app-heat-field-head">
        <span className="app-heat-field-label">{label}</span>
        <span className="app-heat-field-val">
          {value}
          {unit}
        </span>
      </div>
      <input
        className="app-heat-slider"
        type="range"
        min={min}
        max={max}
        step={1}
        value={value}
        aria-label={label}
        onChange={(event) => onChange(Number(event.target.value))}
        style={{
          background: `linear-gradient(to right, var(--accent) ${percent}%, #e9e9ee ${percent}%)`,
        }}
      />
    </div>
  );
}
