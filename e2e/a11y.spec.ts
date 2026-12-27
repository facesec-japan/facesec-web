import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { axe } from "./axe";

// 读屏、只用键盘的人也能用（T20 第十五次只看了键盘和栏的名字）：主要的几屏用 axe 查一遍，查出来的都要修
const dict = (l: string): Record<string, string> => JSON.parse(readFileSync(new URL(`../src/i18n/${l}.json`, import.meta.url), "utf8"));
const DOC = new URL("./fixtures/sample-document.jpg", import.meta.url).pathname;
const MOCK = "http://localhost:4020";

const found: Record<string, string[]> = {};
async function check(page: Page, name: string, exclude?: string[]) {
  found[name] = await axe(page, { exclude });
}
const allClean = () => Object.fromEntries(Object.keys(found).map((k) => [k, []]));

test.beforeEach(async ({ request }) => {
  await request.post(`${MOCK}/__reset`);
});

for (const [lang, locale] of [
  ["ja", "ja-JP"],
  ["en", "en-US"],
  ["zh", "zh-CN"],
] as const) {
  test.describe(lang, () => {
    test.use({ locale });
    const d = dict(lang);

    test(`住客页（${lang}）：门户、对上预约、同意、一览、证件、确认、自拍、刷脸同意、完成（含 G14）、大图`, async ({ page, request }) => {
      for (const k of Object.keys(found)) delete found[k];
      test.setTimeout(90_000);
      await page.goto("/p/demo");
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await check(page, "门户（没带房间）");

      await page.goto("/p/demo?room=101");
      await expect(page.getByTestId("album")).toBeVisible();
      await check(page, "对上预约＋相册");
      await page.getByTestId("album").getByRole("button").first().click();
      await expect(page.getByTestId("viewer")).toBeVisible();
      await check(page, "大图");
      await page.keyboard.press("Escape");

      await page.getByLabel(d["guest.match.phoneLast4"]!, { exact: true }).fill("1234");
      await page.getByRole("button", { name: d["guest.match.submit"] }).click();
      await expect(page.getByLabel(d["guest.setup.consent.agree"]!)).toBeVisible();
      await check(page, "G2 同意");
      await page.getByLabel(d["guest.setup.consent.agree"]!).check();
      await page.getByRole("button", { name: d["guest.setup.submitAgree"] }).click();

      await expect(page.getByRole("button", { name: d["guest.list.start"] })).toBeVisible();
      await check(page, "住客一览");
      await page.getByRole("button", { name: d["guest.list.start"] }).click();
      await expect(page.getByRole("heading", { name: d["guest.residency.title"], exact: true })).toBeVisible();
      await check(page, "住址那一题");
      await page.getByRole("button", { name: d["guest.residency.no"] }).click();

      await expect(page.getByTestId("doc-input")).toBeAttached();
      await check(page, "拍证件");
      await page.getByTestId("doc-input").setInputFiles(DOC);
      await page.getByRole("button", { name: d["guest.doc.use"] }).click();

      await expect(page.getByRole("button", { name: d["guest.fields.submit"] })).toBeVisible();
      await check(page, "确认填写的内容");
      await page.getByRole("button", { name: d["guest.fields.submit"] }).click();

      await expect(page.getByRole("button", { name: d["guest.selfie.start"] })).toBeVisible();
      await check(page, "自拍");
      await page.getByRole("button", { name: d["guest.selfie.start"] }).click();
      await page.getByRole("button", { name: d["guest.selfie.mockDone"] }).click();

      const fc = page.getByTestId("face-consent");
      await expect(fc).toBeVisible();
      await check(page, "刷脸同意");
      for (const box of await fc.getByRole("checkbox").all()) await box.check();
      await fc.getByRole("button", { name: d["guest.faceConsent.submit"] }).click();

      await expect(page.getByRole("heading", { name: d["guest.done.title"] })).toBeVisible();
      await request.post(`${MOCK}/__remote-unlock`, { data: { phoneLast4: "1234", reasonCode: "MAINTENANCE" } });
      await request.post(`${MOCK}/__remote-unlock`, { data: { phoneLast4: "1234", reasonCode: "OTHER", reasonText: "点検" } });
      await page.reload();
      await expect(page.getByTestId("remote-unlocks")).toBeVisible();
      await page.getByTestId("unlock-earlier").locator("summary").click();
      await check(page, "完成（G14 开着以前の記録）");

      expect(found).toEqual(allClean());
    });
  });
}

test.describe("ja", () => {
  test.use({ locale: "ja-JP" });
  test("房东首页、第三方许可、房东录入预约的链接（坏的）", async ({ page }) => {
    for (const k of Object.keys(found)) delete found[k];
    await page.goto("/t/demo");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await check(page, "房东首页");
    await page.goto("/licenses");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await check(page, "第三方许可");
    await page.goto("/host-entry/no-such-token-0000000000");
    await expect(page.getByRole("heading", { level: 1 }).or(page.getByRole("alert")).first()).toBeVisible();
    await check(page, "房东录入（坏链接）");
    expect(found).toEqual(allClean());
  });
});
