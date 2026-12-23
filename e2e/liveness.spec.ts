import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";

// 真的活体组件（Amplify）：按需加载、显示日语、连不上 AWS 时回到我们的错误提示并能重来。
// Cognito 身份池和 Rekognition 的请求拦掉（换不到凭证 → 组件报错）。组件的模型和 wasm 从 AWS 的 CDN 取，
// 取得到就能看到开始画面；取不到组件直接报错。两种都要回到我们的开始画面并显示原因。摄像头用 Chrome 的假设备。
const d: Record<string, string> = JSON.parse(readFileSync(new URL("../src/i18n/ja.json", import.meta.url), "utf8"));
const lv: Record<string, string> = JSON.parse(readFileSync(new URL("../src/i18n/liveness/ja.json", import.meta.url), "utf8"));
const DOC = new URL("./fixtures/sample-document.jpg", import.meta.url).pathname;

test.use({
  locale: "ja-JP",
  permissions: ["camera"],
  launchOptions: { args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] },
});

test.beforeEach(async ({ request, page }) => {
  await request.post("http://localhost:4020/__reset");
  await page.route(/cognito-identity|rekognition\.|streaming-rekognition/, (route) => route.abort());
});

test("真活体组件：按需加载、日语、出错回到开始", async ({ page }) => {
  const chunks: string[] = [];
  page.on("request", (r) => {
    if (r.url().includes("AmplifyLiveness")) chunks.push(r.url());
  });
  await page.goto("/p/demo?room=101");
  await page.getByLabel(d["guest.match.phoneLast4"]!, { exact: true }).fill("1234");
  await page.getByRole("button", { name: d["guest.match.submit"] }).click();
  await page.getByLabel(d["guest.setup.guestCount"]!).selectOption("1");
  await page.getByLabel(d["guest.setup.consent.agree"]!).check();
  await page.getByRole("button", { name: d["guest.setup.submitAgree"] }).click();
  await page.getByRole("button", { name: d["guest.list.start"] }).click();
  await page.getByRole("button", { name: d["guest.residency.no"] }).click();
  // 有（假的）摄像头时先出实时取景；这里测活体，证件走“选照片”
  await page.getByRole("button", { name: d["guest.capture.useFile"] }).click();
  await page.getByTestId("doc-input").setInputFiles(DOC);
  await page.getByRole("button", { name: d["guest.doc.use"] }).click();
  await page.getByLabel(d["guest.fields.fullName"]!).fill("SAMPLE REAL GUEST");
  await page.getByRole("button", { name: d["guest.fields.submit"] }).click();

  expect(chunks).toHaveLength(0); // 到自拍之前不下载活体组件
  await page.getByRole("button", { name: d["guest.selfie.start"] }).click();
  const begin = page.getByRole("button", { name: lv["startScreenBeginCheckText"] });
  const alert = page.getByRole("alert");
  await expect(begin.or(alert)).toBeVisible({ timeout: 30_000 });
  expect(chunks.length).toBeGreaterThan(0);
  if (await begin.isVisible()) {
    // Amplify 的开始画面（日语）
    await page.screenshot({ path: "test-results/screens/ja-liveness-start.png", fullPage: true });
    await begin.click();
  }
  // 连不上 AWS → 组件报错 → 回到我们的开始画面，显示原因，可以再来
  await expect(alert).toBeVisible({ timeout: 30_000 });
  // 活体组件的 Amplify 样式不能改掉本页的字体
  const font = await page.locator(".frame").evaluate((el) => getComputedStyle(el).fontFamily);
  expect(font).toContain("Hiragino Sans");
  await expect(page.getByRole("button", { name: d["guest.selfie.start"] })).toBeVisible();
  await page.screenshot({ path: "test-results/screens/ja-liveness-error.png", fullPage: true });
});
