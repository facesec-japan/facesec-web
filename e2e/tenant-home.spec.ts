import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";

const d = JSON.parse(readFileSync(new URL("../src/i18n/ja.json", import.meta.url), "utf8")) as Record<string, string>;
test.use({ locale: "ja-JP" });

test.beforeEach(async ({ request }) => {
  await request.post("http://localhost:4020/__reset");
});

test("房东首页 /t/{租户}：名称、介绍、全部物件（链接只用路径）、Airbnb、运营者信息；平台公开面上没有「管理者ログイン」", async ({ page }) => {
  await page.goto("/t/demo");
  const home = page.getByTestId("tenant-home");
  await expect(home.getByRole("heading", { level: 1, name: "DEMO STAY" })).toBeVisible();
  await expect(home.getByText("浅草・上野で一棟貸しの宿")).toBeVisible();
  // 给住客的欢迎语不在房东首页出；没照片的物件是房子图标（T20 验收）
  await expect(home.getByText("ようこそ。到着前に")).toHaveCount(0);
  await expect(home.locator(".property-noimg svg").first()).toBeVisible();
  await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
  const first = home.getByRole("link", { name: "デモハウス浅草" });
  await expect(first).toHaveAttribute("href", "/p/demo");
  await expect(home.getByRole("link", { name: d["portal.airbnb"] })).toHaveAttribute("rel", "noopener noreferrer");
  await expect(page.getByTestId("operator")).toContainText("東京都台東区浅草");
  // 1.41.0：运营者每行有名目
  await expect(page.getByTestId("operator").getByText(d["portal.operator.representative"]!)).toBeVisible();
  // 有了结构化的运营者，旧的自由文字不再出
  await expect(page.getByTestId("operator")).not.toContainText("届出番号 M000000000");
  // 页脚的电话 44 高
  const help = page.locator(".help-phone a");
  if (await help.count()) expect((await help.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await expect(page.getByRole("link", { name: d["portal.managementLogin"] })).toHaveCount(0);
  await expect(page.getByText("Tech service by FaceSec")).toBeVisible();
  await page.screenshot({ path: "test-results/screens/ja-tenant-home.png", fullPage: true });
  await first.click();
  await expect(page).toHaveURL(/\/p\/demo$/);
  // 房东首页 → 物件页（P2）：先看介绍，再按「宿泊者登録はこちら」
  await expect(page.getByRole("button", { name: d["guest.portal.register"] })).toBeVisible();
});

test("没有这个租户 → 页面不存在", async ({ page }) => {
  await page.goto("/t/no-such-tenant");
  await expect(page.getByText(d["common.notFound"]!)).toBeVisible();
});

test("首页 /：/public/site 回 404 或 platform → 当平台公开面（/t/… 上也不出「管理者ログイン」）；房东域名（kind=tenant）→ 房东首页 + 「管理者ログイン」", async ({ page, request }) => {
  await page.goto("/");
  await expect(page.getByText(d["common.notFound"]!)).toBeVisible();
  await request.post("http://localhost:4020/__site", { data: { kind: "platform" } });
  await page.goto("/t/demo");
  await expect(page.getByTestId("tenant-home").getByRole("heading", { level: 1, name: "DEMO STAY" })).toBeVisible();
  await expect(page.getByRole("link", { name: d["portal.managementLogin"] })).toHaveCount(0);
  await request.post("http://localhost:4020/__site", { data: { kind: "tenant" } });
  await page.goto("/");
  await expect(page.getByTestId("tenant-home").getByRole("heading", { level: 1, name: "DEMO STAY" })).toBeVisible();
  await expect(page.getByRole("link", { name: d["portal.managementLogin"] })).toHaveAttribute("href", "https://host.example.com/");
});
