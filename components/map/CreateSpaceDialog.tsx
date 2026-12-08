"use client";

import NameDialog from "@/components/ui/NameDialog";

type CreateSpaceDialogProps = {
  open: boolean;
  onClose: () => void;
  onCreate: (name: string) => void;
};

/** 新建地图空间：复用单字段命名弹窗 */
export default function CreateSpaceDialog({
  open,
  onClose,
  onCreate,
}: CreateSpaceDialogProps) {
  return (
    <NameDialog
      open={open}
      onClose={onClose}
      onSubmit={onCreate}
      placeholder="请输入空间名称"
      ariaLabel="新建地图空间"
      inputLabel="空间名称"
      confirmLabel="创建"
      maxLength={64}
    />
  );
}
