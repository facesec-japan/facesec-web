import { expect, test } from "@playwright/test";
import { d, fake, toPassportStep } from "./live-helpers";

// 拍得好：对准、拿稳就自动拍，识别过了直接到确认字段（ISSUE-20261210-1520）
test.use(fake("doc-ok.mjpeg"));

test("实时取景：自动拍 → 确认字段；框上面一直写着会自动拍（ISSUE-1521）", async ({ page }) => {
  await toPassportStep(page);
  await expect(page.getByTestId("live-lead")).toHaveText(d["guest.capture.lead.auto"]!);
  await page.screenshot({ path: "test-results/screens/ja-live-capture.png", fullPage: true });
  await expect(page.getByRole("heading", { name: d["guest.fields.title"] })).toBeVisible({ timeout: 20_000 });
});

test("实时取景：轻微问题（反光）之后不再自动拍，出快门；按了再拍 → 确认字段", async ({ page }) => {
  let analyzes = 0;
  page.on("request", (r) => {
    if (r.method() === "POST" && /\/documents\/[\w-]+\/analyze$/.test(r.url())) analyzes += 1;
  });
  await toPassportStep(page, "retake");
  await expect(page.getByTestId("live-hint")).toHaveText(d["guest.doc.issue.GLARE"]!, { timeout: 20_000 });
  const shutter = page.getByRole("button", { name: d["guest.capture.shutter"] });
  await expect(shutter).toBeVisible();
  // 快门出来以后，框上面那一行换成「押してください」（ISSUE-1521）
  await expect(page.getByTestId("live-lead")).toHaveText(d["guest.capture.lead.manual"]!);
  // 画面一直合格，也不再自动拍
  await page.waitForTimeout(3000);
  expect(analyzes).toBe(1);
  await expect(page.getByRole("heading", { name: d["guest.fields.title"] })).toHaveCount(0);
  await shutter.click();
  await expect(page.getByRole("heading", { name: d["guest.fields.title"] })).toBeVisible({ timeout: 20_000 });
  expect(analyzes).toBe(2);
});

test("开发者模式（capdebug=1）：合格也不自动拍、一开始就有快门，记录一直攒；勾「自動撮影」才拍（ISSUE-20261222-1619）", async ({ page }) => {
  await page.addInitScript(() => {
    if (!location.search.includes("capdebug")) history.replaceState(null, "", location.pathname + (location.search ? location.search + "&" : "?") + "capdebug=1");
  });
  await toPassportStep(page);
  await expect(page.getByTestId("cap-debug-metrics")).toContainText("hint=ok", { timeout: 10_000 });
  await expect(page.getByRole("button", { name: d["guest.capture.shutter"] })).toBeVisible();
  await page.waitForTimeout(2000);
  await expect(page.getByRole("heading", { name: d["guest.fields.title"] })).toHaveCount(0);
  await expect(page.getByTestId("cap-debug").getByRole("button", { name: /コピー（\d{2,}）/ })).toBeVisible();
  await page.getByTestId("cap-debug").getByRole("checkbox").check();
  await expect(page.getByRole("heading", { name: d["guest.fields.title"] })).toBeVisible({ timeout: 20_000 });
});

test("矮屏（iPhone Chrome 上下工具栏都在，390×600）：开发者模式一开始的快门不用滑就看得到（ISSUE-1619 老板真机）", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 600 });
  await page.addInitScript(() => {
    if (!location.search.includes("capdebug")) history.replaceState(null, "", location.pathname + (location.search ? location.search + "&" : "?") + "capdebug=1");
  });
  await toPassportStep(page);
  const shutter = page.getByRole("button", { name: d["guest.capture.shutter"] });
  await expect(shutter).toBeVisible({ timeout: 10_000 });
  await expect(shutter).toBeInViewport();
  const box = await page.getByTestId("live-capture").boundingBox();
  expect(box!.height).toBeGreaterThanOrEqual(220);
});

