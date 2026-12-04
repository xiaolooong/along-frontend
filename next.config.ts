import type { NextConfig } from "next";

/**
 * 后端地址只在 Next 服务端被访问，浏览器发的是同源 /api/*，由这里转发过去。
 * 好处：Spring Boot 不用开 CORS，后端端口也不出现在前端代码里。
 * 换机器部署时用环境变量 API_PROXY_TARGET 覆盖，不需要改代码。
 */
const API_PROXY_TARGET = process.env.API_PROXY_TARGET ?? "http://127.0.0.1:4399";

const nextConfig: NextConfig = {
  // 允许通过 Tailscale / 局域网 IP 访问 dev server 时建立 HMR WebSocket，
  // 否则 Next 16 会以「跨域 dev 资源」为由拦掉 /_next/hmr。
  allowedDevOrigins: ["100.87.150.108", "192.168.1.4", "100.104.20.79"],
  async rewrites() {
    return [
      // 只代理 /api；/_next、静态资源仍由 Next 自己处理
      { source: "/api/:path*", destination: `${API_PROXY_TARGET}/api/:path*` },
    ];
  },
};

export default nextConfig;
