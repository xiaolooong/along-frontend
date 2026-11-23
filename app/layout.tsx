import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "地图",
  description: "",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="zh-CN" className="h-full">
      <body className="min-h-full bg-white text-neutral-900 antialiased">{children}</body>
    </html>
  );
}
