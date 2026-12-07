import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "首页",
};

/**
 * 首页。
 *
 * 地图原先和首页挤在同一个路由里靠 state 切换，现在拆成 /map 独立路由，
 * 这里只留落地页；内容等真实需求来了再填。
 */
export default function HomePage() {
  return <main className="app-welcome" />;
}
