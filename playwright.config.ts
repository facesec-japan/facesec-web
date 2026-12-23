import { defineConfig } from "@playwright/test";

// 对着模拟服务器跑住客页和房东录入页（日、英、中）。模拟服务器有状态，所以一个一个跑，每个用例开头重置。
// 浏览器用本机装的 Chrome（channel: chrome），不另外下载。
export default defineConfig({
  testDir: "e2e",
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    baseURL: "http://localhost:5174",
    channel: "chrome",
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  webServer: [
    { command: "node mock/server.mjs", url: "http://localhost:4020/v1/public/p/demo", reuseExistingServer: !process.env.CI },
    {
      command: "pnpm exec vite build && pnpm exec vite preview --strictPort",
      url: "http://localhost:5174/",
      env: { VITE_MOCK_LIVENESS: "1", VITE_GUEST_OTP: "1", VITE_TENANT_PORTAL: "1" },
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    },
  ],
});
