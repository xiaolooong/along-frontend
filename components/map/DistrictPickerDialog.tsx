"use client";

import {
  Fragment,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import { Input } from "@heroui/react/input";
import { Modal } from "@heroui/react/modal";
import { ChevronRight, Search, X } from "lucide-react";
import {
  browseDistricts,
  searchDistricts,
  type DistrictSummary,
} from "@/lib/amap/district";

type DistrictPickerDialogProps = {
  open: boolean;
  onClose: () => void;
  /** 返回 Promise 时，失败会留在弹窗里显示错误；成功由弹窗关闭 */
  onPick: (district: DistrictSummary) => Promise<void>;
};

const ROOT: DistrictSummary = {
  name: "中国",
  adcode: "100000",
  level: "country",
  hasChildren: true,
};

const SEARCH_DEBOUNCE = 450;

function messageOf(reason: unknown): string {
  return reason instanceof Error && reason.message
    ? reason.message
    : "行政区加载失败，请稍后再试";
}

function metaOf(item: DistrictSummary): string {
  if (item.level === "province") return `省级 · ${item.adcode}`;
  return item.province ? `${item.province} · ${item.adcode}` : item.adcode;
}

/**
 * 行政区选择器：搜索 + 级联浏览二合一。
 *
 * 点行主体 = 用这一级落库；点行尾 › = 下钻。搜索用 450ms 防抖，
 * 因为 DistrictSearch 按调用量计配额，连续请求会直接返回 error。
 */
export default function DistrictPickerDialog({
  open,
  onClose,
  onPick,
}: DistrictPickerDialogProps) {
  const [keyword, setKeyword] = useState("");
  const [path, setPath] = useState<DistrictSummary[]>([ROOT]);
  const [browseItems, setBrowseItems] = useState<DistrictSummary[]>([]);
  const [searchItems, setSearchItems] = useState<DistrictSummary[] | null>(
    null,
  );
  const [browseLoading, setBrowseLoading] = useState(open);
  const [searchLoading, setSearchLoading] = useState(false);
  const [browseError, setBrowseError] = useState("");
  const [searchError, setSearchError] = useState("");
  const [pickError, setPickError] = useState("");
  const [picking, setPicking] = useState<string | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);
  const browseRequestRef = useRef(0);
  const searchRequestRef = useRef(0);

  const parent = path[path.length - 1] ?? ROOT;
  const searching = keyword.trim().length >= 2;
  const items = searching ? (searchItems ?? []) : browseItems;
  const loading = searching ? searchLoading : browseLoading;
  const error = pickError || (searching ? searchError : browseError);

  // 每次重新打开回到根节点；和 NameDialog 一样用渲染期调整，避免 effect 级联
  const [seed, setSeed] = useState(open);
  if (open !== seed) {
    setSeed(open);
    if (open) {
      setKeyword("");
      setPath([ROOT]);
      setBrowseItems([]);
      setSearchItems(null);
      setBrowseLoading(true);
      setSearchLoading(false);
      setBrowseError("");
      setSearchError("");
      setPickError("");
      setPicking(null);
      setActiveIndex(0);
    }
  }

  // 打开时拉根节点的省级列表；loading 由打开时的状态和 Promise 回调维护
  useEffect(() => {
    if (!open) return;
    let alive = true;
    const request = ++browseRequestRef.current;
    browseDistricts()
      .then((list) => {
        if (!alive || request !== browseRequestRef.current) return;
        setBrowseItems(list);
        setBrowseError("");
        setActiveIndex(0);
      })
      .catch((reason: unknown) => {
        if (alive && request === browseRequestRef.current) {
          setBrowseError(messageOf(reason));
        }
      })
      .finally(() => {
        if (alive && request === browseRequestRef.current) {
          setBrowseLoading(false);
        }
      });
    return () => {
      alive = false;
    };
  }, [open]);

  // 关键词搜索：≥2 字才发；计时器回调里再改 loading，避免 effect 同步 setState
  useEffect(() => {
    if (!open) return;
    const query = keyword.trim();
    if (query.length < 2) {
      searchRequestRef.current += 1;
      return;
    }

    const request = ++searchRequestRef.current;
    const timer = setTimeout(() => {
      setSearchLoading(true);
      setSearchError("");
      searchDistricts(query)
        .then((list) => {
          if (request !== searchRequestRef.current) return;
          setSearchItems(list);
          setActiveIndex(0);
          if (list.length === 0) setSearchError("没有找到匹配的行政区");
        })
        .catch((reason: unknown) => {
          if (request !== searchRequestRef.current) return;
          setSearchItems([]);
          setSearchError(messageOf(reason));
        })
        .finally(() => {
          if (request === searchRequestRef.current) setSearchLoading(false);
        });
    }, SEARCH_DEBOUNCE);

    return () => clearTimeout(timer);
  }, [keyword, open]);

  const changeKeyword = (value: string) => {
    setKeyword(value);
    searchRequestRef.current += 1;
    setSearchItems(null);
    setSearchLoading(value.trim().length >= 2);
    setSearchError("");
    setPickError("");
  };

  // 键盘上下移动时把当前行滚进可视区
  useEffect(() => {
    const node = listRef.current?.querySelector<HTMLElement>(
      `[data-index="${activeIndex}"]`,
    );
    node?.scrollIntoView({ block: "nearest" });
  }, [activeIndex]);

  const close = () => {
    if (picking) return;
    onClose();
  };

  const loadBrowse = async (
    nextParent: DistrictSummary,
    nextPath: DistrictSummary[],
  ) => {
    const request = ++browseRequestRef.current;
    searchRequestRef.current += 1;
    setKeyword("");
    setSearchItems(null);
    setSearchLoading(false);
    setSearchError("");
    setPickError("");
    setBrowseLoading(true);
    setBrowseError("");
    try {
      const list = await browseDistricts(nextParent);
      if (request !== browseRequestRef.current) return;
      setBrowseItems(list);
      setPath(nextPath);
      setActiveIndex(0);
    } catch (reason) {
      if (request === browseRequestRef.current) setBrowseError(messageOf(reason));
    } finally {
      if (request === browseRequestRef.current) setBrowseLoading(false);
    }
  };

  const drill = (item: DistrictSummary) => {
    if (picking || !item.hasChildren) return;
    const nextPath = searchItems
      ? [ROOT, item]
      : [...path, item];
    void loadBrowse(item, nextPath);
  };

  const goToCrumb = (index: number) => {
    if (picking) return;
    const nextPath = path.slice(0, index + 1);
    void loadBrowse(nextPath[nextPath.length - 1] ?? ROOT, nextPath);
  };

  const pick = async (item: DistrictSummary) => {
    if (picking) return;
    setPicking(item.adcode);
    setPickError("");
    try {
      await onPick(item);
      onClose();
    } catch (reason) {
      setPickError(messageOf(reason));
    } finally {
      setPicking(null);
    }
  };

  const handleSearchKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (items.length === 0) return;
      setActiveIndex((index) => Math.min(index + 1, items.length - 1));
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex((index) => Math.max(index - 1, 0));
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      const item = items[activeIndex];
      if (item) void pick(item);
      return;
    }
    if (event.key === "ArrowRight") {
      const item = items[activeIndex];
      if (item?.hasChildren) {
        event.preventDefault();
        drill(item);
      }
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      close();
    }
  };

  return (
    <Modal isOpen={open} onOpenChange={(next) => !next && close()}>
      <Modal.Backdrop className="app-name-modal-backdrop">
        <Modal.Container className="app-district-modal-container">
          <Modal.Dialog
            className="app-district-dialog"
            aria-label="选择行政区域"
          >
            <div className="app-district-head">
              <h2 className="app-district-title">选择行政区域</h2>
              <button
                type="button"
                className="app-district-close"
                aria-label="关闭"
                onClick={close}
              >
                <X size={16} strokeWidth={1.75} aria-hidden />
              </button>
            </div>

            <div className="app-district-search">
              <Search
                size={16}
                strokeWidth={1.75}
                className="app-district-search-icon"
                aria-hidden
              />
              <Input
                autoFocus
                value={keyword}
                aria-label="搜索行政区"
                autoComplete="off"
                spellCheck={false}
                disabled={Boolean(picking)}
                placeholder="搜索行政区名称或 adcode"
                className="app-district-search-input"
                onChange={(event) => changeKeyword(event.target.value)}
                onKeyDown={handleSearchKeyDown}
              />
            </div>

            <div className="app-district-crumbs">
              {path.map((node, index) => (
                <Fragment key={`${node.adcode}-${index}`}>
                  {index > 0 ? (
                    <span className="app-district-crumb-sep" aria-hidden>
                      ›
                    </span>
                  ) : null}
                  <button
                    type="button"
                    className="app-district-crumb"
                    onClick={() => goToCrumb(index)}
                  >
                    {node.name}
                  </button>
                </Fragment>
              ))}
              {searchItems !== null ? (
                <span className="app-district-search-tag">搜索结果</span>
              ) : null}
            </div>

            <div
              className="app-district-list"
              role="listbox"
              aria-label="行政区列表"
              ref={listRef}
            >
              {loading ? (
                <p className="app-district-status">加载中…</p>
              ) : items.length === 0 ? (
                <p className="app-district-status">
                  {error || "没有找到行政区域"}
                </p>
              ) : (
                items.map((item, index) => {
                  const active = index === activeIndex;
                  return (
                    <div
                      key={`${item.adcode}-${item.name}`}
                      data-index={index}
                      className={`app-district-row${
                        active ? " is-active" : ""
                      }${picking === item.adcode ? " is-busy" : ""}`}
                      role="option"
                      aria-selected={active}
                      aria-disabled={Boolean(picking)}
                      onMouseEnter={() => setActiveIndex(index)}
                      onClick={() => void pick(item)}
                    >
                      <span className="app-district-main">
                        <span className="app-district-name">{item.name}</span>
                        <span className="app-district-meta">
                          {picking === item.adcode ? "导入中…" : metaOf(item)}
                        </span>
                      </span>
                      {item.hasChildren ? (
                        <button
                          type="button"
                          className="app-district-drill"
                          aria-label={`查看「${item.name}」的下级`}
                          title="查看下级"
                          onClick={(event) => {
                            event.stopPropagation();
                            drill(item);
                          }}
                        >
                          <ChevronRight
                            size={16}
                            strokeWidth={1.75}
                            aria-hidden
                          />
                        </button>
                      ) : null}
                    </div>
                  );
                })
              )}
            </div>

            {error && items.length > 0 ? (
              <p className="app-district-error" role="alert">
                {error}
              </p>
            ) : null}

            <p className="app-district-hint">
              {parent.level === "country"
                ? "点击行导入区域，点 › 下钻；Esc 关闭"
                : "点击行导入当前区域，点 › 继续下钻；Esc 关闭"}
            </p>
          </Modal.Dialog>
        </Modal.Container>
      </Modal.Backdrop>
    </Modal>
  );
}
