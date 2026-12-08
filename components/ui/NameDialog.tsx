"use client";

import { useState } from "react";
import { Button } from "@heroui/react/button";
import { Input } from "@heroui/react/input";
import { Modal } from "@heroui/react/modal";

type NameDialogProps = {
  open: boolean;
  onClose: () => void;
  /** 返回 Promise 时，失败会留在弹窗里并显示错误 */
  onSubmit: (value: string) => void | Promise<void>;
  placeholder: string;
  /** 读屏用的弹窗名称；视觉上不出现标题 */
  ariaLabel: string;
  /** 读屏用的输入框名称 */
  inputLabel?: string;
  initialValue?: string;
  confirmLabel?: string;
  maxLength?: number;
};

/**
 * 单字段命名弹窗：新建空间、命名 / 重命名要素共用。
 *
 * 不设标题和 label，输入框即主体；按钮在底部右对齐。
 */
export default function NameDialog({
  open,
  onClose,
  onSubmit,
  placeholder,
  ariaLabel,
  inputLabel,
  initialValue = "",
  confirmLabel = "保存",
  maxLength = 64,
}: NameDialogProps) {
  const [value, setValue] = useState(initialValue);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  // 每次重新打开都回到调用方给的初始值，并清掉上一次的错误。
  // 用渲染期调整状态，避免 effect 里同步 setState 触发级联渲染。
  const [seed, setSeed] = useState({ open, initialValue });
  if (open !== seed.open || (open && initialValue !== seed.initialValue)) {
    setSeed({ open, initialValue });
    if (open) {
      setValue(initialValue);
      setBusy(false);
      setError("");
    }
  }

  const close = () => {
    if (busy) return;
    setValue("");
    setError("");
    onClose();
  };

  const submit = async () => {
    const next = value.trim();
    if (!next || busy) return;
    setBusy(true);
    setError("");
    try {
      await onSubmit(next);
      setValue("");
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
                value={value}
                maxLength={maxLength}
                aria-label={inputLabel ?? ariaLabel}
                aria-required
                autoComplete="off"
                spellCheck={false}
                disabled={busy}
                placeholder={placeholder}
                className="app-name-dialog-input"
                onChange={(event) => setValue(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    void submit();
                  }
                }}
              />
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
                isDisabled={busy || !value.trim()}
              >
                {busy ? "保存中…" : confirmLabel}
              </Button>
            </Modal.Footer>
          </Modal.Dialog>
        </Modal.Container>
      </Modal.Backdrop>
    </Modal>
  );
}
