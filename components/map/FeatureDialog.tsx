"use client";

import { useState } from "react";
import { Button } from "@heroui/react/button";
import { Input } from "@heroui/react/input";
import { Modal } from "@heroui/react/modal";
import { LAYER_COLORS } from "@/types/map-space";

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
    }
  }

  const close = () => {
    if (busy) return;
    setName("");
    setColor("");
    setError("");
    onClose();
  };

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
                <div
                  className="app-color-swatches"
                  role="group"
                  aria-label="预设色号"
                >
                  {LAYER_COLORS.map((swatch) => {
                    const selected = normalizeHex(color) === swatch;
                    return (
                      <button
                        key={swatch}
                        type="button"
                        className={`app-color-swatch${selected ? " is-selected" : ""}`}
                        style={{ backgroundColor: swatch }}
                        aria-label={`使用色号 ${swatch}`}
                        aria-pressed={selected}
                        title={swatch}
                        onClick={() => {
                          setColor(swatch);
                          setError("");
                        }}
                      />
                    );
                  })}
                </div>
                <Input
                  value={color}
                  maxLength={7}
                  aria-label="色号"
                  autoComplete="off"
                  spellCheck={false}
                  disabled={busy}
                  placeholder="#0485F7"
                  className="app-name-dialog-input"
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
                isDisabled={
                  busy || !name.trim() || !normalizeHex(color)
                }
              >
                {busy ? "保存中…" : "保存"}
              </Button>
            </Modal.Footer>
          </Modal.Dialog>
        </Modal.Container>
      </Modal.Backdrop>
    </Modal>
  );
}
