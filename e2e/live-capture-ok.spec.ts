import { expect, test } from "@playwright/test";
import { d, fake, toPassportStep } from "./live-helpers";

// 拍得好：对准、拿稳就自动拍，识别过了直接到确认字段（ISSUE-20261210-1520）
test.use(fake("doc-ok.mjpeg"));

test("实时取景：自动拍 → 确认字段", async ({ page }) => {
  await toPassportStep(page);
  await page.screenshot({ path: "test-results/screens/ja-live-capture.png", fullPage: true });
  await expect(page.getByRole("heading", { name: d["guest.fields.title"] })).toBeVisible({ timeout: 20_000 });
});
