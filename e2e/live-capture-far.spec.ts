import { expect, test } from "@playwright/test";
import { d, fake, toPassportStep } from "./live-helpers";

// 离太远：提示靠近，不自动拍（ISSUE-20261222-1619）
test.use(fake("doc-far.mjpeg"));

test("离太远：提示靠近，不自动拍", async ({ page }) => {
  await toPassportStep(page);
  await expect(page.getByTestId("live-hint")).toHaveText(d["guest.capture.hint.closer"]!, { timeout: 10_000 });
  await page.waitForTimeout(1500);
  await expect(page.getByRole("heading", { name: d["guest.fields.title"] })).toHaveCount(0);
});
