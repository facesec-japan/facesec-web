import { expect, test } from "@playwright/test";
import { d, fake, toPassportStep } from "./live-helpers";

// 拿在手里：斜着、背景杂、拇指压在边上、手抖 → 也能自动拍（ISSUE-20261222-1619）。
// 假摄像头喂的都是虚构 UTOPIA 样例合成的画面（scripts/make-capture-fixtures.py，不用真证件）。
test.use(fake("doc-handheld.mjpeg"));

test("手持：自动拍 → 确认字段；下面有护照的拿法示意", async ({ page }) => {
  await toPassportStep(page);
  await expect(page.getByTestId("hold-guide")).toContainText(d["guest.capture.hold.passport"]!);
  await page.screenshot({ path: "test-results/screens/ja-live-capture-handheld.png", fullPage: true });
  await expect(page.getByRole("heading", { name: d["guest.fields.title"] })).toBeVisible({ timeout: 20_000 });
});
