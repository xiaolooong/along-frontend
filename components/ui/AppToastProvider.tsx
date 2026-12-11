"use client";

import { Toast } from "@heroui/react/toast";

/**
 * HeroUI Toast 的全站挂载点：只在 app/layout 放一份。
 * 业务代码统一走 lib/toast.ts 的 showMessage，不直接散落调用 toast。
 */
export function AppToastProvider() {
  return (
    <Toast.Provider
      className="app-toast-region"
      placement="top"
      width="min(92vw, 420px)"
      gap={8}
      maxVisibleToasts={3}
    />
  );
}

export default AppToastProvider;
