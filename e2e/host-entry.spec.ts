import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";

const dict = (l: string): Record<string, string> => JSON.parse(readFileSync(new URL(`../src/i18n/${l}.json`, import.meta.url), "utf8"));
const TOKEN = "demo-host-entry-token-0001";

test.beforeEach(async ({ request }) => {
  await request.post("http://localhost:4020/__reset");
});

for (const [lang, locale] of [
  ["ja", "ja-JP"],
  ["en", "en-US"],
  ["zh", "zh-CN"],
] as const) {
  test.describe(`房东录入预约（${lang}）`, () => {
    test.use({ locale });
    const d = dict(lang);

    test("录入 → 回执 → 列表 → 住客用房间链接对上 → 取消另一条", async ({ page, browser }) => {
      await page.goto(`/host-entry/${TOKEN}`);
      await expect(page.getByRole("heading", { name: d["hostEntry.title"] })).toBeVisible();
      await expect(page.getByText(d["hostEntry.list.empty"]!)).toBeVisible();

      // 必填检查：没选物件、没填手机号或姓名
      await page.getByRole("button", { name: d["hostEntry.submit"] }).click();
      await expect(page.getByText(d["hostEntry.identity.required"]!).first()).toBeVisible();

      await page.getByLabel(d["hostEntry.property"]!).selectOption("01");
      await page.getByLabel(d["hostEntry.room"]!).selectOption({ label: "102 号室 (102)" });
      await page.getByLabel(d["hostEntry.phoneLast4"]!).fill("2468");
      await page.getByLabel(d["hostEntry.guestCount"]!).fill("2");
      await page.screenshot({ path: `test-results/screens/${lang}-host-entry-form.png`, fullPage: true });
      await page.getByRole("button", { name: d["hostEntry.submit"] }).click();
      await expect(page.getByText(d["hostEntry.created"]!)).toBeVisible();
      await expect(page.locator(".entry-list li")).toHaveCount(1);
      await expect(page.locator(".entry-list")).toContainText("****2468");

      // 住客用 102 的房间链接、手机号后 4 位对上这条
      const ctx = await browser.newContext({ locale, baseURL: "http://localhost:5174" });
      const guest = await ctx.newPage();
      await guest.goto("/p/demo?room=102");
      await guest.getByLabel(d["guest.match.phoneLast4"]!, { exact: true }).fill("2468");
      await guest.getByRole("button", { name: d["guest.match.submit"] }).click();
      await expect(guest.getByRole("heading", { name: d["guest.setup.title"] })).toBeVisible();
      await ctx.close();

      // 再录一条（代表者姓名），然后取消它
      await page.getByLabel(d["hostEntry.leadGuestName"]!).fill("Sample Hanako");
      await page.getByRole("button", { name: d["hostEntry.submit"] }).click();
      await expect(page.locator(".entry-list li")).toHaveCount(2);
      const row = page.locator(".entry-list li", { hasText: "Sample Hanako" });
      await row.getByRole("button", { name: d["hostEntry.cancel"], exact: true }).click();
      await row.getByRole("button", { name: d["hostEntry.cancel.yes"] }).click();
      await expect(row).toContainText(d["hostEntry.status.CANCELLED"]!);
      await page.screenshot({ path: `test-results/screens/${lang}-host-entry-list.png`, fullPage: true });
    });
  });
}

test("无效的录入链接", async ({ page }) => {
  await page.goto("/host-entry/not-a-valid-token-000000");
  await expect(page.getByRole("alert")).toContainText(/無効|no longer valid|已失效/);
});
