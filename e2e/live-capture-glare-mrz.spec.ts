import { expect, test } from "@playwright/test";
import { d, fake, toPassportStep } from "./live-helpers";

// MRZ 上反光：说是下面两行；开发者模式 capdebug=1（ISSUE-20261222-1619）
test.use(fake("doc-glare-mrz.mjpeg"));

test("MRZ 上反光：说是下面两行", async ({ page }) => {
  await toPassportStep(page);
  await expect(page.getByTestId("live-hint")).toHaveText(d["guest.capture.hint.glare.mrz"]!, { timeout: 10_000 });
});

test("开发者模式（capdebug=1）：画出证件边框、显示度量、能复制成 CSV（只有数字）", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.addInitScript(() => {
    if (!location.search.includes("capdebug")) history.replaceState(null, "", location.pathname + (location.search ? location.search + "&" : "?") + "capdebug=1");
  });
  await toPassportStep(page);
  await expect(page.getByTestId("cap-debug-overlay")).toBeVisible({ timeout: 10_000 });
  await expect(page.getByTestId("cap-debug-metrics")).toContainText("hint=glare/mrz");
  await page.getByTestId("cap-debug").getByRole("combobox").selectOption("反射");
  await page.waitForTimeout(600);
  await page.getByTestId("cap-debug").getByRole("button", { name: /コピー/ }).click();
  const text = await page.evaluate(() => navigator.clipboard.readText());
  const lines = text.trim().split("\n");
  expect(lines[0]).toMatch(/^t,scene,hint,zone,sides,size/);
  expect(lines.some((l) => l.includes(",反射,glare,mrz,"))).toBe(true);
  // 只有数字和标签（没有图片、data URL）
  expect(text).not.toMatch(/data:|base64/);
  await page.screenshot({ path: "test-results/screens/ja-live-capture-debug.png", fullPage: true });
});
