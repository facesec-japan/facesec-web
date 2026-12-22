import { expect, test } from "@playwright/test";
import { d, fake, toPassportStep } from "./live-helpers";

// 离太近（比框大、出框）：提示离远一点（ISSUE-20261222-1619）
test.use(fake("doc-near.mjpeg"));

test("离太近：提示离远一点", async ({ page }) => {
  await toPassportStep(page);
  await expect(page.getByTestId("live-hint")).toHaveText(d["guest.capture.hint.farther"]!, { timeout: 10_000 });
});
