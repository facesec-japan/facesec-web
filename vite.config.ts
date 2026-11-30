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
        // 只缓存页面本身（HTML、JS、CSS、字体、图标）。接口响应、证件照片、上传地址一律不缓存。
        globPatterns: ["**/*.{js,css,html,svg,png,woff2}"],
        navigateFallback: "/index.html",
        navigateFallbackDenylist: [/^\/v1\//, /^\/mock-upload\//],
        runtimeCaching: [],
      },
    }),
  ],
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
    include: ["src/**/*.test.{ts,tsx}", "mock/**/*.test.{ts,mjs}"],
  },
});
