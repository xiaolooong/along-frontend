"use client";

import MapHeader from "@/components/map/MapHeader";
import AmapMap from "@/components/map/AmapMap";

export default function MapPage() {
  return (
    <div className="flex h-screen flex-col overflow-hidden bg-neutral-50">
      <MapHeader />

      <div className="relative flex-1 overflow-hidden">
        {/* 高德地图底图（JS API 2.0），GCJ-02 坐标；缩放等控件由 SDK 内置 */}
        <AmapMap />
      </div>
    </div>
  );
}
