import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // 允许通过 Tailscale IP 访问 dev server 时建立 HMR WebSocket，
  // 否则热更新连不上、浏览器一直跑旧代码。
  allowedDevOrigins: ["100.104.20.79"],
};

export default nextConfig;
