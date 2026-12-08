"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@heroui/react/button";
import { ColorArea } from "@heroui/react/color-area";
import { ColorPicker } from "@heroui/react/color-picker";
import { ColorSlider } from "@heroui/react/color-slider";
import { Input } from "@heroui/react/input";
import { Modal } from "@heroui/react/modal";

type FeatureDialogProps = {
  open: boolean;
  onClose: () => void;
  onSubmit: (value: { name: string; color: string }) => void | Promise<void>;
  /** 读屏用的弹窗名称；视觉上不出现标题 */
  ariaLabel: string;
  initialName?: string;
  initialColor?: string;
};

/** 只接受 #RRGGBB；没写 # 时补上，统一大写 */
function normalizeHex(value: string): string | null {
  const trimmed = value.trim();
  const withHash = trimmed.startsWith("#") ? trimmed : `#${trimmed}`;
  return /^#[0-9a-fA-F]{6}$/.test(withHash) ? withHash.toUpperCase() : null;
}

/** 要素命名 + 色号：名称在上，色号选择在下 */
export default function FeatureDialog({
  open,
  onClose,
  onSubmit,
  ariaLabel,
  initialName = "",
  initialColor = "",
}: FeatureDialogProps) {
  const [name, setName] = useState(initialName);
  const [color, setColor] = useState(initialColor);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerPos, setPickerPos] = useState<{
    top: number;
    left: number;
  } | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  // 重新打开时回到调用方给的值
  const [seed, setSeed] = useState({ open, initialName, initialColor });
  if (
    open !== seed.open ||
    (open &&
      (initialName !== seed.initialName || initialColor !== seed.initialColor))
  ) {
    setSeed({ open, initialName, initialColor });
    if (open) {
      setName(initialName);
      setColor(initialColor);
      setBusy(false);
      setError("");
      setPickerOpen(false);
    }
  }

  const close = () => {
    if (busy) return;
    setName("");
    setColor("");
    setPickerOpen(false);
    setError("");
    onClose();
  };

  /** 色盘浮在弹窗旁边，位置按色块按钮 / 弹窗边界计算 */
  const togglePicker = () => {
    if (pickerOpen) {
      setPickerOpen(false);
      return;
    }
    const trigger = triggerRef.current;
    const dialog = trigger?.closest(".app-name-dialog") as HTMLElement | null;
    if (!trigger || !dialog) {
      setPickerOpen(true);
      return;
    }

    const dialogRect = dialog.getBoundingClientRect();
    const triggerRect = trigger.getBoundingClientRect();
    const width = 264;
    const height = 220;
    const gap = 16;

    let left = dialogRect.right + gap;
    if (left + width > window.innerWidth) {
      left = dialogRect.left - gap - width;
    }
    if (left < 8) {
      left = Math.max(
        8,
        Math.min(window.innerWidth - width - 8, dialogRect.left),
      );
    }
    const top = Math.min(
      Math.max(8, triggerRect.top - 12),
      Math.max(8, window.innerHeight - height - 8),
    );

    setPickerPos({ top, left });
    setPickerOpen(true);
  };

  useEffect(() => {
    if (!pickerOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      setPickerOpen(false);
    };
    const onResize = () => setPickerOpen(false);
    document.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("resize", onResize);
    return () => {
      document.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("resize", onResize);
    };
  }, [pickerOpen]);

  const submit = async () => {
    const nextName = name.trim();
    if (!nextName) {
      setError("请输入要素名称");
      return;
    }
    const nextColor = normalizeHex(color);
    if (!nextColor) {
      setError("请输入 6 位色号，例如 #0485F7");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await onSubmit({ name: nextName, color: nextColor });
      setName("");
      setColor("");
      onClose();
    } catch (reason) {
      setError(
        reason instanceof Error && reason.message
          ? reason.message
          : "保存失败，请稍后重试",
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Modal isOpen={open} onOpenChange={(next) => !next && close()}>
      <Modal.Backdrop className="app-name-modal-backdrop">
        <Modal.Container className="app-name-modal-container">
          <Modal.Dialog className="app-name-dialog" aria-label={ariaLabel}>
            <Modal.Body className="app-name-dialog-body">
              <Input
                autoFocus
                value={name}
                maxLength={100}
                aria-label="要素名称"
                autoComplete="off"
                spellCheck={false}
                disabled={busy}
                placeholder="请输入要素名称"
                className="app-name-dialog-input"
                onChange={(event) => {
                  setName(event.target.value);
                  setError("");
                }}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    void submit();
                  }
                }}
              />

              <div className="app-feature-color-field">
                <span className="app-color-label">色号</span>
                <div className="app-feature-color-row">
                  <button
                    ref={triggerRef}
                    type="button"
                    className="app-color-trigger"
                    aria-label={pickerOpen ? "收起色盘" : "打开色盘"}
                    aria-expanded={pickerOpen}
                    onClick={togglePicker}
                  >
                    <span
                      className="app-color-preview"
                      style={{
                        backgroundColor:
                          normalizeHex(color) ??
                          normalizeHex(initialColor) ??
                          "#0485F7",
                      }}
                    />
                  </button>
                  <Input
                    value={color}
                    maxLength={7}
                    aria-label="色号"
                    autoComplete="off"
                    spellCheck={false}
                    disabled={busy}
                    placeholder="#0485F7"
                    className="app-name-dialog-input app-color-hex-input"
                    onChange={(event) => {
                      setColor(event.target.value);
                      setError("");
                    }}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") {
                        event.preventDefault();
                        void submit();
                      }
                    }}
                  />
                </div>
              </div>

              {error ? (
                <p className="app-name-dialog-error" role="alert">
                  {error}
                </p>
              ) : null}
            </Modal.Body>

            <Modal.Footer className="app-name-dialog-foot">
              <Button variant="ghost" onPress={close} isDisabled={busy}>
                取消
              </Button>
              <Button
                variant="primary"
                onPress={() => void submit()}
                isDisabled={busy || !name.trim()}
              >
                {busy ? "保存中…" : "保存"}
              </Button>
            </Modal.Footer>

            {pickerOpen && pickerPos ? (
              <>
                <div
                  className="app-color-dismiss"
                  onClick={() => setPickerOpen(false)}
                />
                <div
                  className="app-color-floating"
                  style={{ top: pickerPos.top, left: pickerPos.left }}
                  role="dialog"
                  aria-label="选择色号"
                >
                  <ColorPicker
                    className="app-color-picker"
                    value={color}
                    onChange={(next) => {
                      setColor(
                        next.toString("hex").toUpperCase().slice(0, 7),
                      );
                      setError("");
                    }}
                  >
                    <ColorArea
                      aria-label="色盘"
                      colorSpace="hsb"
                      xChannel="saturation"
                      yChannel="brightness"
                      className="app-color-area"
                    >
                      <ColorArea.Thumb />
                    </ColorArea>
                    <ColorSlider
                      aria-label="色相"
                      channel="hue"
                      colorSpace="hsb"
                      className="app-color-slider"
                    >
                      <ColorSlider.Track>
                        <ColorSlider.Thumb />
                      </ColorSlider.Track>
                    </ColorSlider>
                  </ColorPicker>
                </div>
              </>
            ) : null}
          </Modal.Dialog>
        </Modal.Container>
      </Modal.Backdrop>
    </Modal>
    </>
  );
}
