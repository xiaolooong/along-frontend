"use client";

import { useState } from "react";
import { Button } from "@heroui/react/button";
import { Input } from "@heroui/react/input";
import { Modal } from "@heroui/react/modal";
import { LAYER_COLORS } from "@/types/map-space";

type LayerColorDialogProps = {
  open: boolean;
  layerName: string;
  onClose: () => void;
  onSave: (color: string) => void | Promise<void>;
  initialValue?: string;
};

/** 只接受 #RRGGBB；没写 # 时补上，统一大写 */
function normalizeHex(value: string): string | null {
  const trimmed = value.trim();
  const withHash = trimmed.startsWith("#") ? trimmed : `#${trimmed}`;
  return /^#[0-9a-fA-F]{6}$/.test(withHash) ? withHash.toUpperCase() : null;
}

/** 图层色号：预设色板 + 十六进制输入，保存后写当前仓储 */
export default function LayerColorDialog({
  open,
  layerName,
  onClose,
  onSave,
  initialValue = "",
}: LayerColorDialogProps) {
  const [color, setColor] = useState(initialValue);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  // 重新打开时回到当前图层颜色
  const [seed, setSeed] = useState({ open, initialValue });
  if (open !== seed.open || (open && initialValue !== seed.initialValue)) {
    setSeed({ open, initialValue });
    if (open) {
      setColor(initialValue);
      setBusy(false);
      setError("");
    }
  }

  const close = () => {
    if (busy) return;
    setColor("");
    setError("");
    onClose();
  };

  const submit = async () => {
    const next = normalizeHex(color);
    if (!next) {
      setError("请输入 6 位色号，例如 #0485F7");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await onSave(next);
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
          <Modal.Dialog
            className="app-name-dialog app-color-dialog"
            aria-label={`修改「${layerName}」的颜色`}
          >
            <Modal.Body className="app-name-dialog-body">
              <div
                className="app-color-swatches"
                role="group"
                aria-label="预设颜色"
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

              <label className="app-color-field">
                <span className="app-color-label">色号</span>
                <Input
                  autoFocus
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
              </label>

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
                isDisabled={busy || !normalizeHex(color)}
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
