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
 * 现在只有名称；Body 是一列字段容器，后面加说明、显隐、默认视野等参数时
 * 直接往下加字段即可，不用再改触发流程。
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
          <Modal.Dialog className="app-space-dialog">
            <Modal.Header className="app-space-dialog-head">
              <Modal.Heading className="app-space-dialog-title">
                新建地图空间
              </Modal.Heading>
            </Modal.Header>

            <Modal.Body className="app-space-dialog-body">
              <label className="app-space-field">
                <span className="app-space-field-label">
                  空间名称
                  <span className="app-space-field-required" aria-hidden>
                    *
                  </span>
                </span>
                <Input
                  autoFocus
                  value={name}
                  maxLength={64}
                  className="app-space-dialog-input"
                  onChange={(event) => setName(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      event.preventDefault();
                      submit();
                    }
                  }}
                />
              </label>
            </Modal.Body>

            <Modal.Footer className="app-space-dialog-foot">
              <Button variant="ghost" size="lg" onPress={close}>
                取消
              </Button>
              <Button
                variant="primary"
                size="lg"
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
