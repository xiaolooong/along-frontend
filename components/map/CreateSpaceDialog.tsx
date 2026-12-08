"use client";

import { useState } from "react";
import { Button } from "@heroui/react/button";
import { Input } from "@heroui/react/input";
import { Modal } from "@heroui/react/modal";

type CreateSpaceDialogProps = {
  open: boolean;
  onClose: () => void;
  onCreate: (name: string) => void;
};

/**
 * 新建地图空间。
 *
 * 单字段快捷弹窗：不设标题和 label，输入框即主体，名称提示放在占位符里。
 * 后面加说明、显隐、默认视野等参数时，直接在 Body 里往下加字段。
 */
export default function CreateSpaceDialog({
  open,
  onClose,
  onCreate,
}: CreateSpaceDialogProps) {
  const [name, setName] = useState("");

  const close = () => {
    setName("");
    onClose();
  };

  const submit = () => {
    const value = name.trim();
    if (!value) return;
    onCreate(value);
    close();
  };

  return (
    <Modal isOpen={open} onOpenChange={(next) => !next && close()}>
      <Modal.Backdrop className="app-space-modal-backdrop">
        <Modal.Container className="app-space-modal-container">
          <Modal.Dialog
            className="app-space-dialog"
            aria-label="新建地图空间"
          >
            <Modal.Body className="app-space-dialog-body">
              <Input
                autoFocus
                value={name}
                maxLength={64}
                aria-label="空间名称"
                aria-required
                autoComplete="off"
                spellCheck={false}
                placeholder="请输入空间名称"
                className="app-space-dialog-input"
                onChange={(event) => setName(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    submit();
                  }
                }}
              />
            </Modal.Body>

            <Modal.Footer className="app-space-dialog-foot">
              <Button variant="ghost" onPress={close}>
                取消
              </Button>
              <Button
                variant="primary"
                onPress={submit}
                isDisabled={!name.trim()}
              >
                创建
              </Button>
            </Modal.Footer>
          </Modal.Dialog>
        </Modal.Container>
      </Modal.Backdrop>
    </Modal>
  );
}
