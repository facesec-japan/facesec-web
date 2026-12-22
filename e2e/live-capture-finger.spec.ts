import { expect, test } from "@playwright/test";
import { d, fake, toPassportStep } from "./live-helpers";

// 拇指从下边伸进来盖住 MRZ：提示手指别挡，不自动拍（ISSUE-20261222-1619）
test.use(fake("doc-finger-mrz.mjpeg"));

test("拇指盖住 MRZ：提示手指别挡，不自动拍", async ({ page }) => {
  await toPassportStep(page);
  await expect(page.getByTestId("live-hint")).toHaveText(d["guest.capture.hint.occluded"]!, { timeout: 10_000 });
  await page.waitForTimeout(1500);
  await expect(page.getByRole("heading", { name: d["guest.fields.title"] })).toHaveCount(0);
});
