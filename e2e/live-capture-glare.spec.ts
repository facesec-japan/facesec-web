import { expect, test } from "@playwright/test";
import { d, fake, toPassportStep } from "./live-helpers";

// 人像区反光：只提示（说是人像那块）、不自动拍；可以改用选照片（ISSUE-20261210-1520、1619）
test.use(fake("doc-glare.mjpeg"));

test("实时取景：反光只提示、不自动拍", async ({ page }) => {
  await toPassportStep(page);
  await expect(page.getByTestId("live-hint")).toHaveText(d["guest.capture.hint.glare.portrait"]!, { timeout: 10_000 });
  await page.waitForTimeout(2000);
  await expect(page.getByRole("heading", { name: d["guest.fields.title"] })).toHaveCount(0);
  await page.screenshot({ path: "test-results/screens/ja-live-capture-glare.png", fullPage: true });
  await page.getByRole("button", { name: d["guest.capture.useFile"] }).click();
  await expect(page.getByTestId("doc-input")).toBeAttached();
});

test("实时取景：切到后台关相机，回来再开", async ({ page }) => {
  await toPassportStep(page);
  await expect(page.getByTestId("live-hint")).toHaveText(d["guest.capture.hint.glare.portrait"]!, { timeout: 10_000 });
  const live = () => page.evaluate(() => (document.querySelector(".live-box video") as HTMLVideoElement).srcObject !== null);
  const setHidden = (hidden: boolean) =>
    page.evaluate((h) => {
      Object.defineProperty(document, "hidden", { configurable: true, get: () => h });
      Object.defineProperty(document, "visibilityState", { configurable: true, get: () => (h ? "hidden" : "visible") });
      document.dispatchEvent(new Event("visibilitychange"));
    }, hidden);
  expect(await live()).toBe(true);
  await setHidden(true);
  expect(await live()).toBe(false);
  await setHidden(false);
  await expect.poll(live).toBe(true);
  await expect(page.getByTestId("live-hint")).toHaveText(d["guest.capture.hint.glare.portrait"]!, { timeout: 10_000 });
});
