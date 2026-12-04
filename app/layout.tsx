import type { Metadata } from "next";
import { ToastHost } from "@/components/ui/ToastHost";
import "./globals.css";

export const metadata: Metadata = {
  title: "地图",
  description: "",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="zh-CN" className="h-full">
      <body className="min-h-full antialiased">
        {children}
        {/* 全站提示只在 layout 挂一份；lib/request.ts 通过事件总线往里推 */}
        <ToastHost />
      </body>
    </html>
  );
}
