import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = {
  title: "热力图",
};

export default function HeatmapLayout({ children }: { children: ReactNode }) {
  return children;
}
