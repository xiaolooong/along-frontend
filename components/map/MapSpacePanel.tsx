"use client";

import {
  Fragment,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Button } from "@heroui/react/button";
import { Dropdown } from "@heroui/react/dropdown";
import {
  ChevronDown,
  ChevronRight,
  CircleDot,
  Eye,
  EyeOff,
  Layers,
  LandPlot,
  Map as MapIcon,
  MoreHorizontal,
  Pentagon,
  Plus,
  Spline,
} from "lucide-react";
import type { MapSpace } from "@/types/map-space";
import { countFeatures } from "@/types/map-space";
import {
  featureDisplayName,
  type MapFeature,
} from "@/types/map-feature";
import CreateSpaceDialog from "@/components/map/CreateSpaceDialog";

/** 图标尺寸由这里统一给；这些按钮不是 HeroUI Button，不会被它的 svg 规则覆盖 */
const ICON = { strokeWidth: 1.75 } as const;

/** 面板向外抛的操作；状态由页面持有，面板只管交互 */
export type MapSpaceActions = {
  selectSpace: (id: string) => void;
  selectLayer: (id: string) => void;
  createSpace: (name: string) => void;
  renameSpace: (id: string, name: string) => void;
  deleteSpace: (id: string) => void;
  createLayer: (spaceId: string, name: string) => void;
  renameLayer: (id: string, name: string) => void;
  toggleLayer: (id: string) => void;
  /** 批量显隐某个空间下的全部图层 */
  setLayersVisible: (spaceId: string, visible: boolean) => void;
  clearLayer: (id: string) => void;
  deleteLayer: (id: string) => void;
  selectFeature: (id: string) => void;
  toggleFeature: (id: string) => void;
  renameFeature: (id: string) => void;
  deleteFeature: (id: string) => void;
};

type MapSpacePanelProps = {
  spaces: MapSpace[];
  activeSpaceId: string | null;
  activeLayerId: string | null;
  selectedFeatureId: string | null;
  actions: MapSpaceActions;
  /** 还能不能新建空间：游客建满一个后为 false，新增入口改为提示登录 */
  canCreateSpace: boolean;
  /** 建满时点新增的反馈，由页面决定提示什么 */
  onCreateSpaceBlocked: () => void;
  /** 还能不能给这个空间新建图层：游客到上限后为 false */
  canCreateLayer: (spaceId: string) => boolean;
  /** 图层建满时的反馈 */
  onCreateLayerBlocked: () => void;
};

/** 同一时刻只允许一处内联编辑 */
type Editing =
  | { type: "new-layer"; spaceId: string }
  | { type: "rename-space"; id: string; value: string }
  | { type: "rename-layer"; id: string; value: string }
  | null;

export default function MapSpacePanel({
  spaces,
  activeSpaceId,
  activeLayerId,
  selectedFeatureId,
  actions,
  canCreateSpace,
  onCreateSpaceBlocked,
  canCreateLayer,
  onCreateLayerBlocked,
}: MapSpacePanelProps) {
  // 展开态只属于面板自己：默认只展开当前空间，切空间时自动跟上
  const [expanded, setExpanded] = useState<Set<string>>(
    () => new Set(activeSpaceId ? [activeSpaceId] : []),
  );
  const [editing, setEditing] = useState<Editing>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [revealedFor, setRevealedFor] = useState<string | null>(null);
  // 图层折叠反着存：默认全展开，只有用户主动收起的才进集合，
  // 这样新建图层、读历史草稿都不用额外迁移
  const [collapsedLayers, setCollapsedLayers] = useState<Set<string>>(
    () => new Set(),
  );

  // 切换空间时自动展开新空间。用「渲染期调整状态」而不是 effect，
  // 否则 setState 会在提交后再次触发渲染，形成级联。
  const [expandedFor, setExpandedFor] = useState<string | null>(activeSpaceId);
  if (activeSpaceId !== expandedFor) {
    setExpandedFor(activeSpaceId);
    if (activeSpaceId && !expanded.has(activeSpaceId)) {
      setExpanded(new Set(expanded).add(activeSpaceId));
    }
  }

  // 地图上点选要素后，把面板展开到所属空间与图层；同样用渲染期调整
  const selectedOwner = selectedFeatureId
    ? (spaces
        .flatMap((space) => space.layers.map((layer) => ({ space, layer })))
        .find(({ layer }) =>
          layer.features.some((feature) => feature.id === selectedFeatureId),
        ) ?? null)
    : null;
  const revealKey =
    selectedOwner && selectedFeatureId
      ? `${selectedOwner.layer.id}:${selectedFeatureId}`
      : null;
  if (revealKey && selectedOwner && revealKey !== revealedFor) {
    setRevealedFor(revealKey);
    if (!expanded.has(selectedOwner.space.id)) {
      setExpanded(new Set(expanded).add(selectedOwner.space.id));
    }
    // 图层被手动收起时也要打开，否则选中行根本不在 DOM 里，滚不过去
    if (collapsedLayers.has(selectedOwner.layer.id)) {
      const next = new Set(collapsedLayers);
      next.delete(selectedOwner.layer.id);
      setCollapsedLayers(next);
    }
  }

  // 展开完成后只负责把选中行滚进可视区，不动状态
  useEffect(() => {
    if (!selectedFeatureId) return;
    const frame = requestAnimationFrame(() => {
      document
        .querySelector<HTMLElement>(`[data-feature-id="${selectedFeatureId}"]`)
        ?.scrollIntoView({ block: "nearest" });
    });
    return () => cancelAnimationFrame(frame);
  }, [selectedFeatureId]);

  const toggleExpanded = (id: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleLayerExpanded = (id: string) => {
    setCollapsedLayers((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  /** 新增空间的唯一入口：建满了就不打开弹窗，先让用户知道要登录 */
  const requestNewSpace = () => {
    if (!canCreateSpace) {
      onCreateSpaceBlocked();
      return;
    }
    setCreateOpen(true);
  };

  /** 新增图层的唯一入口：这个空间建满了同样不展开输入框 */
  const requestNewLayer = (spaceId: string) => {
    if (!canCreateLayer(spaceId)) {
      onCreateLayerBlocked();
      return;
    }
    setExpanded((prev) => new Set(prev).add(spaceId));
    setEditing({ type: "new-layer", spaceId });
  };

  const activeSpace = spaces.find((space) => space.id === activeSpaceId) ?? null;
  // 顶部眼睛按钮是「全有 / 全无」的二态：只要还有一层可见，就是「隐藏全部」
  const allHidden = activeSpace
    ? activeSpace.layers.every((layer) => !layer.visible)
    : true;

  return (
    <aside className="app-space-panel" aria-label="地图空间">
      <div className="app-space-head">
        <h2 className="app-space-title">地图空间</h2>
        <div className="app-space-head-actions">
          <Button
            isIconOnly
            variant="ghost"
            size="sm"
            className="app-space-add"
            aria-label={allHidden ? "显示全部图层" : "隐藏全部图层"}
            isDisabled={!activeSpace || activeSpace.layers.length === 0}
            onPress={() =>
              activeSpace && actions.setLayersVisible(activeSpace.id, allHidden)
            }
          >
            {allHidden ? (
              <EyeOff size={16} {...ICON} aria-hidden />
            ) : (
              <Eye size={16} {...ICON} aria-hidden />
            )}
          </Button>
          <Button
            isIconOnly
            variant="ghost"
            size="sm"
            className="app-space-add"
            aria-label="新增地图空间"
            onPress={requestNewSpace}
            isDisabled={editing !== null || createOpen}
          >
            <Plus size={16} {...ICON} aria-hidden />
          </Button>
        </div>
      </div>

      <div className="app-space-list">
        {spaces.length === 0 ? (
          <Placeholder
            icon={<MapIcon size={20} {...ICON} aria-hidden />}
            text="还没有地图空间"
            actionLabel="新建空间"
            onAction={requestNewSpace}
          />
        ) : null}

        {spaces.map((space) => {
          const open = expanded.has(space.id);
          const isActiveSpace = space.id === activeSpaceId;

          return (
            <div
              key={space.id}
              className={`app-space-group${isActiveSpace ? " is-active" : ""}`}
            >
              {editing?.type === "rename-space" && editing.id === space.id ? (
                <div className="app-space-row app-space-row--input">
                  <InlineInput
                    initialValue={editing.value}
                    placeholder="空间名称"
                    onCommit={(name) => {
                      setEditing(null);
                      actions.renameSpace(space.id, name);
                    }}
                    onCancel={() => setEditing(null)}
                  />
                </div>
              ) : (
                <div
                  className={`app-space-row${isActiveSpace ? " is-active" : ""}`}
                  role="button"
                  tabIndex={0}
                  onClick={() => {
                    // 点当前空间 = 折叠/展开；点别的空间 = 切换过去（由 effect 展开）
                    if (space.id === activeSpaceId) toggleExpanded(space.id);
                    else actions.selectSpace(space.id);
                  }}
                  onKeyDown={(event) => {
                    if (event.key !== "Enter" && event.key !== " ") return;
                    event.preventDefault();
                    if (space.id === activeSpaceId) toggleExpanded(space.id);
                    else actions.selectSpace(space.id);
                  }}
                >
                  <span className="app-space-chev">
                    {open ? (
                      <ChevronDown size={12} {...ICON} aria-hidden />
                    ) : (
                      <ChevronRight size={12} {...ICON} aria-hidden />
                    )}
                  </span>
                  <span className="app-space-name-wrap">
                    <span className="app-space-name" title={space.name}>
                      {space.name}
                    </span>
                    <button
                      className="app-space-add-layer"
                      type="button"
                      aria-label={`在「${space.name}」下新增图层`}
                      title="新增图层"
                      disabled={editing !== null || createOpen}
                      onClick={(event) => {
                        event.stopPropagation();
                        requestNewLayer(space.id);
                      }}
                      onKeyDown={(event) => event.stopPropagation()}
                    >
                      <Plus size={14} {...ICON} aria-hidden />
                    </button>
                  </span>
                  <span className="app-space-count">{countFeatures(space)}</span>

                  <RowMenu
                    label="空间操作"
                    items={[
                      {
                        id: "rename",
                        label: "修改",
                        run: () =>
                          setEditing({
                            type: "rename-space",
                            id: space.id,
                            value: space.name,
                          }),
                      },
                      {
                        id: "show-layers",
                        label: "显示全部图层",
                        run: () => actions.setLayersVisible(space.id, true),
                      },
                      {
                        id: "hide-layers",
                        label: "隐藏全部图层",
                        run: () => actions.setLayersVisible(space.id, false),
                      },
                      {
                        id: "delete",
                        label: "删除空间",
                        danger: true,
                        run: () => actions.deleteSpace(space.id),
                      },
                    ]}
                  />
                </div>
              )}

              {open ? (
                <div className="app-space-layers">
                  {space.layers.length === 0 ? (
                    <Placeholder
                      inline
                      icon={<Layers size={18} {...ICON} aria-hidden />}
                      text="该空间还没有图层"
                    />
                  ) : null}

                  {space.layers.map((layer) => {
                    const isActiveLayer =
                      layer.id === activeLayerId && isActiveSpace;
                    const layerOpen = !collapsedLayers.has(layer.id);

                    return (
                      <Fragment key={layer.id}>
                        {editing?.type === "rename-layer" &&
                        editing.id === layer.id ? (
                          <div className="app-space-row app-space-row--input">
                            <InlineInput
                              initialValue={editing.value}
                              placeholder="图层名称"
                              onCommit={(name) => {
                                setEditing(null);
                                actions.renameLayer(layer.id, name);
                              }}
                              onCancel={() => setEditing(null)}
                            />
                          </div>
                        ) : (
                          <div
                            className={`app-layer-row${isActiveLayer ? " is-active" : ""}${
                              layer.visible ? "" : " is-hidden"
                            }`}
                            role="button"
                            tabIndex={0}
                            onClick={() => actions.selectLayer(layer.id)}
                            onKeyDown={(event) => {
                              if (event.key !== "Enter" && event.key !== " ")
                                return;
                              event.preventDefault();
                              actions.selectLayer(layer.id);
                            }}
                          >
                            <button
                              className={`app-layer-chev${
                                layer.features.length === 0 ? " is-empty" : ""
                              }`}
                              type="button"
                              aria-label={
                                layerOpen
                                  ? `收起「${layer.name}」的要素`
                                  : `展开「${layer.name}」的要素`
                              }
                              aria-expanded={layerOpen}
                              title={layerOpen ? "收起要素" : "展开要素"}
                              onClick={(event) => {
                                event.stopPropagation();
                                toggleLayerExpanded(layer.id);
                              }}
                              onKeyDown={(event) => event.stopPropagation()}
                            >
                              {layerOpen ? (
                                <ChevronDown size={12} {...ICON} aria-hidden />
                              ) : (
                                <ChevronRight size={12} {...ICON} aria-hidden />
                              )}
                            </button>
                            <span className="app-space-name" title={layer.name}>
                              {layer.name}
                            </span>
                            <span className="app-space-count">
                              {layer.features.length}
                            </span>
                            <button
                              className="app-layer-eye"
                              type="button"
                              aria-label={
                                layer.visible ? "隐藏图层" : "显示图层"
                              }
                              title={layer.visible ? "隐藏该图层" : "显示该图层"}
                              onClick={(event) => {
                                event.stopPropagation();
                                actions.toggleLayer(layer.id);
                              }}
                              onKeyDown={(event) => event.stopPropagation()}
                            >
                              {layer.visible ? (
                                <Eye size={16} {...ICON} aria-hidden />
                              ) : (
                                <EyeOff size={16} {...ICON} aria-hidden />
                              )}
                            </button>

                            <RowMenu
                              label="图层操作"
                              items={[
                                {
                                  id: "rename",
                                  label: "修改",
                                  run: () =>
                                    setEditing({
                                      type: "rename-layer",
                                      id: layer.id,
                                      value: layer.name,
                                    }),
                                },
                                {
                                  id: "clear",
                                  label: "清空要素",
                                  run: () => actions.clearLayer(layer.id),
                                },
                                {
                                  id: "delete",
                                  label: "删除图层",
                                  danger: true,
                                  run: () => actions.deleteLayer(layer.id),
                                },
                              ]}
                            />
                          </div>
                        )}

                        {layerOpen && layer.features.length > 0 ? (
                          <div className="app-feature-list">
                            {layer.features.map((feature, index) => {
                              const selected =
                                feature.id === selectedFeatureId;
                              const hidden = feature.visible === false;
                              const label = featureDisplayName(feature, index);
                              const featureColor = feature.color ?? layer.color;
                              return (
                                <div
                                  key={feature.id}
                                  className={`app-feature-row${
                                    selected ? " is-selected" : ""
                                  }${hidden ? " is-hidden" : ""}`}
                                  role="button"
                                  tabIndex={0}
                                  data-feature-id={feature.id}
                                  title={label}
                                  aria-pressed={selected}
                                  onClick={(event) => {
                                    event.stopPropagation();
                                    actions.selectFeature(feature.id);
                                  }}
                                  onKeyDown={(event) => {
                                    if (
                                      event.key !== "Enter" &&
                                      event.key !== " "
                                    )
                                      return;
                                    event.preventDefault();
                                    actions.selectFeature(feature.id);
                                  }}
                                >
                                  <span
                                    className="app-feature-icon"
                                    style={{ color: featureColor }}
                                  >
                                    <FeatureIcon feature={feature} />
                                  </span>
                                  <span className="app-feature-name">
                                    {label}
                                  </span>
                                  <button
                                    className="app-feature-eye"
                                    type="button"
                                    aria-label={
                                      hidden ? "显示要素" : "隐藏要素"
                                    }
                                    title={
                                      hidden ? "显示该要素" : "隐藏该要素"
                                    }
                                    onClick={(event) => {
                                      event.stopPropagation();
                                      actions.toggleFeature(feature.id);
                                    }}
                                    onKeyDown={(event) =>
                                      event.stopPropagation()
                                    }
                                  >
                                    {hidden ? (
                                      <EyeOff size={14} {...ICON} aria-hidden />
                                    ) : (
                                      <Eye size={14} {...ICON} aria-hidden />
                                    )}
                                  </button>
                                  <RowMenu
                                    label="要素操作"
                                    items={[
                                      {
                                        id: "rename",
                                        label: "修改",
                                        run: () =>
                                          actions.renameFeature(feature.id),
                                      },
                                      {
                                        id: "delete",
                                        label: "删除",
                                        danger: true,
                                        run: () =>
                                          actions.deleteFeature(feature.id),
                                      },
                                    ]}
                                  />
                                </div>
                              );
                            })}
                          </div>
                        ) : null}
                      </Fragment>
                    );
                  })}

                  {editing?.type === "new-layer" &&
                  editing.spaceId === space.id ? (
                    <div className="app-space-row app-space-row--input">
                      <InlineInput
                        placeholder="图层名称，回车确认"
                        onCommit={(name) => {
                          setEditing(null);
                          actions.createLayer(space.id, name);
                        }}
                        onCancel={() => setEditing(null)}
                      />
                    </div>
                  ) : null}
                </div>
              ) : null}
            </div>
          );
        })}
      </div>

      <CreateSpaceDialog
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        onCreate={(name) => actions.createSpace(name)}
      />
    </aside>
  );
}

/** 要素类型图标：点 / 线 / 面；行政区来源的 area 用 LandPlot 区分 */
function FeatureIcon({ feature }: { feature: MapFeature }) {
  const props = { size: 12, ...ICON, "aria-hidden": true } as const;
  if (feature.properties?.source === "district") {
    return <LandPlot {...props} />;
  }
  if (feature.kind === "point") return <CircleDot {...props} />;
  if (feature.kind === "line") return <Spline {...props} />;
  return <Pentagon {...props} />;
}

/** 行尾的「…」菜单：HeroUI Dropdown，复用顶栏下拉的浮层样式 */
function RowMenu({
  label,
  items,
}: {
  label: string;
  items: { id: string; label: string; danger?: boolean; run: () => void }[];
}) {
  return (
    // 阻止冒泡，否则点菜单会顺带切换空间 / 图层
    <span
      className="app-space-more-wrap"
      onClick={(event) => event.stopPropagation()}
      onKeyDown={(event) => event.stopPropagation()}
    >
      <Dropdown.Root>
        <Dropdown.Trigger className="app-space-more" aria-label={label}>
          <MoreHorizontal size={14} {...ICON} aria-hidden />
        </Dropdown.Trigger>
        <Dropdown.Popover
          placement="bottom end"
          offset={4}
          className="app-menu-popover"
        >
          <Dropdown.Menu
            onAction={(key) => {
              const item = items.find((entry) => entry.id === key);
              item?.run();
            }}
          >
            {items.map((item) => (
              <Dropdown.Item
                key={item.id}
                id={item.id}
                textValue={item.label}
                className={item.danger ? "app-menu-danger" : undefined}
              >
                {item.label}
              </Dropdown.Item>
            ))}
          </Dropdown.Menu>
        </Dropdown.Popover>
      </Dropdown.Root>
    </span>
  );
}

/** 空占位符：虚线框 + 图标 + 一行说明 + 新建入口 */
function Placeholder({
  icon,
  text,
  hint,
  actionLabel,
  onAction,
  inline = false,
}: {
  icon: ReactNode;
  text: string;
  hint?: string;
  actionLabel?: string;
  onAction?: () => void;
  inline?: boolean;
}) {
  return (
    <div className={`app-space-empty${inline ? " app-space-empty--inline" : ""}`}>
      <span className="app-space-empty-icon">{icon}</span>
      <p className="app-space-empty-text">
        {text}
        {hint ? (
          <>
            <br />
            {hint}
          </>
        ) : null}
      </p>
      {actionLabel && onAction ? (
        <Button
          variant="ghost"
          className="app-space-empty-btn"
          onPress={onAction}
        >
          {actionLabel}
        </Button>
      ) : null}
    </div>
  );
}

/** 内联输入：回车或失焦提交，Esc 取消 */
function InlineInput({
  initialValue = "",
  placeholder,
  onCommit,
  onCancel,
}: {
  initialValue?: string;
  placeholder: string;
  onCommit: (value: string) => void;
  onCancel: () => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  // 提交与失焦会先后触发，用 ref 保证只结算一次
  const settled = useRef(false);

  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, []);

  const settle = (accept: boolean) => {
    if (settled.current) return;
    settled.current = true;
    const value = inputRef.current?.value.trim() ?? "";
    if (accept && value) onCommit(value);
    else onCancel();
  };

  return (
    <input
      ref={inputRef}
      className="app-space-input"
      defaultValue={initialValue}
      placeholder={placeholder}
      maxLength={24}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === "Enter") {
          event.preventDefault();
          settle(true);
        }
        if (event.key === "Escape") {
          event.preventDefault();
          settle(false);
        }
      }}
      onBlur={() => settle(true)}
    />
  );
}
