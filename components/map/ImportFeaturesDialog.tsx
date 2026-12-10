"use client";

import { useRef, useState, type DragEvent } from "react";
import { Button } from "@heroui/react/button";
import { Modal } from "@heroui/react/modal";
import {
  AlertTriangle,
  CheckCircle2,
  FileSpreadsheet,
  FileUp,
  X,
} from "lucide-react";
import type { MapSpace } from "@/types/map-space";
import { parseImportFile } from "@/lib/import/parse";
import type {
  ImportCommitResult,
  ImportProgress,
  ParsedImport,
} from "@/lib/import/types";
import VirtualList from "@/components/map/VirtualList";

type Step = "select" | "preview" | "importing" | "result";

type ImportFeaturesDialogProps = {
  open: boolean;
  onClose: () => void;
  space: MapSpace | null;
  onImport: (
    parsed: ParsedImport,
    onProgress: (progress: ImportProgress) => void,
    shouldStop: () => boolean,
  ) => Promise<ImportCommitResult>;
};

function messageOf(reason: unknown, fallback: string) {
  return reason instanceof Error && reason.message
    ? reason.message
    : fallback;
}

export default function ImportFeaturesDialog({
  open,
  onClose,
  space,
  onImport,
}: ImportFeaturesDialogProps) {
  const [step, setStep] = useState<Step>("select");
  const [parsed, setParsed] = useState<ParsedImport | null>(null);
  const [result, setResult] = useState<ImportCommitResult | null>(null);
  const [progress, setProgress] = useState<ImportProgress>({
    done: 0,
    total: 0,
  });
  const [parsing, setParsing] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);
  const stopRef = useRef(false);

  // 和 NameDialog 一样在渲染期调整，避免 effect 里级联 setState
  const [seed, setSeed] = useState(open);
  if (open !== seed) {
    setSeed(open);
    if (open) {
      setStep("select");
      setParsed(null);
      setResult(null);
      setProgress({ done: 0, total: 0 });
      setParsing(false);
      setDragging(false);
      setError("");
    }
  }

  const close = () => {
    if (step === "importing") return;
    onClose();
  };

  const readFile = async (file: File | undefined) => {
    if (!file || !space) return;
    setParsing(true);
    setError("");
    setParsed(null);
    setResult(null);
    try {
      const next = await parseImportFile(file, space);
      if (next.totalFeatures === 0) {
        throw new Error(
          next.badItems.length > 0
            ? "没有可导入的要素，请先看下方错误"
            : "文件里没有可导入的要素",
        );
      }
      setParsed(next);
      setStep("preview");
    } catch (reason) {
      setError(messageOf(reason, "文件解析失败"));
    } finally {
      setParsing(false);
    }
  };

  const start = async () => {
    if (!parsed) return;
    stopRef.current = false;
    setStep("importing");
    setError("");
    setProgress({ done: 0, total: parsed.totalFeatures });
    try {
      const next = await onImport(parsed, setProgress, () => stopRef.current);
      setResult(next);
      setStep("result");
    } catch (reason) {
      setError(messageOf(reason, "导入失败，请稍后再试"));
      setStep("result");
    }
  };

  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragging(false);
    void readFile(event.dataTransfer.files[0]);
  };

  const percent =
    progress.total > 0
      ? Math.min(100, Math.round((progress.done / progress.total) * 100))
      : 0;

  return (
    <Modal isOpen={open} onOpenChange={(next) => !next && close()}>
      <Modal.Backdrop className="app-name-modal-backdrop">
        <Modal.Container className="app-import-modal-container">
          <Modal.Dialog className="app-import-dialog" aria-label="导入要素">
            <div className="app-import-head">
              <div>
                <h2 className="app-import-title">导入要素</h2>
                <p className="app-import-subtitle">
                  {step === "select"
                    ? "选择一个 .xlsx 文件"
                    : step === "preview"
                      ? "确认将要写入的图层与要素"
                      : step === "importing"
                        ? "正在写入后端，请稍候"
                        : "导入结果"}
                </p>
              </div>
              <button
                type="button"
                className="app-district-close"
                aria-label="关闭"
                onClick={close}
                disabled={step === "importing"}
              >
                <X size={16} strokeWidth={1.75} aria-hidden />
              </button>
            </div>

            <div className="app-import-body">
              {step === "select" ? (
                <>
                  <div
                    className={`app-import-drop${dragging ? " is-dragging" : ""}`}
                    onDragOver={(event) => {
                      event.preventDefault();
                      setDragging(true);
                    }}
                    onDragLeave={() => setDragging(false)}
                    onDrop={onDrop}
                  >
                    <FileSpreadsheet
                      size={26}
                      strokeWidth={1.5}
                      aria-hidden
                    />
                    <p>拖拽 .xlsx 文件到这里，或点击选择</p>
                    <span>单文件 ≤ 5 MB · ≤ 5000 行</span>
                    <Button
                      size="sm"
                      variant="primary"
                      isDisabled={parsing}
                      onPress={() => fileRef.current?.click()}
                    >
                      {parsing ? "解析中…" : "选择文件"}
                    </Button>
                    <input
                      ref={fileRef}
                      type="file"
                      accept=".xlsx"
                      hidden
                      onChange={(event) => {
                        void readFile(event.target.files?.[0]);
                        event.target.value = "";
                      }}
                    />
                  </div>
                  <div className="app-import-select-foot">
                    <a
                      className="app-import-template"
                      href="/templates/features-import.xlsx"
                      download
                    >
                      <FileUp size={14} strokeWidth={1.75} aria-hidden />
                      下载模板
                    </a>
                    <span>类型必填：点 / 线 / 面</span>
                  </div>
                  {error ? (
                    <p className="app-import-error" role="alert">
                      {error}
                    </p>
                  ) : null}
                </>
              ) : null}

              {step === "preview" && parsed ? (
                <>
                  <div className="app-import-stats">
                    <Stat label="要素" value={parsed.totalFeatures} />
                    <Stat label="点" value={parsed.pointCount} />
                    <Stat label="线" value={parsed.lineCount} />
                    <Stat label="面" value={parsed.areaCount} />
                    <Stat label="跳过重复" value={parsed.duplicates} />
                  </div>

                  <div className="app-import-section">
                    <h3>图层</h3>
                    <div className="app-import-layer-list">
                      {parsed.layers.map((layer) => (
                        <div className="app-import-layer-row" key={layer.name}>
                          <span className="app-import-layer-name">
                            {layer.name}
                          </span>
                          <span className="app-import-layer-meta">
                            {layer.isNew ? "新建 · " : ""}
                            {layer.features.length} 个
                            {layer.hidden ? " · 当前隐藏" : ""}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>

                  {parsed.badItems.length > 0 ? (
                    <div className="app-import-section">
                      <div className="app-import-section-head">
                        <h3>导入信息有误，需要跳过的行</h3>
                        <span>{parsed.badItems.length} 条</span>
                      </div>
                      <VirtualList
                        items={parsed.badItems}
                        itemHeight={48}
                        height={Math.min(parsed.badItems.length * 48, 192)}
                        className="app-import-errors"
                        getKey={(item, index) =>
                          `${item.rows.join("-")}-${index}`
                        }
                        renderItem={(item) => (
                          <div className="app-import-error-row">
                            <span>{item.rows.join("、")}</span>
                            <p>{item.message}</p>
                          </div>
                        )}
                      />
                    </div>
                  ) : (
                    <div className="app-import-ok">
                      <CheckCircle2 size={16} strokeWidth={1.75} aria-hidden />
                      没有坏行，可以导入
                    </div>
                  )}

                  {error ? (
                    <p className="app-import-error" role="alert">
                      {error}
                    </p>
                  ) : null}

                  <div className="app-import-foot">
                    <Button
                      variant="ghost"
                      onPress={() => {
                        setStep("select");
                        setParsed(null);
                        setError("");
                      }}
                    >
                      返回重选
                    </Button>
                    <Button variant="primary" onPress={() => void start()}>
                      导入 {parsed.totalFeatures} 个要素
                    </Button>
                  </div>
                </>
              ) : null}

              {step === "importing" ? (
                <div className="app-import-progress-wrap">
                  <div className="app-import-progress-label">
                    <span>正在写入</span>
                    <span>
                      {progress.done} / {progress.total}
                    </span>
                  </div>
                  <div
                    className="app-import-progress"
                    role="progressbar"
                    aria-valuemin={0}
                    aria-valuemax={progress.total}
                    aria-valuenow={progress.done}
                  >
                    <span style={{ width: `${percent}%` }} />
                  </div>
                  <p className="app-import-hint">
                    已写入的批次会保留；停止后不会回滚。
                  </p>
                  <div className="app-import-foot">
                    <Button
                      variant="ghost"
                      onPress={() => {
                        stopRef.current = true;
                      }}
                    >
                      停止
                    </Button>
                  </div>
                </div>
              ) : null}

              {step === "result" ? (
                <>
                  {result ? (
                    <>
                      <div className="app-import-result">
                        {result.failures.length === 0 && !result.stopped ? (
                          <CheckCircle2
                            size={22}
                            strokeWidth={1.6}
                            aria-hidden
                          />
                        ) : (
                          <AlertTriangle
                            size={22}
                            strokeWidth={1.6}
                            aria-hidden
                          />
                        )}
                        <div>
                          <strong>
                            {result.stopped ? "已停止，部分写入" : "导入完成"}
                          </strong>
                          <p>
                            新增 {result.written} / {result.total} 个要素
                            {result.failures.length > 0
                              ? `，失败 ${result.failures.length} 批`
                              : ""}
                          </p>
                        </div>
                      </div>
                      {result.failures.length > 0 ? (
                        <div className="app-import-failures">
                          {result.failures.map((failure, index) => (
                            <div
                              className="app-import-failure-row"
                              key={`${failure.layerName}-${index}`}
                            >
                              <strong>{failure.layerName}</strong>
                              <span>第 {failure.rows.join("、")} 行</span>
                              <p>{failure.message}</p>
                            </div>
                          ))}
                        </div>
                      ) : null}
                    </>
                  ) : (
                    <p className="app-import-error" role="alert">
                      {error || "导入失败，请稍后再试"}
                    </p>
                  )}
                  <div className="app-import-foot">
                    <Button variant="primary" onPress={close}>
                      完成
                    </Button>
                  </div>
                </>
              ) : null}
            </div>
          </Modal.Dialog>
        </Modal.Container>
      </Modal.Backdrop>
    </Modal>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="app-import-stat">
      <strong>{value}</strong>
      <span>{label}</span>
    </div>
  );
}
