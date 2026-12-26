import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";

// 本地开发：/v1 转给模拟服务器（pnpm mock，默认 4020）。上线时用 VITE_API_BASE_URL 指向平台的 API。
const mockTarget = process.env.MOCK_API_URL ?? "http://localhost:4020";

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: "autoUpdate",
      injectRegister: "auto",
      includeAssets: ["favicon.svg"],
      manifest: {
        name: "Check-in",
        short_name: "Check-in",
        description: "Online check-in",
        theme_color: "#1f2937",
        background_color: "#ffffff",
        display: "standalone",
        start_url: "/",
        icons: [
          { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
          { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
        ],
      },
      workbox: {
        // 只预缓存首屏（HTML、入口 JS 和 CSS、图标）。活体组件的分块（约 1 MB）按需从网络取，不让每个人都下载。
        // 接口响应、证件照片、上传地址一律不缓存。
        globPatterns: ["index.html", "assets/index-*.{js,css}", "*.{svg,png}"],
        navigateFallback: "/index.html",
        navigateFallbackDenylist: [/^\/v1\//, /^\/mock-upload\//],
        runtimeCaching: [],
      },
    }),
  ],
  build: {
    // 活体组件（TensorFlow + Rekognition 流式客户端）一个分块约 1 MB，按需加载；首屏另有 scripts/check-bundle.mjs 把关
    chunkSizeWarningLimit: 1100,
  },
  server: {
    port: 5174,
    proxy: {
      "/v1": { target: mockTarget, changeOrigin: true },
      "/mock-upload": { target: mockTarget, changeOrigin: true },
    },
  },
  preview: {
    port: 5174,
    proxy: {
      "/v1": { target: mockTarget, changeOrigin: true },
      "/mock-upload": { target: mockTarget, changeOrigin: true },
    },
  },
  test: {
    environment: "jsdom",
    include: ["src/**/*.test.{ts,tsx}", "mock/**/*.test.{ts,mjs}", "scripts/**/*.test.ts"],
  },
});
