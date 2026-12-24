import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";

// 第三方许可页（T20 P5）：部署时放的清单 /third-party-licenses.txt；本地没有 → 说读不出
const d: Record<string, string> = JSON.parse(readFileSync(new URL("../src/i18n/ja.json", import.meta.url), "utf8"));
test.use({ locale: "ja-JP" });
const MD = [
  "# Third-party licenses (facesec-web abc1234)",
  "",
  "## Packages",
  "",
  "- @x/scoped@1.0.0 — Apache-2.0 — text [L1] — notice [N1]",
  "- a@2.0.0 — MIT — text [L2]",
  "",
  "## License texts",
  "",
  "### [L1] — 1 package: @x/scoped@1.0.0",
  "",
  "```",
  "Apache License",
  "```",
  "",
  "### [L2] — 1 package: a@2.0.0",
  "",
  "```",
  "MIT License text here",
  "```",
  "",
  "## Notices",
  "",
  "### [N1] — @x/scoped@1.0.0",
  "",
  "```",
  "Copyright Example",
  "```",
].join("\n");

test("房东首页最下面 → ライセンス：每个包一行，点开看原文和 NOTICE", async ({ page, request }) => {
  await request.post("http://localhost:4020/__reset");
  await page.route("**/third-party-licenses.txt", (r) => r.fulfill({ status: 200, contentType: "text/plain", body: MD }));
  await page.goto("/t/demo");
  await page.getByRole("link", { name: d["licenses.title"] }).click();
  const lic = page.getByTestId("licenses");
  await expect(lic.getByRole("heading", { level: 1 })).toHaveText(d["licenses.title"]!);
  await expect(lic.locator("li")).toHaveCount(2);
  await expect(lic.getByText("MIT License text here")).toHaveCount(0);
  await lic.locator("summary").filter({ hasText: "a" }).last().click();
  await expect(lic.getByText("MIT License text here")).toBeVisible();
  await lic.locator("summary").filter({ hasText: "@x/scoped" }).click();
  await expect(lic.getByText("Copyright Example")).toBeVisible();
  // 一次只开一个
  await expect(lic.getByText("MIT License text here")).toHaveCount(0);
});

test("清单没有（本地开发服务器回 index.html）→ 说读不出，不报错", async ({ page }) => {
  await page.goto("/licenses");
  await expect(page.getByText(d["licenses.unavailable"]!)).toBeVisible();
});

test("物件页（不带房间）最下面有ライセンス；带房间的登记页上没有", async ({ page, request }) => {
  await request.post("http://localhost:4020/__reset");
  await page.goto("/p/demo");
  await expect(page.getByRole("link", { name: d["licenses.title"] })).toBeVisible();
  await page.goto("/p/demo?room=101");
  await expect(page.getByRole("link", { name: d["licenses.title"] })).toHaveCount(0);
});
