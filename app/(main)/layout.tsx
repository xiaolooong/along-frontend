import type { ReactNode } from "react";
import AppShell from "@/components/layout/AppShell";

/**
 * 带顶栏的业务页面都走这个布局。
 * 路由分组不影响 URL：这里面的 page.tsx 仍是 /，map/page.tsx 是 /map。
 */
export default function MainLayout({ children }: { children: ReactNode }) {
  return <AppShell>{children}</AppShell>;
}
