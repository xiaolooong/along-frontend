import type { Metadata } from "next";
import { AppToastProvider } from "@/components/ui/AppToastProvider";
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
        {/* HeroUI Toast 只在 layout 挂一份；业务通过 lib/toast.ts 的 showMessage 推送 */}
        <AppToastProvider />
      </body>
    </html>
  );
}
