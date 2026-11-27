import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // 允许通过 Tailscale / 局域网 IP 访问 dev server 时建立 HMR WebSocket，
  // 否则 Next 16 会以「跨域 dev 资源」为由拦掉 /_next/hmr。
  allowedDevOrigins: ["100.87.150.108", "192.168.1.4", "100.104.20.79"],
};

export default nextConfig;
