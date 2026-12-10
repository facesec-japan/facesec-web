import { expect, test } from "@playwright/test";
import { d, fake, toPassportStep } from "./live-helpers";

// 人像区反光：只提示、不自动拍；可以改用选照片（ISSUE-20261210-1520）
test.use(fake("doc-glare.mjpeg"));

test("实时取景：反光只提示、不自动拍", async ({ page }) => {
  await toPassportStep(page);
  await expect(page.getByTestId("live-hint")).toHaveText(d["guest.capture.hint.glare"]!, { timeout: 10_000 });
  await page.waitForTimeout(2000);
  await expect(page.getByRole("heading", { name: d["guest.fields.title"] })).toHaveCount(0);
  await page.screenshot({ path: "test-results/screens/ja-live-capture-glare.png", fullPage: true });
  await page.getByRole("button", { name: d["guest.capture.useFile"] }).click();
  await expect(page.getByTestId("doc-input")).toBeAttached();
});
