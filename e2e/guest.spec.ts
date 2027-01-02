import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

type Dict = Record<string, string>;
const dict = (l: string): Dict => JSON.parse(readFileSync(new URL(`../src/i18n/${l}.json`, import.meta.url), "utf8"));
const LANGS = [
  { lang: "ja", locale: "ja-JP", d: dict("ja") },
  { lang: "en", locale: "en-US", d: dict("en") },
  { lang: "zh", locale: "zh-CN", d: dict("zh") },
] as const;
const fill = (s: string, p: Record<string, string | number>) => s.replace(/\{(\w+)\}/g, (_, k: string) => String(p[k]));
const DOC = new URL("./fixtures/sample-document.jpg", import.meta.url).pathname;
// RFC 6238（SHA-1、30 秒、6 位）：测试里当住客手机上的认证 App
const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
/** 页面上显示的密钥（4 个一组）→ base32 */
const keyOf = async (page: Page) => (await page.getByTestId("otp-key-text").textContent())!.replace(/ /g, "");
function totp(secret: string, ms = Date.now()): string {
  let bits = 0;
  let val = 0;
  const key: number[] = [];
  for (const c of secret) {
    val = (val << 5) | B32.indexOf(c);
    bits += 5;
    if (bits >= 8) {
      key.push((val >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(ms / 30_000)));
  const h = createHmac("sha1", Buffer.from(key)).update(counter).digest();
  const o = h[h.length - 1]! & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}
const shot = (page: Page, name: string) => page.screenshot({ path: `test-results/screens/${name}.png`, fullPage: true });

/** G8b（1.41.0）：全员登记完、开门方式是刷脸 → 每人勾「同意します」→「同意して、顔で解錠にする」 */
async function agreeFace(page: Page, dd: Record<string, string>, name?: string) {
  const fc = page.getByTestId("face-consent");
  await expect(fc.getByRole("heading", { level: 1 })).toHaveText(dd["guest.faceConsent.title"]!);
  for (const box of await fc.getByRole("checkbox").all()) await box.check();
  if (name) await shot(page, name);
  await fc.getByRole("button", { name: dd["guest.faceConsent.submit"] }).click();
}

/**
 * 住址那一题（G4）。1.42.0（CR-20261224-1702）起，这台手机已经登记了本人，再加的人是「替别人登记」：
 * 先勾「この方に…同意を得ました」才能选住址
 */
async function chooseResidency(p: Page, dd: Record<string, string>, yes = false) {
  const g4 = p.getByTestId("proxy");
  await expect(g4.or(p.getByRole("heading", { name: dd["guest.residency.title"], exact: true })).first()).toBeVisible();
  if (await g4.count()) {
    await g4.getByRole("checkbox").check();
    await g4.getByRole("button", { name: dd[yes ? "guest.proxy.yes" : "guest.proxy.no"] }).click();
  } else await p.getByRole("button", { name: dd[yes ? "guest.residency.yes" : "guest.residency.no"] }).click();
}

/** G2：1.42.0 起每台手机（会话）第一次登记前都要自己同意（CR-20261224-1702） */
async function agreeG2(p: Page, dd: Record<string, string>) {
  await p.getByLabel(dd["guest.setup.consent.agree"]!).check();
  await p.getByRole("button", { name: dd["guest.setup.submitAgree"] }).click();
}

test.beforeEach(async ({ request }) => {
  await request.post("http://localhost:4020/__reset");
});

for (const { lang, locale, d } of LANGS) {
  test.describe(`住客页（${lang}）`, () => {
    test.use({ locale });

    test("房间链接 → 对上预约 → 人数和同意 → 护照 → 确认 → 自拍 → 完成", async ({ page }) => {
      await page.goto("/p/demo?room=101");
      await expect(page.getByRole("heading", { name: "デモハウス浅草" })).toBeVisible();
      await expect(page.getByTestId("match-place").getByText(fill(d["guest.portal.room"]!, { room: "101" }))).toBeVisible();
      await expect(page.getByText("Tech service by FaceSec")).toBeVisible();
      await shot(page, `${lang}-1-portal`);

      await page.getByLabel(d["guest.match.phoneLast4"]!, { exact: true }).fill("1234");
      await page.getByRole("button", { name: d["guest.match.submit"] }).click();

      await expect(page.getByRole("heading", { name: d["guest.setup.title"] })).toBeVisible();
      // 先要点（取得する人＝房东），书类、照片的细则折起来（T20 G2）
      await expect(page.getByTestId("consent-summary")).toBeVisible();
      await page.getByText(d["guest.privacy.title"]!).click();
      await expect(page.getByText(fill(d["guest.privacy.passport"]!, { law: d["guest.law.MINPAKU_NOTIFICATION"]! }))).toBeVisible();
      // 勾选框不被字挤扁（T20 验收：24×24）
      expect((await page.getByLabel(d["guest.setup.consent.agree"]!).boundingBox())!.width).toBeGreaterThanOrEqual(22);
      await page.getByLabel(d["guest.setup.consent.agree"]!).check();
      await shot(page, `${lang}-2-setup`);
      await page.getByRole("button", { name: d["guest.setup.submitAgree"] }).click();

      await expect(page.getByTestId("guest-list")).toBeVisible();
      await expect(page.getByText(fill(d["guest.list.progress"]!, { done: 0, total: 1 }))).toBeVisible();
      await page.getByRole("button", { name: d["guest.list.start"] }).click();

      await chooseResidency(page, d);
      await expect(page.getByRole("heading", { name: fill(d["guest.doc.title"]!, { doc: d["guest.doc.PASSPORT"]! }) })).toBeVisible();
      await page.getByTestId("doc-input").setInputFiles(DOC);
      await page.getByRole("button", { name: d["guest.doc.use"] }).click();

      await expect(page.getByRole("heading", { name: d["guest.fields.title"] })).toBeVisible();
      await expect(page.getByLabel(d["guest.fields.fullName"]!)).toHaveValue("SAMPLE GUEST 1");
      await expect(page.getByLabel(d["guest.fields.terminalLanguage"]!)).toHaveValue("en");
      await shot(page, `${lang}-3-fields`);
      await page.getByRole("button", { name: d["guest.fields.submit"] }).click();

      await expect(page.getByRole("heading", { name: d["guest.selfie.title"] })).toBeVisible();
      await page.getByRole("button", { name: d["guest.selfie.start"] }).click();
      await page.getByRole("button", { name: d["guest.selfie.mockDone"] }).click();

      await agreeFace(page, d, `${lang}-4a-face-consent`);
      await expect(page.getByRole("heading", { name: d["guest.done.title"] })).toBeVisible();
      // 终端按钮一律画日文原样；不是日文页时下面写意思和换语言（T20 12/23 16:15）
      await expect(page.getByTestId("arrival-steps").getByRole("img", { name: "顔で解錠" })).toBeVisible();
      if (lang !== "ja") await expect(page.getByTestId("arrival-steps")).toContainText(d["guest.terminal.language"]!);
      // 「ほかの物件も見る」→ 房东首页（测试里开着 VITE_TENANT_PORTAL；平台公开面上是 /t/{租户}，只用路径）
      // 带着回来的地址（房东首页上出「← 登録に戻る」，ISSUE-0953）
      await expect(page.getByRole("link", { name: d["guest.done.otherProperties"] })).toHaveAttribute("href", "/t/demo?back=" + encodeURIComponent("/p/demo?room=101"));
      await shot(page, `${lang}-4-done`);

      // 关掉再打开：令牌还在，直接回到完成页
      await page.reload();
      await expect(page.getByRole("heading", { name: d["guest.done.title"] })).toBeVisible();
    });
  });
}

test.describe("住客页的分支（ja）", () => {
  test.use({ locale: "ja-JP" });
  const d = dict("ja");

  test("对上预约以后那段按需加载：分块取不到时说一句、能重新打开；取到了照常往下走", async ({ page }) => {
    let block = true;
    await page.route(/\/assets\/ReservationFlow-[\w-]+\.js$/, (route) => (block ? route.abort() : route.continue()));
    await page.goto("/p/demo?room=101");
    await page.getByLabel(d["guest.match.phoneLast4"]!, { exact: true }).fill("1234");
    await page.getByRole("button", { name: d["guest.match.submit"] }).click();
    await expect(page.getByText(d["error.NETWORK_ERROR"]!)).toBeVisible();
    block = false;
    await page.getByRole("button", { name: d["common.retry"] }).click();
    // 重新打开：令牌还在，直接到同意那一步
    await expect(page.getByLabel(d["guest.setup.consent.agree"]!)).toBeVisible();
  });

  test("同房间同一天多个 → 再要确认码", async ({ page }) => {
    await page.goto("/p/demo?room=102");
    await page.getByLabel(d["guest.match.phoneLast4"]!, { exact: true }).fill("5678");
    await page.getByRole("button", { name: d["guest.match.submit"] }).click();
    await expect(page.getByLabel(d["guest.match.confirmationCode"]!)).toBeVisible();
    // 不只“同一天多个预约”：对不上太多次后这一天也只收确认码（T4 #131）→ 文案不说原因，提示不知道就问运营方
    await expect(page.getByText(d["error.GUEST_MATCH_NEEDS_CODE"]!)).toBeVisible();
    await shot(page, "ja-needs-code");
    await page.getByLabel(d["guest.match.confirmationCode"]!).fill("hmccc33333");
    await page.getByRole("button", { name: d["guest.match.submit"] }).click();
    await expect(page.getByRole("heading", { name: d["guest.setup.title"] })).toBeVisible();
  });

  test("别的端末开始的住客（G3）→ 一览里说清楚、「最初からやり直す」（G13）→ 这台接过来；原来那台接不上（E6）", async ({ page, browser }) => {
    // 端末 A：对上预约，第 1 位拍了护照（已识别），停在确认字段
    await page.goto("/p/demo?room=101");
    await page.getByLabel(d["guest.match.phoneLast4"]!, { exact: true }).fill("1234");
    await page.getByRole("button", { name: d["guest.match.submit"] }).click();
    await page.getByLabel(d["guest.setup.consent.agree"]!).check();
    await page.getByRole("button", { name: d["guest.setup.submitAgree"] }).click();
    await page.getByRole("button", { name: d["guest.list.start"] }).click();
    await chooseResidency(page, d);
    await page.getByTestId("doc-input").setInputFiles(DOC);
    await page.getByRole("button", { name: d["guest.doc.use"] }).click();
    await expect(page.getByRole("heading", { name: d["guest.fields.title"] })).toBeVisible();

    // 端末 B：同一个房间链接重新对上预约（新令牌）→ 一览里就写「途中です」和怎么办，不放进相机（1.41.0 canContinue=false）
    const ctxB = await browser.newContext({ locale: "ja-JP" });
    const b = await ctxB.newPage();
    await b.goto("/p/demo?room=101");
    await b.getByLabel(d["guest.match.phoneLast4"]!, { exact: true }).fill("1234");
    await b.getByRole("button", { name: d["guest.match.submit"] }).click();
    await agreeG2(b, d);
    await expect(b.getByText("SAMPLE GUEST 1")).toHaveCount(0);
    const slot = b.locator(".guest-slots li").first();
    await expect(slot.locator(".badge")).toHaveText(d["guest.status.started"]!);
    await expect(slot).toContainText(d["guest.list.elsewhere.restart"]!);
    await expect(slot.getByRole("button", { name: d["guest.list.continue"] })).toHaveCount(0);
    await shot(b, "ja-g3-elsewhere");
    // G13：说清楚删什么、留什么；这里还没删
    await slot.getByRole("button", { name: d["guest.restart.button"] }).click();
    const g13 = b.getByTestId("restart");
    await expect(g13).toContainText(d["guest.restart.deleted"]!);
    // 别的手机开始的那位：可能是同行的人正在填（T20 第十次）
    await expect(g13.getByTestId("restart-others")).toContainText(d["guest.restart.others.title"]!);
    await shot(b, "ja-g13-restart");
    await g13.getByRole("button", { name: d["guest.restart.button"] }).click();
    // 选了住址才真的从头再来（POST …/restart）
    await chooseResidency(b, d);
    await b.getByTestId("doc-input").setInputFiles(DOC);
    await b.getByRole("button", { name: d["guest.doc.use"] }).click();
    await expect(b.getByRole("heading", { name: d["guest.fields.title"] })).toBeVisible();

    // 端末 A：再往下做 → 平台拒（404）→ E6，这一屏也有「別の予約に切り替える」（ISSUE-0953）
    await page.getByRole("button", { name: d["guest.fields.submit"] }).click();
    await expect(page.getByRole("heading", { name: d["guest.problem.otherDevice.title"] })).toBeVisible();
    await shot(page, "ja-other-device");
    await page.getByTestId("problem-other-device").getByRole("button", { name: d["guest.switch.link"] }).click();
    await page.getByTestId("switch-reservation").getByRole("button", { name: d["guest.switch.yes"] }).click();
    await expect(page.getByText(d["guest.switch.notice"]!)).toBeVisible();

    // 端末 B 做完
    await b.getByRole("button", { name: d["guest.fields.submit"] }).click();
    await b.getByRole("button", { name: d["guest.selfie.start"] }).click();
    await b.getByRole("button", { name: d["guest.selfie.mockDone"] }).click();
    await agreeFace(b, d);
    await expect(b.getByRole("heading", { name: d["guest.done.title"] })).toBeVisible();
    await ctxB.close();
  });

  test("运营者还没同意规约（E9）：对预约时说「まだ登録を受け付けていません」，不出规约的原文", async ({ page, request }) => {
    await request.post("http://localhost:4020/__terms-blocked", { data: { enabled: true } });
    await page.goto("/p/demo?room=101");
    await page.getByLabel(d["guest.match.phoneLast4"]!, { exact: true }).fill("1234");
    await page.getByRole("button", { name: d["guest.match.submit"] }).click();
    const e9 = page.getByTestId("problem-not-open");
    await expect(e9.getByRole("heading", { level: 1 })).toHaveText(d["guest.problem.notOpen.title"]!);
    await expect(page.getByText(d["guest.portal.lead"]!)).toHaveCount(0);
    await shot(page, "ja-e9-not-open");
  });

  test("运营方发的链接（带 t=）：不问入住日期，后 4 位就能对上（1.41.0，CR-20261224-0044）", async ({ page }) => {
    await page.goto("/p/demo?room=101&t=LINKTOKEN0001");
    await expect(page.getByLabel(d["guest.match.checkInDate"]!, { exact: true })).toHaveCount(0);
    await page.getByLabel(d["guest.match.phoneLast4"]!, { exact: true }).fill("1234");
    await page.getByRole("button", { name: d["guest.match.submit"] }).click();
    await expect(page.getByLabel(d["guest.setup.consent.agree"]!)).toBeVisible();
    await page.evaluate(() => localStorage.clear());
    // 房间链接（没有 t=）照旧预填今天
    await page.goto("/p/demo?room=101");
    await expect(page.getByLabel(d["guest.match.checkInDate"]!, { exact: true })).not.toHaveValue("");
  });

  test("房间链接、运营方链接：「ご予約の確認」在最上面，物件介绍在下面（T20 G1）", async ({ page }) => {
    await page.goto("/p/demo?room=101");
    const phone = page.getByLabel(d["guest.match.phoneLast4"]!, { exact: true });
    const lead = page.getByText(d["guest.portal.lead"]!);
    await expect(phone).toBeVisible();
    expect((await phone.boundingBox())!.y).toBeLessThan((await lead.boundingBox())!.y);
    // 1.41.0：物件介绍里有届出番号；页脚「お困りのときは 電話」「運営：事業者名」
    await expect(page.getByTestId("permit")).toContainText("M130000000");
    await expect(page.locator(".tech-footer")).toContainText("03-0000-0000");
    await expect(page.locator(".tech-footer")).toContainText("DEMO STAY 合同会社");
    // 第一屏就看得到物件名和房间（二维码被换贴时能察觉，T11）
    await expect(page.getByTestId("match-place")).toContainText("デモハウス浅草");
    await expect(page.getByTestId("match-place")).toContainText(fill(d["guest.portal.room"]!, { room: "101" }));
    // 每屏一个 h1（读屏）：这时是「ご予約の確認」，物件名降成 h2
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(d["guest.match.title"]!);
  });

  test("什么都不带的 /p/{物件}＝物件页：先看介绍，按「宿泊者登録はこちら」才出对预约（T20 P2）", async ({ page }) => {
    await page.goto("/p/demo");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("デモハウス浅草");
    await expect(page.getByLabel(d["guest.match.phoneLast4"]!, { exact: true })).toHaveCount(0);
    await page.getByRole("button", { name: d["guest.portal.register"] }).click();
    await expect(page.getByLabel(d["guest.match.phoneLast4"]!, { exact: true })).toBeVisible();
  });

  test("E7 断网：证件送不出去 → 「通信できませんでした」，照片留着，「もう一度送る」接着走（T20 1b）", async ({ page }) => {
    await page.goto("/p/demo?room=101");
    await page.getByLabel(d["guest.match.phoneLast4"]!, { exact: true }).fill("1234");
    await page.getByRole("button", { name: d["guest.match.submit"] }).click();
    await page.getByLabel(d["guest.setup.consent.agree"]!).check();
    await page.getByRole("button", { name: d["guest.setup.submitAgree"] }).click();
    await page.getByRole("button", { name: d["guest.list.start"] }).first().click();
    await chooseResidency(page, d);
    let dropped = 0;
    await page.route("**/mock-upload/**", (route) => (dropped++ === 0 ? route.abort("internetdisconnected") : route.continue()));
    await page.getByTestId("doc-input").setInputFiles(DOC);
    await page.getByRole("button", { name: d["guest.doc.use"] }).click();
    const off = page.getByTestId("problem-offline");
    await expect(off.getByRole("heading", { level: 1 })).toHaveText(d["guest.problem.offline.title"]!);
    await expect(off.getByRole("img", { name: d["guest.doc.previewAlt"] })).toBeVisible();
    await shot(page, "ja-problem-offline");
    await off.getByRole("button", { name: d["guest.problem.offline.resend"] }).click();
    await expect(page.getByRole("heading", { name: d["guest.fields.title"] })).toBeVisible();
    expect(dropped).toBe(2);
  });

  test("E7 断网：第一次送证件、建人那一下断了 → 也出「通信できませんでした」「もう一度送る」，不一直转圈（ISSUE-20261225-0437）", async ({ page }) => {
    await page.goto("/p/demo?room=101");
    await page.getByLabel(d["guest.match.phoneLast4"]!, { exact: true }).fill("1234");
    await page.getByRole("button", { name: d["guest.match.submit"] }).click();
    await agreeG2(page, d);
    await page.getByRole("button", { name: d["guest.list.start"] }).first().click();
    await chooseResidency(page, d);
    let posts = 0;
    await page.route("**/v1/public/guest/guests", (route) =>
      route.request().method() === "POST" && posts++ === 0 ? route.abort("internetdisconnected") : route.continue(),
    );
    await page.getByTestId("doc-input").setInputFiles(DOC);
    await page.getByRole("button", { name: d["guest.doc.use"] }).click();
    const off = page.getByTestId("problem-offline");
    await expect(off.getByRole("heading", { level: 1 })).toHaveText(d["guest.problem.offline.title"]!);
    await expect(off.getByRole("img", { name: d["guest.doc.previewAlt"] })).toBeVisible();
    await expect(page.getByText(d["guest.doc.analyzing"]!)).toHaveCount(0);
    await off.getByRole("button", { name: d["guest.problem.offline.resend"] }).click();
    await expect(page.getByRole("heading", { name: d["guest.fields.title"] })).toBeVisible();
    expect(posts).toBe(2);
  });

  test("E7 断网：平台建好了人、回答丢在路上 → 再送时先重读，接着用那位，不多建一位（ISSUE-20261225-0437）", async ({ page, request }) => {
    await request.post("http://localhost:4020/__guest-count", { data: { phoneLast4: "1234", count: 2 } });
    await page.goto("/p/demo?room=101");
    await page.getByLabel(d["guest.match.phoneLast4"]!, { exact: true }).fill("1234");
    await page.getByRole("button", { name: d["guest.match.submit"] }).click();
    await agreeG2(page, d);
    await page.getByRole("button", { name: d["guest.list.start"] }).first().click();
    await chooseResidency(page, d);
    let posts = 0;
    await page.route("**/v1/public/guest/guests", async (route) => {
      if (route.request().method() !== "POST") return route.continue();
      if (posts++ === 0) {
        await route.fetch(); // 平台建好了
        return route.abort("internetdisconnected"); // 回答丢了
      }
      return route.continue();
    });
    await page.getByTestId("doc-input").setInputFiles(DOC);
    await page.getByRole("button", { name: d["guest.doc.use"] }).click();
    const off = page.getByTestId("problem-offline");
    await expect(off).toBeVisible();
    await off.getByRole("button", { name: d["guest.problem.offline.resend"] }).click();
    await expect(page.getByRole("heading", { name: d["guest.fields.title"] })).toBeVisible();
    expect(posts).toBe(1);
    // 一览上还是 1 位在登记、1 位空着（没有多建）
    await page.getByLabel(d["guest.fields.fullName"]!).fill("SAMPLE NET");
    await page.getByRole("button", { name: d["guest.fields.submit"] }).click();
    await page.getByRole("button", { name: d["guest.wizard.later"] }).click();
    await expect(page.getByTestId("guest-list")).toBeVisible();
    await expect(page.getByRole("button", { name: d["guest.list.start"], exact: true })).toHaveCount(1);
    await expect(page.getByRole("button", { name: d["guest.list.continue"], exact: true })).toHaveCount(1);
  });

  test("断网时：一览「最新の状態にする」说一句；刷脸同意送不出去说是网的问题（ISSUE-20261225-0437 随手两处）", async ({ page, request }) => {
    await request.post("http://localhost:4020/__guest-count", { data: { phoneLast4: "1234", count: 2 } });
    await page.goto("/p/demo?room=101");
    await page.getByLabel(d["guest.match.phoneLast4"]!, { exact: true }).fill("1234");
    await page.getByRole("button", { name: d["guest.match.submit"] }).click();
    await agreeG2(page, d);
    await expect(page.getByTestId("guest-list")).toBeVisible();
    await page.route("**/v1/public/guest/reservation", (route) => route.abort("internetdisconnected"));
    await page.getByRole("button", { name: d["common.refresh"] }).click();
    await expect(page.getByTestId("refresh-error")).toHaveText(d["error.NETWORK_ERROR"]!);
    await page.unroute("**/v1/public/guest/reservation");
    await page.getByRole("button", { name: d["common.refresh"] }).click();
    await expect(page.getByTestId("refresh-error")).toHaveCount(0);
    // 登记一位，自拍完问刷脸同意：送的时候断网
    await page.getByRole("button", { name: d["guest.list.start"], exact: true }).first().click();
    await chooseResidency(page, d);
    await page.getByTestId("doc-input").setInputFiles(DOC);
    await page.getByRole("button", { name: d["guest.doc.use"] }).click();
    await page.getByRole("button", { name: d["guest.fields.submit"] }).click();
    await page.getByRole("button", { name: d["guest.selfie.start"] }).click();
    await page.getByRole("button", { name: d["guest.selfie.mockDone"] }).click();
    await page.route("**/face-consent", (route) => route.abort("internetdisconnected"));
    const fc = page.getByTestId("face-consent");
    await fc.getByRole("button", { name: d["guest.faceConsent.submit"] }).click();
    await expect(fc.getByRole("alert")).toHaveText(d["error.NETWORK_ERROR"]!);
    await page.unroute("**/face-consent");
    // 送的时候钮上写「送信中…」（T20 12/25，ISSUE-0725）
    await page.route("**/face-consent", async (route) => {
      await new Promise((r) => setTimeout(r, 600));
      await route.continue();
    });
    await fc.getByRole("button", { name: d["guest.faceConsent.submit"] }).click();
    await expect(fc.getByRole("button", { name: d["common.sending"] })).toBeVisible();
    await expect(page.getByTestId("guest-list")).toBeVisible();
  });

  test("漏填按「次へ」：光标跳到第一个有问题的栏，标题和红字都在屏幕里；换步时光标在标题上（ISSUE-20261225-0529）", async ({ page }) => {
    await page.goto("/p/demo?room=101");
    // 对预约：后 4 位空着按
    await page.getByRole("button", { name: d["guest.match.submit"] }).click();
    await expect(page.getByLabel(d["guest.match.phoneLast4"]!, { exact: true })).toBeFocused();
    await page.getByLabel(d["guest.match.phoneLast4"]!, { exact: true }).fill("1234");
    await page.getByRole("button", { name: d["guest.match.submit"] }).click();
    await agreeG2(page, d);
    await page.getByRole("button", { name: d["guest.list.start"], exact: true }).first().click();
    await expect(page.locator("h1.screen-title")).toBeFocused();
    await chooseResidency(page, d);
    await expect(page.locator("h1.screen-title")).toBeFocused();
    await page.getByTestId("doc-input").setInputFiles(DOC);
    await page.getByRole("button", { name: d["guest.doc.use"] }).click();
    const name = page.getByLabel(d["guest.fields.fullName"]!);
    await name.fill("");
    await page.getByRole("button", { name: d["guest.fields.submit"] }).click();
    await expect(name).toBeFocused();
    await expect(name).toBeInViewport();
    await expect(page.locator(".field-error").first()).toBeInViewport();
    await expect(page.locator(".field", { has: name }).locator("label")).toBeInViewport();
    await shot(page, "ja-fields-missing");
  });

  test("从「記載内容の確認」退回拍证件：改过的字留着，「撮り直さずに、続きに戻る」拿回来；真重拍才丢（T20 12/25，ISSUE-0725）", async ({ page }) => {
    await page.goto("/p/demo?room=101");
    await page.getByLabel(d["guest.match.phoneLast4"]!, { exact: true }).fill("1234");
    await page.getByRole("button", { name: d["guest.match.submit"] }).click();
    await agreeG2(page, d);
    await page.getByRole("button", { name: d["guest.list.start"], exact: true }).first().click();
    await chooseResidency(page, d);
    await page.getByTestId("doc-input").setInputFiles(DOC);
    await page.getByRole("button", { name: d["guest.doc.use"] }).click();
    const name = page.getByLabel(d["guest.fields.fullName"]!);
    const read = await name.inputValue();
    await name.fill("SAMPLE KEEP");
    // 手机从左边划一下返回
    await page.goBack();
    await expect(page.getByTestId("doc-input")).toBeAttached();
    await page.getByTestId("keep-going").click();
    await expect(name).toHaveValue("SAMPLE KEEP");
    // 左上角「撮り直す」也一样
    await page.getByTestId("wizard-back").click();
    await page.getByRole("button", { name: d["guest.doc.keepGoing"] }).click();
    await expect(name).toHaveValue("SAMPLE KEEP");
    // 真的重拍：重新读，改过的不要了；再退回去时留的是新读的
    await page.getByTestId("wizard-back").click();
    await page.getByTestId("doc-input").setInputFiles(DOC);
    await page.getByRole("button", { name: d["guest.doc.use"] }).click();
    await expect(name).toHaveValue(read);
    await page.getByTestId("wizard-back").click();
    await page.getByTestId("keep-going").click();
    await expect(name).toHaveValue(read);
  });

  test("自拍那页：手机横着拿时说「スマートフォンを縦に持ってください」，竖着不说（T20 12/25）", async ({ page }) => {
    await page.goto("/p/demo?room=101");
    await page.getByLabel(d["guest.match.phoneLast4"]!, { exact: true }).fill("1234");
    await page.getByRole("button", { name: d["guest.match.submit"] }).click();
    await agreeG2(page, d);
    await page.getByRole("button", { name: d["guest.list.start"], exact: true }).first().click();
    await chooseResidency(page, d);
    await page.getByTestId("doc-input").setInputFiles(DOC);
    await page.getByRole("button", { name: d["guest.doc.use"] }).click();
    await page.getByRole("button", { name: d["guest.fields.submit"] }).click();
    await expect(page.getByRole("heading", { name: d["guest.selfie.title"] })).toBeVisible();
    await expect(page.getByTestId("hold-upright")).toBeHidden();
    await page.setViewportSize({ width: 844, height: 390 });
    await expect(page.getByTestId("hold-upright")).toHaveText(d["guest.selfie.holdUpright"]!);
    await expect(page.getByTestId("hold-upright")).toBeVisible();
  });

  test("读取中先画版面灰块，不转圈（T20 第 5 节）", async ({ page }) => {
    await page.route("**/v1/public/p/demo", async (route) => {
      await new Promise((r) => setTimeout(r, 1200));
      await route.continue();
    });
    await page.goto("/p/demo?room=101");
    await expect(page.getByTestId("skeleton")).toBeVisible();
    await expect(page.getByRole("status")).toContainText(d["common.loading"]!);
    await expect(page.getByLabel(d["guest.match.phoneLast4"]!, { exact: true })).toBeVisible();
    await expect(page.getByTestId("skeleton")).toHaveCount(0);
  });

  test("找不到、锁定、限流", async ({ page }) => {
    await page.goto("/p/demo?room=101");
    const phone = page.getByLabel(d["guest.match.phoneLast4"]!, { exact: true });
    const submit = page.getByRole("button", { name: new RegExp(`^(${d["guest.match.submit"]}|${d["guest.match.submitAgain"]})$`) });
    await phone.fill("1111");
    await submit.click();
    // E1：「ご予約が見つかりません」＋怎么试；按钮变「もう一度確認する」
    await expect(page.getByRole("alert")).toContainText(d["guest.match.notFound.title"]!);
    await expect(page.getByRole("alert")).toContainText(d["guest.match.notFound.hint"]!);
    await expect(page.getByRole("button", { name: d["guest.match.submitAgain"] })).toBeVisible();
    await phone.fill("9999");
    await submit.click();
    // E2：整页提示「少し時間をおいてください」＋このあと（分钟数）＋「もう一度試す」回到表单（T20 1b）
    const locked = page.getByTestId("problem-locked");
    await expect(locked.getByRole("heading", { level: 1 })).toHaveText(d["guest.problem.locked.title"]!);
    await expect(locked).toContainText(fill(d["guest.problem.locked.next"]!, { minutes: 15 }));
    await locked.getByRole("button", { name: d["guest.problem.retry"] }).click();
    await phone.fill("0000");
    await submit.click();
    // E8：链接锁了
    const ll = page.getByTestId("problem-link-locked");
    await expect(ll.getByRole("heading", { level: 1 })).toHaveText(d["guest.problem.linkLocked.title"]!);
    await expect(ll).toContainText(d["guest.problem.linkLocked.next"]!);
    // 1.41.0：有运营者电话就出「運営者に電話する」
    await expect(ll.getByRole("link", { name: d["guest.problem.call"] })).toHaveAttribute("href", "tel:03-0000-0000".replace(/-/g, ""));
    // 下面不再接物件介绍（「到着前に登録を」和上面打架，T20 验收）
    await expect(page.getByText(d["guest.portal.lead"]!)).toHaveCount(0);
    await page.screenshot({ path: "test-results/screens/ja-problem-link-locked.png", fullPage: true });
  });

  test("已过退房的预约 → 说清楚，不一闪回到输入框；令牌失效 → 回到对预约并提示", async ({ page, request }) => {
    await page.goto("/p/demo?room=101");
    const phone = page.getByLabel(d["guest.match.phoneLast4"]!, { exact: true });
    const date = page.getByLabel(d["guest.match.checkInDate"]!, { exact: true });
    const submit = page.getByRole("button", { name: d["guest.match.submit"] });
    const today = await date.inputValue();
    const threeDaysAgo = new Date(Date.parse(`${today}T00:00:00Z`) - 3 * 86_400_000).toISOString().slice(0, 10);
    await date.fill(threeDaysAgo);
    await phone.fill("7777");
    await submit.click();
    // E3：整页提示「このご予約は終わっています」；「別のご予約を確認する」回到表单，输入还在
    const ended = page.getByTestId("problem-ended");
    await expect(ended.getByRole("heading", { level: 1 })).toHaveText(d["guest.problem.ended.title"]!);
    await ended.getByRole("button", { name: d["guest.problem.otherReservation"] }).click();
    await expect(phone).toHaveValue("7777");

    // 正常对上 → 平台那边令牌作废（这里用重置模拟服务器代替）→ 重新打开 → 回到对预约并提示
    await date.fill(today);
    await phone.fill("1234");
    await submit.click();
    await expect(page.getByRole("heading", { name: d["guest.setup.title"] })).toBeVisible();
    await request.post("http://localhost:4020/__reset");
    await page.reload();
    await expect(page.getByText(d["guest.session.expired"]!)).toBeVisible();
    await expect(page.getByRole("button", { name: d["guest.match.submit"] })).toBeVisible();
  });

  test.describe("用电脑打开", () => {
    test.use({
      isMobile: false,
      hasTouch: false,
      viewport: { width: 1280, height: 800 },
      deviceScaleFactor: 1,
      userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
    });
    test("先劝换手机、给二维码；点「このまま続ける」照旧能对预约", async ({ page }) => {
      await page.goto("/p/demo?room=101");
      const notice = page.getByTestId("desktop-notice");
      await expect(notice.getByRole("heading", { name: d["guest.desktop.title"] })).toBeVisible();
      await expect(page.getByRole("img", { name: d["guest.desktop.qrAlt"] })).toBeVisible();
      await expect(page.getByRole("button", { name: d["guest.match.submit"] })).toHaveCount(0);
      await page.screenshot({ path: "test-results/screens/ja-desktop-notice.png", fullPage: true });
      await notice.getByRole("button", { name: d["guest.desktop.continue"] }).click();
      await expect(notice).toHaveCount(0);
      await page.getByLabel(d["guest.match.phoneLast4"]!, { exact: true }).fill("1234");
      await page.getByRole("button", { name: d["guest.match.submit"] }).click();
      await expect(page.getByRole("heading", { name: d["guest.setup.title"] })).toBeVisible();
    });
  });

  test("手机上不劝", async ({ page }) => {
    await page.goto("/p/demo?room=101");
    await expect(page.getByRole("button", { name: d["guest.match.submit"] })).toBeVisible();
    await expect(page.getByTestId("desktop-notice")).toHaveCount(0);
  });

  test("G9b：门从几点能开（1.75.0 doorOpensAt；1.83.0 doorDelivery）——没到写时刻和打电话；房东按了以后一分钟内自己变「今から」；到了写到几点", async ({ page, request }) => {
    const MOCK = "http://localhost:4020";
    const at = (ms: number) => new Date(Date.now() + ms).toISOString();
    const H = 3_600_000;
    await page.goto("/p/demo?room=101");
    await page.getByLabel(d["guest.match.phoneLast4"]!, { exact: true }).fill("1234");
    await page.getByRole("button", { name: d["guest.match.submit"] }).click();
    await agreeG2(page, d);
    await page.getByRole("button", { name: d["guest.list.start"] }).click();
    await chooseResidency(page, d);
    await page.getByTestId("doc-input").setInputFiles(DOC);
    await page.getByRole("button", { name: d["guest.doc.use"] }).click();
    await page.getByRole("button", { name: d["guest.fields.submit"] }).click();
    await page.getByRole("button", { name: d["guest.selfie.start"] }).click();
    await page.getByRole("button", { name: d["guest.selfie.mockDone"] }).click();
    await agreeFace(page, d);
    await expect(page.getByRole("heading", { name: d["guest.done.title"] })).toBeVisible();

    // 没到：入住时刻（3 小时以后）。不再提前 3 小时
    const start = Date.parse(at(3 * H));
    await request.post(`${MOCK}/__door-time`, { data: { phoneLast4: "1234", startAt: new Date(start).toISOString(), doorOpensAt: new Date(start).toISOString() } });
    await page.clock.install();
    await page.reload();
    const card = page.getByTestId("door-time");
    await expect(card).toHaveAttribute("data-state", "before");
    const hhmm = new Intl.DateTimeFormat("ja-JP", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "Asia/Tokyo" }).format(start);
    await expect(card).toContainText(hhmm);
    await expect(card).toContainText(d["guest.doorTime.before.body"]!);
    await expect(card.getByRole("link", { name: d["guest.doorTime.call"] })).toHaveAttribute("href", /^tel:/);
    // 在「N名とも登録済み」下面
    expect((await card.boundingBox())!.y).toBeGreaterThan((await page.getByTestId("done-count").boundingBox())!.y);
    await shot(page, "ja-9b-door-time-before");

    // 房东按了「今から入れるようにする」：不用刷新，一分钟内自己变
    await request.post(`${MOCK}/__door-time`, { data: { phoneLast4: "1234", doorOpensAt: at(-60_000) } });
    await page.clock.fastForward(61_000);
    await expect(card).toHaveAttribute("data-state", "early");
    await expect(card).toContainText(d["guest.doorTime.early.title"]!);
    await expect(card).toContainText(d["guest.doorTime.early.body"]!);

    // 到了入住时刻：写到退房几点
    await request.post(`${MOCK}/__door-time`, { data: { phoneLast4: "1234", startAt: at(-H), doorOpensAt: at(-2 * H) } });
    await page.reload();
    await expect(card).toHaveAttribute("data-state", "open");
    await expect(card).toContainText(d["guest.doorTime.open.title"]!);
    await expect(card).toContainText("10:00");
    await shot(page, "ja-9b-door-time-open");

    // 到了时刻，可是密码还没送到终端：蓝的「端末に送っています」；送到了（20 秒取一次）自己换回绿的（T20 1517 18:23）
    await request.post(`${MOCK}/__door-time`, { data: { phoneLast4: "1234", doorMethod: "PASSCODE", passcodeIssued: false } });
    await page.reload();
    await expect(card).toHaveAttribute("data-state", "blocked-sending");
    await expect(card).toContainText(d["guest.doorTime.sending.title"]!);
    await shot(page, "ja-9b-door-time-sending");
    await expect(card.getByTestId("door-time-late")).toHaveCount(0);
    // 蓝了 5 分钟还没到（码一直没发，hub #5 C8）：加一句＋运营者电话
    await page.clock.fastForward(5 * 60_000 + 31_000);
    await expect(card).toHaveAttribute("data-state", "blocked-sending");
    await expect(card.getByTestId("door-time-late")).toHaveText(d["guest.doorTime.sending.late"]!);
    await expect(card.getByRole("link", { name: d["guest.doorTime.call"] })).toHaveAttribute("href", /^tel:/);
    await shot(page, "ja-9b-door-time-sending-late");
    // 离入住还有一天以上（房东早早按了「今から」）：只说慢，不出电话（T20 1517 1/2 17:22 ③）
    await request.post(`${MOCK}/__door-time`, { data: { phoneLast4: "1234", startAt: at(2 * 24 * H), doorOpensAt: at(-H) } });
    await page.reload();
    await expect(card).toHaveAttribute("data-state", "blocked-sending");
    await page.clock.fastForward(5 * 60_000 + 31_000);
    await expect(card.getByTestId("door-time-late")).toHaveText(d["guest.doorTime.sending.lateFar"]!);
    await expect(card.getByRole("link", { name: d["guest.doorTime.call"] })).toHaveCount(0);
    await request.post(`${MOCK}/__door-time`, { data: { phoneLast4: "1234", startAt: at(-H), doorOpensAt: at(-2 * H) } });
    await page.reload();
    await request.post(`${MOCK}/__door-time`, { data: { phoneLast4: "1234", passcodeIssued: null } });
    await page.clock.fastForward(21_000);
    await expect(card).toHaveAttribute("data-state", "open");

    // 门口机断着（契约 1.83.0 doorDelivery OFFLINE，T20 稿 B3）：红，下面有运营方的电话
    await request.post(`${MOCK}/__door-time`, { data: { phoneLast4: "1234", doorDelivery: { state: "OFFLINE" } } });
    await page.reload();
    await expect(card).toHaveAttribute("data-state", "blocked-offline");
    await expect(card).toContainText(d["guest.doorTime.blocked.title"]!);
    await expect(card).toContainText(d["guest.doorTime.offline.body"]!);
    await expect(card.getByRole("link", { name: d["guest.doorTime.call"] })).toHaveAttribute("href", /^tel:/);
    await shot(page, "ja-9b-door-time-offline");
    // 连上了、还在送（1 分钟取一次）：蓝；送到了（20 秒取一次）：自己换回绿的
    await request.post(`${MOCK}/__door-time`, { data: { phoneLast4: "1234", doorDelivery: { state: "SENDING" } } });
    await page.clock.fastForward(61_000);
    await expect(card).toHaveAttribute("data-state", "blocked-sending");
    await request.post(`${MOCK}/__door-time`, { data: { phoneLast4: "1234", doorDelivery: { state: "SENT" } } });
    await page.clock.fastForward(21_000);
    await expect(card).toHaveAttribute("data-state", "open");

    // 没有门口机（契约 1.101.2 NO_DEVICE，hub 1517）：入住日前一天起橙＋运营方电话，不写绿的
    await request.post(`${MOCK}/__door-time`, { data: { phoneLast4: "1234", doorDelivery: { state: "NO_DEVICE" } } });
    await page.reload();
    await expect(card).toHaveAttribute("data-state", "no-device");
    await expect(card).toContainText(d["guest.doorTime.noDevice.title"]!);
    await expect(card.getByRole("link", { name: d["guest.doorTime.call"] })).toHaveAttribute("href", /^tel:/);
    await shot(page, "ja-9b-door-time-no-device");
    // 离入住日还有几天：灰「準備をしています」，不叫他打电话（房东多半正在装）
    const inDays = (n: number) => new Date(Date.now() + n * 24 * H).toISOString().slice(0, 10);
    await request.post(`${MOCK}/__door-time`, { data: { phoneLast4: "1234", checkInDate: inDays(3), startAt: at(3 * 24 * H), doorOpensAt: at(3 * 24 * H) } });
    await page.reload();
    await expect(card).toHaveAttribute("data-state", "no-device-prep");
    await expect(card).toContainText(d["guest.doorTime.noDevice.prep.title"]!);
    await expect(card.getByRole("link", { name: d["guest.doorTime.call"] })).toHaveCount(0);
    await shot(page, "ja-9b-door-time-no-device-prep");
    await request.post(`${MOCK}/__door-time`, { data: { phoneLast4: "1234", checkInDate: inDays(0), startAt: at(-H), doorOpensAt: at(-2 * H), doorDelivery: { state: "SENT" } } });
    await page.reload();
    await expect(card).toHaveAttribute("data-state", "open");

    // 选了密码、部署开关 GUEST_PASSCODE_DISPLAY 关着（#5 C7 1/2）：橙「まだドアを開けられません」＋运营方电话，不写绿的
    await request.post(`${MOCK}/__passcode-display`, { data: { enabled: false } });
    await page.reload();
    await expect(card).toHaveAttribute("data-state", "blocked-hidden");
    await expect(card).toContainText(d["guest.doorTime.blocked.title"]!);
    await expect(card).toContainText(d["guest.doorTime.hidden.body"]!);
    await expect(card.getByRole("link", { name: d["guest.doorTime.call"] })).toHaveAttribute("href", /^tel:/);
    await shot(page, "ja-9b-door-time-hidden");
    await request.post(`${MOCK}/__passcode-display`, { data: { enabled: true } });
  });

  test("拍脸分两屏（ISSUE-1521 A2）：说明、黄框、90 天在第一屏；按了「撮影を始める」整屏只剩「‹」、一行字、相机框，矮屏也不用滑；‹ 回第一屏", async ({ page }) => {
    await page.goto("/p/demo?room=101");
    await page.getByLabel(d["guest.match.phoneLast4"]!, { exact: true }).fill("1234");
    await page.getByRole("button", { name: d["guest.match.submit"] }).click();
    await agreeG2(page, d);
    await page.getByRole("button", { name: d["guest.list.start"] }).click();
    await chooseResidency(page, d);
    await page.getByTestId("doc-input").setInputFiles(DOC);
    await page.getByRole("button", { name: d["guest.doc.use"] }).click();
    await page.getByRole("button", { name: d["guest.fields.submit"] }).click();

    // 第一屏
    await expect(page.getByTestId("selfie-flash")).toContainText(d["guest.selfie.flash.title"]!);
    await expect(page.getByText(d["guest.privacy.selfie"]!)).toBeVisible();
    await shot(page, "ja-7-selfie-intro");
    for (const [name, w, h] of [
      ["iphone-se", 375, 667],
      ["android", 412, 846],
    ] as const) {
      await page.setViewportSize({ width: w, height: h });
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      await page.getByRole("button", { name: d["guest.selfie.start"] }).click();
      // 第二屏：回到最上面、整屏盖住，相机框整个在屏幕里
      const screen = page.getByTestId("selfie-screen");
      await expect(screen.getByRole("heading", { name: d["guest.selfie.fitFace"] })).toBeVisible();
      await expect(screen.getByRole("button", { name: d["guest.selfie.mockDone"] })).toBeVisible();
      expect(await page.evaluate(() => window.scrollY)).toBe(0);
      const box = (await screen.locator(".selfie-box").boundingBox())!;
      expect(box.y).toBeGreaterThanOrEqual(0);
      expect(box.y + box.height).toBeLessThanOrEqual(h);
      // 第一屏的说明、进度条都不在这一屏上
      await expect(screen.getByText(d["guest.privacy.selfie"]!)).toHaveCount(0);
      await page.screenshot({ path: `test-results/screens/ja-7b-selfie-camera-${name}.png` });
      // ‹ 回第一屏
      await screen.getByRole("button", { name: d["guest.selfie.back"] }).click();
      await expect(page.getByTestId("selfie-screen")).toHaveCount(0);
      await expect(page.getByTestId("selfie-flash")).toBeVisible();
    }
    await page.getByRole("button", { name: d["guest.selfie.start"] }).click();
    await page.getByRole("button", { name: d["guest.selfie.mockDone"] }).click();
    await expect(page.getByTestId("face-consent").or(page.getByRole("heading", { name: d["guest.done.title"] })).first()).toBeVisible();
  });

  test("G14：运营方远程开了门 → 完成页最上面一张卡，最新的一次全写，更早的收在「以前の記録」；不认得的理由写その他、没开成的不出；能打电话", async ({ page, request }) => {
    await page.goto("/p/demo?room=101");
    await page.getByLabel(d["guest.match.phoneLast4"]!, { exact: true }).fill("1234");
    await page.getByRole("button", { name: d["guest.match.submit"] }).click();
    await agreeG2(page, d);
    await page.getByRole("button", { name: d["guest.list.start"] }).click();
    await chooseResidency(page, d);
    await page.getByTestId("doc-input").setInputFiles(DOC);
    await page.getByRole("button", { name: d["guest.doc.use"] }).click();
    await page.getByRole("button", { name: d["guest.fields.submit"] }).click();
    await page.getByRole("button", { name: d["guest.selfie.start"] }).click();
    await page.getByRole("button", { name: d["guest.selfie.mockDone"] }).click();
    await agreeFace(page, d);
    await expect(page.getByRole("heading", { name: d["guest.done.title"] })).toBeVisible();
    // 还没开过：不出
    await expect(page.getByTestId("remote-unlocks")).toHaveCount(0);

    await request.post("http://localhost:4020/__remote-unlock", { data: { phoneLast4: "1234", at: "2026-01-16T05:02:00Z", reasonCode: "MAINTENANCE" } });
    await request.post("http://localhost:4020/__remote-unlock", { data: { phoneLast4: "1234", at: "2026-01-16T07:00:00Z", reasonCode: "SOMETHING_NEW" } });
    await request.post("http://localhost:4020/__remote-unlock", { data: { phoneLast4: "1234", at: "2026-01-16T08:00:00Z", result: "NOT_OPENED", reasonCode: "MAINTENANCE" } });
    await request.post("http://localhost:4020/__remote-unlock", { data: { phoneLast4: "1234", at: "2026-01-16T09:30:00Z", result: "SIGNAL_SENT", reasonCode: "OTHER", reasonText: "エアコンの水漏れ" } });
    await page.reload();
    // 一张卡：只有最新的一次全写出来（T20 12/26 20:55）
    const card = page.getByTestId("remote-unlocks");
    await expect(card).toHaveCount(1);
    await expect(card).toContainText(d["guest.unlock.SIGNAL_SENT.ROOM"]!);
    await expect(card).toContainText(fill(d["guest.unlock.reason.OTHER"]!, { text: "エアコンの水漏れ" }));
    await expect(card).toContainText("18:30");
    await expect(card).toContainText(d["guest.unlock.note"]!);
    await expect(card.getByRole("link", { name: d["guest.unlock.call"] })).toHaveCount(1);
    await expect(card.getByRole("link", { name: d["guest.unlock.call"] })).toHaveAttribute("href", /^tel:/);
    // 更早的收着：没开成的不算，2 件；点开一次一行，不认得的理由写「その他」
    const earlier = card.getByTestId("unlock-earlier");
    const summary = earlier.getByText(fill(d["guest.unlock.earlier"]!, { n: 2 }));
    await expect(summary).toBeVisible();
    await expect(earlier.getByRole("listitem").first()).toBeHidden();
    await summary.click();
    const rows = earlier.getByRole("listitem");
    await expect(rows).toHaveCount(2);
    await expect(rows.nth(0)).toContainText("16:00");
    await expect(rows.nth(0)).toContainText(fill(d["guest.unlock.short.OPENED"]!, { door: d["guest.unlock.door.ROOM"]! }));
    await expect(rows.nth(0)).toContainText(fill(d["guest.unlock.reason.OTHER"]!, { text: "" }).replace(/[：:]\s*$/, ""));
    await expect(rows.nth(1)).toContainText("14:02");
    await expect(rows.nth(1)).toContainText(d["guest.unlock.reason.MAINTENANCE"]!);
    // 在完成页的最上面
    const top = await card.boundingBox();
    const done = await page.getByRole("heading", { name: d["guest.done.title"] }).boundingBox();
    expect(top!.y).toBeLessThan(done!.y);
    await shot(page, "ja-9-remote-unlock");
  });

  test("开门方式：完成页选密码 → 显示码和用法；改回刷脸；部署开关关着时不给码、请联系运营者", async ({ page, request }) => {
    await page.goto("/p/demo?room=101");
    await page.getByLabel(d["guest.match.phoneLast4"]!, { exact: true }).fill("1234");
    await page.getByRole("button", { name: d["guest.match.submit"] }).click();
    await page.getByLabel(d["guest.setup.consent.agree"]!).check();
    await page.getByRole("button", { name: d["guest.setup.submitAgree"] }).click();
    await page.getByRole("button", { name: d["guest.list.start"] }).click();
    await chooseResidency(page, d);
    await page.getByTestId("doc-input").setInputFiles(DOC);
    await page.getByRole("button", { name: d["guest.doc.use"] }).click();
    await page.getByRole("button", { name: d["guest.fields.submit"] }).click();
    await page.getByRole("button", { name: d["guest.selfie.start"] }).click();
    await page.getByRole("button", { name: d["guest.selfie.mockDone"] }).click();
    await agreeFace(page, d);
    await expect(page.getByRole("heading", { name: d["guest.done.title"] })).toBeVisible();

    const door = page.getByTestId("door-method");
    // 物件没开住客 OTP（或 G1/G2 复测前）：只有刷脸和密码
    await expect(door.getByRole("radio")).toHaveCount(2);
    // 默认刷脸（推荐），到场流程照旧
    await expect(door.getByRole("radio", { name: new RegExp("^" + d["guest.door.FACE"]!) })).toHaveAttribute("aria-checked", "true");
    await expect(page.getByRole("heading", { name: d["guest.done.arrival"] })).toBeVisible();
    // 终端是按钮模式：第 1 步先按「顔で解錠」（T20 发3），图示的字和终端一样
    await expect(page.getByTestId("arrival-steps").getByRole("img", { name: d["guest.door.FACE"] })).toBeVisible();
    await shot(page, "ja-5-face-steps");

    await door.getByRole("radio", { name: new RegExp("^" + d["guest.door.PASSCODE"]!) }).click();
    // G12：同意过刷脸的人在 → 先说删掉什么、留下什么；「顔で解錠のまま使う」回去不改
    const wd = page.getByTestId("face-withdraw");
    await expect(wd.getByRole("heading", { level: 1 })).toHaveText(d["guest.faceWithdraw.title"]!);
    await expect(wd).toContainText(d["guest.faceWithdraw.kept"]!);
    await shot(page, "ja-5-face-withdraw");
    await wd.getByRole("button", { name: d["guest.faceWithdraw.no"] }).click();
    await expect(door.getByRole("radio", { name: new RegExp("^" + d["guest.door.FACE"]!) })).toHaveAttribute("aria-checked", "true");
    await door.getByRole("radio", { name: new RegExp("^" + d["guest.door.PASSCODE"]!) }).click();
    await page.getByTestId("face-withdraw").getByRole("button", { name: d["guest.faceWithdraw.yes"] }).click();
    await expect(page.getByTestId("passcode-code")).toHaveText("7KQ2MX");
    await expect(page.getByTestId("passcode").getByRole("img", { name: d["guest.door.PASSCODE"] })).toBeVisible();
    await expect(page.getByTestId("passcode")).toContainText(fill(d["guest.passcode.step.entrance"]!, { room: "101" }));
    await expect(page.getByRole("heading", { name: d["guest.done.arrival"] })).toHaveCount(0);
    await shot(page, "ja-5-passcode");

    // 重新打开：还是密码，码向平台重新取（本机不存）
    await page.reload();
    await expect(page.getByTestId("passcode-code")).toHaveText("7KQ2MX");
    expect(await page.evaluate(() => JSON.stringify(localStorage) + JSON.stringify(sessionStorage))).not.toContain("7KQ2MX");

    // 部署开关关着：不显示码，也不许「入住前显示」；上面的卡不能是绿的「開けられます」（#5 C7 1/2）
    await request.post("http://localhost:4020/__passcode-display", { data: { enabled: false } });
    await page.reload();
    await expect(page.getByTestId("door-method").getByText(d["guest.passcode.later"]!)).toBeVisible();
    await expect(page.getByTestId("passcode-code")).toHaveCount(0);
    await expect(page.locator('[data-testid="door-time"][data-state="open"]')).toHaveCount(0);

    // 改回刷脸：撤回过，要重新同意（G8b）
    await page.getByTestId("door-method").getByRole("radio", { name: new RegExp("^" + d["guest.door.FACE"]!) }).click();
    await agreeFace(page, d);
    await expect(page.getByRole("heading", { name: d["guest.done.arrival"] })).toBeVisible();
    await expect(page.getByTestId("door-method").getByRole("radio", { name: new RegExp("^" + d["guest.door.FACE"]!) })).toHaveAttribute("aria-checked", "true");
    await expect(page.getByText(d["guest.passcode.later"]!)).toHaveCount(0);
  });

  test("G8b：开关 GUEST_FACE_CONSENT_REQUIRED 开着（平台在登记完成时改成密码）→ 照样先问；1 位时不说「全員」；撤回再同意", async ({ page, request }) => {
    await request.post("http://localhost:4020/__face-consent-required", { data: { enabled: true } });
    await page.goto("/p/demo?room=101");
    await page.getByLabel(d["guest.match.phoneLast4"]!, { exact: true }).fill("1234");
    await page.getByRole("button", { name: d["guest.match.submit"] }).click();
    await page.getByLabel(d["guest.setup.consent.agree"]!).check();
    await page.getByRole("button", { name: d["guest.setup.submitAgree"] }).click();
    await page.getByRole("button", { name: d["guest.list.start"] }).click();
    await chooseResidency(page, d);
    await page.getByTestId("doc-input").setInputFiles(DOC);
    await page.getByRole("button", { name: d["guest.doc.use"] }).click();
    await page.getByRole("button", { name: d["guest.fields.submit"] }).click();
    await page.getByRole("button", { name: d["guest.selfie.start"] }).click();
    await page.getByRole("button", { name: d["guest.selfie.mockDone"] }).click();
    const fc = page.getByTestId("face-consent");
    await expect(fc).toBeVisible();
    await expect(fc.getByRole("button", { name: d["guest.faceConsent.passcodeOne"], exact: true })).toBeVisible();
    // 单人版不用打勾：按「同意して、顔で解錠にする」就是同意（T20 第八次随手 7）
    await expect(fc.getByRole("checkbox")).toHaveCount(0);
    await fc.getByRole("button", { name: d["guest.faceConsent.submit"] }).click();
    // 平台那边是密码 → 同意完改回刷脸
    const door = page.getByTestId("door-method");
    await expect(door.getByRole("radio", { name: new RegExp("^" + d["guest.door.FACE"]!) })).toHaveAttribute("aria-checked", "true");
    await expect(page.getByRole("heading", { name: d["guest.done.arrival"] })).toBeVisible();
    // 重开不再问
    await page.reload();
    await expect(page.getByRole("heading", { name: d["guest.done.title"] })).toBeVisible();
    await expect(page.getByTestId("face-consent")).toHaveCount(0);
    // G12（1 位）→ 密码；改回刷脸要再同意
    await page.getByTestId("door-method").getByRole("radio", { name: new RegExp("^" + d["guest.door.PASSCODE"]!) }).click();
    await expect(page.getByTestId("face-withdraw")).toContainText(d["guest.faceWithdraw.lead.one"]!);
    await page.getByTestId("face-withdraw").getByRole("button", { name: d["guest.faceWithdraw.yes"] }).click();
    await expect(page.getByTestId("passcode-code")).toHaveText("7KQ2MX");
    await page.reload();
    await expect(page.getByTestId("passcode-code")).toHaveText("7KQ2MX");
    await expect(page.getByTestId("face-consent")).toHaveCount(0);
    await page.getByTestId("door-method").getByRole("radio", { name: new RegExp("^" + d["guest.door.FACE"]!) }).click();
    await agreeFace(page, d);
    await expect(page.getByRole("heading", { name: d["guest.done.arrival"] })).toBeVisible();
  });

  test("G8b 单人版（T20 各自用手机第 4 节）：自拍完马上问本人；开关开着、最后一位登记完被改成密码，他同意后回到刷脸", async ({ page, request }) => {
    await request.post("http://localhost:4020/__guest-count", { data: { phoneLast4: "1234", count: 2 } });
    await request.post("http://localhost:4020/__face-consent-required", { data: { enabled: true } });
    await page.goto("/p/demo?room=101");
    await page.getByLabel(d["guest.match.phoneLast4"]!, { exact: true }).fill("1234");
    await page.getByRole("button", { name: d["guest.match.submit"] }).click();
    await page.getByLabel(d["guest.setup.consent.agree"]!).check();
    await page.getByRole("button", { name: d["guest.setup.submitAgree"] }).click();
    for (const name of ["SAMPLE ONE", "SAMPLE TWO"]) {
      await page.getByRole("button", { name: d["guest.list.start"] }).first().click();
      await chooseResidency(page, d);
      await page.getByTestId("doc-input").setInputFiles(DOC);
      await page.getByRole("button", { name: d["guest.doc.use"] }).click();
      await page.getByLabel(d["guest.fields.fullName"]!).fill(name);
      await page.getByRole("button", { name: d["guest.fields.submit"] }).click();
      await page.getByRole("button", { name: d["guest.selfie.start"] }).click();
      await page.getByRole("button", { name: d["guest.selfie.mockDone"] }).click();
      // 只问这一位；同住不止一位：写「お一人でも同意しない方がいるとき…」
      const fc = page.getByTestId("face-consent");
      await expect(fc.locator(".face-consent-list li")).toHaveCount(1);
      await expect(fc).toContainText(name);
      await expect(fc).toContainText(d["guest.faceConsent.group.title"]!);
      if (name === "SAMPLE ONE") await shot(page, "ja-g8b-self");
      await agreeFace(page, d);
    }
    // 全员都同意了：完成页是刷脸，不再问
    await expect(page.getByRole("heading", { name: d["guest.done.title"] })).toBeVisible();
    await expect(page.getByTestId("face-consent")).toHaveCount(0);
    await expect(page.getByTestId("door-method").getByRole("radio", { name: new RegExp("^" + d["guest.door.FACE"]!) })).toHaveAttribute("aria-checked", "true");
  });

  test("G8b 各自用手机（T20 第八次第 2 条）：A 同意、B 选密码 → A 再打开直接是密码，不再问、不能替 B 勾", async ({ page, browser, request }) => {
    await request.post("http://localhost:4020/__guest-count", { data: { phoneLast4: "1234", count: 2 } });
    const registerOn = async (p: typeof page, name: string, fresh: boolean) => {
      if (fresh) {
        await p.goto("/p/demo?room=101");
        await p.getByLabel(d["guest.match.phoneLast4"]!, { exact: true }).fill("1234");
        await p.getByRole("button", { name: d["guest.match.submit"] }).click();
        // 自己的手机：G2 自己同意（1.42.0 按手机问）
        await agreeG2(p, d);
      }
      await p.getByRole("button", { name: d["guest.list.start"] }).first().click();
      await chooseResidency(p, d);
      await p.getByTestId("doc-input").setInputFiles(DOC);
      await p.getByRole("button", { name: d["guest.doc.use"] }).click();
      await p.getByLabel(d["guest.fields.fullName"]!).fill(name);
      await p.getByRole("button", { name: d["guest.fields.submit"] }).click();
      await p.getByRole("button", { name: d["guest.selfie.start"] }).click();
      await p.getByRole("button", { name: d["guest.selfie.mockDone"] }).click();
    };
    // 手机 A：同意
    await page.goto("/p/demo?room=101");
    await page.getByLabel(d["guest.match.phoneLast4"]!, { exact: true }).fill("1234");
    await page.getByRole("button", { name: d["guest.match.submit"] }).click();
    await page.getByLabel(d["guest.setup.consent.agree"]!).check();
    await page.getByRole("button", { name: d["guest.setup.submitAgree"] }).click();
    await registerOn(page, "SAMPLE A", false);
    await page.getByTestId("face-consent").getByRole("button", { name: d["guest.faceConsent.submit"] }).click();
    // 手机 B：选密码
    const ctxB = await browser.newContext({ locale: "ja-JP" });
    const b = await ctxB.newPage();
    await registerOn(b, "SAMPLE B", true);
    await b.getByTestId("face-consent").getByRole("button", { name: d["guest.faceConsent.passcodeOne"], exact: true }).click();
    await expect(b.getByTestId("passcode-code")).toHaveText("7KQ2MX");
    await ctxB.close();
    // 手机 A 再打开：直接是密码
    await page.reload();
    await expect(page.getByRole("heading", { name: d["guest.done.title"] })).toBeVisible();
    await expect(page.getByTestId("face-consent")).toHaveCount(0);
    await expect(page.getByTestId("passcode-code")).toHaveText("7KQ2MX");
  });

  test("G8b：两个人只勾一个 → 写出谁没勾、主按钮换成「全員パスコードにする」→ 密码", async ({ page, request }) => {
    await request.post("http://localhost:4020/__guest-count", { data: { phoneLast4: "1234", count: 2 } });
    await page.goto("/p/demo?room=101");
    await page.getByLabel(d["guest.match.phoneLast4"]!, { exact: true }).fill("1234");
    await page.getByRole("button", { name: d["guest.match.submit"] }).click();
    await page.getByLabel(d["guest.setup.consent.agree"]!).check();
    await page.getByRole("button", { name: d["guest.setup.submitAgree"] }).click();
    for (const name of ["SAMPLE HANAKO", "SAMPLE TARO"]) {
      await page.getByRole("button", { name: d["guest.list.start"] }).first().click();
      await chooseResidency(page, d);
      await page.getByTestId("doc-input").setInputFiles(DOC);
      await page.getByRole("button", { name: d["guest.doc.use"] }).click();
      await page.getByLabel(d["guest.fields.fullName"]!).fill(name);
      await page.getByRole("button", { name: d["guest.fields.submit"] }).click();
      await page.getByRole("button", { name: d["guest.selfie.start"] }).click();
      await page.getByRole("button", { name: d["guest.selfie.mockDone"] }).click();
      // 自拍完马上问本人（单人版）：这里先不答，回一览（完成页的多人版兜底）
      await expect(page.getByTestId("face-consent")).toBeVisible();
      await page.getByTestId("wizard-back").click();
    }
    const fc = page.getByTestId("face-consent");
    await expect(fc).toBeVisible();
    // 默认都不勾；替别人勾要本人同意
    await expect(fc.getByRole("checkbox", { checked: true })).toHaveCount(0);
    await expect(fc).toContainText(d["guest.faceConsent.forOthers.title"]!);
    // 一个都没勾就按同意 → 提示要勾
    await fc.getByRole("button", { name: d["guest.faceConsent.submit"] }).click();
    await expect(fc.getByText(d["guest.faceConsent.needCheck"]!)).toBeVisible();
    // 勾一个 → 写出谁没勾，主按钮只有「全員パスコードにする」
    await fc.getByRole("listitem").filter({ hasText: "SAMPLE HANAKO" }).getByRole("checkbox").check();
    await expect(page.getByTestId("face-consent-mixed")).toContainText("SAMPLE TARO");
    await expect(fc.getByRole("button", { name: d["guest.faceConsent.submit"] })).toHaveCount(0);
    await shot(page, "ja-4b-face-consent-mixed");
    await fc.getByRole("button", { name: d["guest.faceConsent.allPasscode"] }).click();
    await expect(page.getByRole("heading", { name: d["guest.done.title"] })).toBeVisible();
    await expect(page.getByTestId("passcode-code")).toHaveText("7KQ2MX");
  });

  test("住客 OTP（契约 1.34.0）：选认证 App → 链接、二维码、密钥 → 输错 → 出新码 → 过 10 分钟自动重出 → 输对才改成 OTP → 本机不存密钥 → 换了终端重新登记 → 改回密码要确认", async ({ page, request }) => {
    await request.post("http://localhost:4020/__guest-otp", { data: { available: true } });
    await page.goto("/p/demo?room=101");
    await page.getByLabel(d["guest.match.phoneLast4"]!, { exact: true }).fill("1234");
    await page.getByRole("button", { name: d["guest.match.submit"] }).click();
    await page.getByLabel(d["guest.setup.consent.agree"]!).check();
    await page.getByRole("button", { name: d["guest.setup.submit"] }).click();
    await page.getByRole("button", { name: d["guest.list.start"] }).click();
    await chooseResidency(page, d);
    await page.getByTestId("doc-input").setInputFiles(DOC);
    await page.getByRole("button", { name: d["guest.doc.use"] }).click();
    await page.getByRole("button", { name: d["guest.fields.submit"] }).click();
    await page.getByRole("button", { name: d["guest.selfie.start"] }).click();
    await page.getByRole("button", { name: d["guest.selfie.mockDone"] }).click();
    await agreeFace(page, d);
    await expect(page.getByRole("heading", { name: d["guest.done.title"] })).toBeVisible();

    const door = page.getByTestId("door-method");
    const radio = (k: string) => door.getByRole("radio", { name: new RegExp("^" + d[k]!) });
    await expect(door.getByRole("radio")).toHaveCount(3);

    // 点了又不登记：还是刷脸
    await radio("guest.door.OTP").click();
    await expect(page.getByTestId("otp-qr")).toBeVisible();
    await page.getByTestId("otp-setup").getByRole("button", { name: d["guest.otp.cancel"] }).click();
    await expect(radio("guest.door.FACE")).toHaveAttribute("aria-checked", "true");
    await expect(page.getByRole("heading", { name: d["guest.done.arrival"] })).toBeVisible();

    await radio("guest.door.OTP").click();
    const link = page.getByTestId("otp-link");
    await expect(link).toBeVisible();
    await expect(page.getByTestId("otp-key-text")).toHaveText(/^([A-Z2-7]{4} )+[A-Z2-7]{1,4}$/);
    const first = await keyOf(page);
    // T11 12/20 18:02：URI 不常驻在链接上、不进页面地址
    await expect(page.locator('a[href^="otpauth:"]')).toHaveCount(0);
    expect(page.url()).not.toContain(first);
    await door.screenshot({ path: "test-results/screens/ja-6-otp-setup.png" });

    // 输错
    const wrong = String((Number(totp(first)) + 500_000) % 1_000_000).padStart(6, "0");
    await page.getByTestId("otp-code").fill(wrong);
    await page.getByRole("button", { name: d["guest.otp.confirm"] }).click();
    await expect(page.getByText(d["guest.otp.mismatch"]!)).toBeVisible();

    // 出新码：旧密钥作废
    await page.getByRole("button", { name: d["guest.otp.again"] }).click();
    await expect(page.getByText(d["guest.otp.renewed"]!)).toBeVisible();
    await expect.poll(() => keyOf(page)).not.toBe(first);
    const second = await keyOf(page);

    // 待确认的过了 10 分钟（T4 12/14）：输对了也不行，页面自己重新生成、说清楚
    await request.post("http://localhost:4020/__guest-otp", { data: { expirePending: true } });
    await page.getByTestId("otp-code").fill(totp(second));
    await page.getByRole("button", { name: d["guest.otp.confirm"] }).click();
    await expect(page.getByText(d["guest.otp.expired"]!)).toBeVisible();
    await expect.poll(() => keyOf(page)).not.toBe(second);
    const secret = await keyOf(page);

    // 输对（全角也收）→ 改成 OTP
    await page.getByTestId("otp-code").fill(totp(secret).replace(/\d/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0xfee0)));
    await page.getByRole("button", { name: d["guest.otp.confirm"] }).click();
    const done = page.getByTestId("otp-enrolled");
    await expect(done).toContainText(d["guest.otp.done"]!);
    await expect(done).toContainText(fill(d["guest.otp.step.entrance"]!, { room: "101" }));
    await expect(radio("guest.door.OTP")).toHaveAttribute("aria-checked", "true");
    await expect(page.getByRole("heading", { name: d["guest.done.arrival"] })).toHaveCount(0);
    await expect(page.getByTestId("otp-qr")).toHaveCount(0);
    await door.screenshot({ path: "test-results/screens/ja-7-otp-done.png" });

    // 本机不存密钥；重新打开还是 OTP，不再出二维码
    expect(await page.evaluate(() => JSON.stringify(localStorage) + JSON.stringify(sessionStorage))).not.toContain(secret);
    await page.reload();
    await expect(page.getByTestId("otp-enrolled")).toBeVisible();
    await expect(page.getByTestId("otp-qr")).toHaveCount(0);

    // 换了终端（平台推完已删密钥）：请住客重新登记，登记完回到用法
    await request.post("http://localhost:4020/__guest-otp", { data: { terminalReplaced: true } });
    await page.reload();
    await expect(page.getByTestId("otp-reenroll")).toContainText(d["guest.otp.reenroll"]!);
    await page.getByTestId("otp-reenroll").getByRole("button", { name: d["guest.otp.title"] }).click();
    await expect(page.getByTestId("otp-key-text")).toBeVisible();
    const third = await keyOf(page);
    expect(third).not.toBe(secret);
    await page.getByTestId("otp-code").fill(totp(third));
    await page.getByRole("button", { name: d["guest.otp.confirm"] }).click();
    await expect(page.getByTestId("otp-enrolled")).toBeVisible();

    // 改回密码要再确认一次（App 里的条目会作废）
    await radio("guest.door.PASSCODE").click();
    await expect(page.getByTestId("otp-switch")).toContainText(d["guest.otp.switchWarn"]!);
    await page.getByTestId("otp-switch").getByRole("button", { name: d["guest.otp.cancel"] }).click();
    await expect(radio("guest.door.OTP")).toHaveAttribute("aria-checked", "true");
    await radio("guest.door.PASSCODE").click();
    await page.getByRole("button", { name: d["guest.otp.switchYes"] }).click();
    await expect(page.getByTestId("passcode-code")).toHaveText("7KQ2MX");
  });

  test("物件相册（手机）：第一张在最上面、右下角 1 / 3、左右滑；按了看大图，← → 换、Esc 关、焦点回到刚才那张；视频不自动播放", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" }); // 换张不带动画，截图稳定
    await page.goto("/p/demo?room=101");
    const album = page.getByTestId("album");
    await expect(album.locator("img")).toHaveCount(3);
    await expect(album.getByText("外観")).toBeVisible();
    // 没有说明的那张：alt 用「物件名の写真（全 3枚中 3枚目）」
    await expect(album.getByRole("img", { name: fill(d["guest.portal.photoAlt"]!, { name: "デモハウス浅草", n: 3, total: 3 }) })).toHaveCount(1);
    await expect(album.locator(".album-count")).toHaveText("1 / 3");
    const strip = album.getByRole("region", { name: d["guest.portal.photos"] });
    await strip.evaluate((el) => el.scrollTo({ left: el.clientWidth, behavior: "instant" }));
    await expect(album.locator(".album-count")).toHaveText("2 / 3");
    // 不带 Referer（链接里有令牌）
    await expect(album.locator("img").first()).toHaveAttribute("referrerpolicy", "no-referrer");
    await shot(page, "ja-0-album");

    // 看大图：从第 2 张开
    await album.getByRole("button", { name: "リビング" }).click();
    const viewer = page.getByTestId("viewer");
    await expect(viewer).toBeVisible();
    await expect(viewer.locator(".viewer-count")).toContainText(fill(d["guest.portal.photoPos"]!, { n: 2, total: 3 }));
    await expect(viewer.getByText("リビング")).toBeVisible();
    await page.keyboard.press("ArrowRight");
    await expect(viewer.locator(".viewer-count")).toContainText(fill(d["guest.portal.photoPos"]!, { n: 3, total: 3 }));
    await page.screenshot({ path: "test-results/screens/ja-0-album-viewer.png" }); // 大图是整屏的，不用 fullPage
    await page.keyboard.press("ArrowLeft");
    await expect(viewer.locator(".viewer-count")).toContainText(fill(d["guest.portal.photoPos"]!, { n: 2, total: 3 }));
    await page.keyboard.press("ArrowRight");
    await expect(viewer.locator(".viewer-count")).toContainText(fill(d["guest.portal.photoPos"]!, { n: 3, total: 3 }));
    await page.keyboard.press("Escape");
    await expect(viewer).toHaveCount(0);
    // 关了：相册停在刚才那张，焦点也在那张
    await expect(album.locator(".album-count")).toHaveText("3 / 3");
    await expect(album.getByRole("button", { name: fill(d["guest.portal.photoAlt"]!, { name: "デモハウス浅草", n: 3, total: 3 }) })).toBeFocused();

    const video = page.getByTestId("intro-video").locator("video");
    await expect(video).toHaveAttribute("controls", "");
    await expect(video).toHaveAttribute("playsinline", "");
    await expect(video).toHaveAttribute("preload", "metadata");
    await expect(video).toHaveAttribute("poster", /poster\.jpg$/);
    expect(await video.evaluate((v: HTMLVideoElement) => v.autoplay || !v.paused)).toBe(false);
  });

  test("物件相册（电脑）：1 大 2 小、第三张写「ほか 5枚」；按了从第 3 张看大图，箭头换，× 关了焦点回到那格", async ({ page, request }) => {
    await request.post("http://localhost:4020/__media", { data: { photos: 8 } });
    await page.setViewportSize({ width: 1024, height: 800 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/p/demo?room=101");
    const album = page.getByTestId("album");
    await expect(album).toHaveClass(/album-grid n3/);
    await expect(album.locator("img")).toHaveCount(3);
    const more = album.getByRole("button", { name: new RegExp(fill(d["guest.portal.morePhotos"]!, { n: 5 })) });
    await expect(more).toBeVisible();
    await shot(page, "ja-0-album-pc");
    await more.click();
    const viewer = page.getByTestId("viewer");
    await expect(viewer.locator(".viewer-count")).toContainText(fill(d["guest.portal.photoPos"]!, { n: 3, total: 8 }));
    await viewer.getByRole("button", { name: d["guest.portal.viewerNext"] }).click();
    await expect(viewer.locator(".viewer-count")).toContainText(fill(d["guest.portal.photoPos"]!, { n: 4, total: 8 }));
    await expect(viewer.getByRole("img", { name: fill(d["guest.portal.photoAlt"]!, { name: "デモハウス浅草", n: 4, total: 8 }) })).toBeVisible();
    await page.screenshot({ path: "test-results/screens/ja-0-album-pc-viewer.png" });
    await viewer.getByRole("button", { name: d["guest.portal.viewerClose"] }).click();
    await expect(viewer).toHaveCount(0);
    await expect(more).toBeFocused();
  });

  test("相册、视频的签名地址过期了（页面开久了）：悄悄再取一次门户换新地址，照常显示；真坏的图只重取一次", async ({ page, request }) => {
    const fetches = async () => ((await (await request.get("http://localhost:4020/__portal-fetches")).json()) as { count: number }).count;
    // 第 2 张、视频的地址只有第一次取门户时签的那份过期
    await request.post("http://localhost:4020/__media", { data: { expire: [1, "video"] } });
    await page.goto("/p/demo?room=101");
    const album = page.getByTestId("album");
    await album.getByRole("region").evaluate((el) => el.scrollTo({ left: el.clientWidth, behavior: "instant" }));
    await expect.poll(fetches).toBe(2);
    await expect(album.getByText(d["guest.portal.photoFailed"]!)).toHaveCount(0);
    await expect(album.locator("img")).toHaveCount(3);
    await expect.poll(() => album.locator("img").nth(1).evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true);
    await expect(page.getByTestId("intro-video").locator("video")).toHaveAttribute("src", /sig=2$/);

    // 真坏的图：再取一次还是坏，就写一句，不再重取
    await request.post("http://localhost:4020/__reset");
    await request.post("http://localhost:4020/__media", { data: { broken: [0] } });
    await page.goto("/p/demo?room=101");
    await expect(album.getByText(d["guest.portal.photoFailed"]!)).toBeVisible();
    await expect.poll(fetches).toBe(2);
    await page.waitForTimeout(800);
    expect(await fetches()).toBe(2);
  });

  test("物件相册：没有照片时整块不出（物件名在最上面）；读不出来的那张写一句，不挡登记", async ({ page, request }) => {
    await request.post("http://localhost:4020/__media", { data: { photos: 0, video: false } });
    await page.goto("/p/demo");
    await expect(page.getByRole("heading", { level: 1, name: "デモハウス浅草" })).toBeVisible();
    await expect(page.getByTestId("album")).toHaveCount(0);
    await expect(page.getByTestId("intro-video")).toHaveCount(0);
    await expect(page.locator(".intro > :first-child")).toHaveClass(/title/);

    await request.post("http://localhost:4020/__media", { data: { photos: 2, broken: [0] } });
    await page.goto("/p/demo?room=101");
    const album = page.getByTestId("album");
    await expect(album.getByText(d["guest.portal.photoFailed"]!)).toBeVisible();
    await expect(album.locator("img")).toHaveCount(1);
    await page.getByLabel(d["guest.match.phoneLast4"]!, { exact: true }).fill("1234");
    await page.getByRole("button", { name: d["guest.match.submit"] }).click();
    await expect(page.getByLabel(d["guest.setup.consent.agree"]!)).toBeVisible();
  });

  test("证件有反光可以就用这张；在留卡连续 2 次读不出 → 请联系运营方", async ({ page, request }) => {
    await request.post("http://localhost:4020/__guest-count", { data: { phoneLast4: "5678", count: 2 } });
    await page.goto("/p/demo?room=102");
    await page.getByLabel(d["guest.match.phoneLast4"]!, { exact: true }).fill("5678");
    await page.getByRole("button", { name: d["guest.match.submit"] }).click();
    await page.getByLabel(d["guest.match.confirmationCode"]!).fill("HMBBB22222");
    await page.getByRole("button", { name: d["guest.match.submit"] }).click();
    await page.getByLabel(d["guest.setup.consent.agree"]!).check();
    await page.getByRole("button", { name: d["guest.setup.submitAgree"] }).click();

    // 第 1 位：护照，第一次识别有反光（轻微问题，平台照样接受）→ 就用这张
    await page.getByRole("button", { name: d["guest.list.start"] }).first().click();
    await chooseResidency(page, d);
    await page.getByTestId("doc-input").setInputFiles(DOC);
    await page.getByRole("button", { name: d["guest.doc.use"] }).click();
    await expect(page.getByText(d["guest.doc.issue.GLARE"]!)).toBeVisible();
    await expect(page.getByText(d["guest.doc.issue.OCCLUDED"]!)).toBeVisible();
    await shot(page, "ja-soft-issue");
    await page.getByRole("button", { name: d["guest.doc.useAnyway"] }).click();
    await expect(page.getByRole("heading", { name: d["guest.fields.title"] })).toBeVisible();
    await expect(page.getByLabel(d["guest.fields.fullName"]!)).toHaveValue("SAMPLE GUEST 1");
    await page.getByRole("button", { name: d["guest.fields.submit"] }).click();
    await page.getByRole("button", { name: d["guest.selfie.start"] }).click();
    await page.getByRole("button", { name: d["guest.selfie.mockDone"] }).click();
    await agreeFace(page, d);

    // 第 2 位：在留卡（模拟服务器一直读不出）
    await expect(page.getByText(fill(d["guest.list.progress"]!, { done: 1, total: 2 }))).toBeVisible();
    await page.getByRole("button", { name: d["guest.list.start"] }).click();
    await chooseResidency(page, d, true);
    await page.getByRole("button", { name: d["guest.doc.RESIDENCE_CARD"] }).click();
    await page.getByTestId("doc-input").setInputFiles(DOC);
    await page.getByRole("button", { name: d["guest.doc.use"] }).click();
    await expect(page.getByText(d["error.DOCUMENT_UNREADABLE_RETAKE"]!)).toBeVisible();
    await page.getByTestId("doc-input").setInputFiles(DOC);
    await page.getByRole("button", { name: d["guest.doc.use"] }).click();
    await expect(page.getByRole("heading", { name: d["guest.problem.docUnreadable.title"] })).toBeVisible();
    await shot(page, "ja-unreadable-contact");
    // 回列表再进来，还是请联系运营方（次数存在手机上）
    await page.getByRole("button", { name: d["guest.problem.otherGuests"], exact: true }).click();
    await page.getByRole("button", { name: d["guest.list.continue"] }).click();
    await expect(page.getByRole("heading", { name: d["guest.problem.docUnreadable.title"] })).toBeVisible();
  });

  test("日本居住者：运転免許証，住址必填", async ({ page }) => {
    await page.goto("/p/demo?room=101");
    await page.getByLabel(d["guest.match.phoneLast4"]!, { exact: true }).fill("1234");
    await page.getByRole("button", { name: d["guest.match.submit"] }).click();
    await page.getByLabel(d["guest.setup.consent.agree"]!).check();
    await page.getByRole("button", { name: d["guest.setup.submitAgree"] }).click();
    await page.getByRole("button", { name: d["guest.list.start"] }).click();
    await chooseResidency(page, d, true);
    await page.getByRole("button", { name: d["guest.doc.DRIVERS_LICENSE"] }).click();
    await page.getByTestId("doc-input").setInputFiles(DOC);
    await page.getByRole("button", { name: d["guest.doc.use"] }).click();
    // 驾照上没有国籍（识别草稿不给）→ 先填 JPN 并标出来；住址没把握 → 也标出来
    await expect(page.getByText(d["guest.fields.checkThis"]!)).toHaveCount(2);
    await expect(page.getByLabel(d["guest.fields.nationality"]!)).toHaveValue("JPN");
    await expect(page.getByLabel(d["guest.fields.terminalLanguage"]!)).toHaveValue("ja");
    await page.getByLabel(d["guest.fields.address"]!).fill("");
    await page.getByRole("button", { name: d["guest.fields.submit"] }).click();
    await expect(page.getByText(d["guest.fields.invalid"]!)).toBeVisible();
    await page.getByLabel(d["guest.fields.address"]!).fill("東京都台東区1-1（見本）");
    await page.getByRole("button", { name: d["guest.fields.submit"] }).click();
    await page.getByRole("button", { name: d["guest.selfie.start"] }).click();
    await page.getByRole("button", { name: d["guest.selfie.mockDone"] }).click();
    await agreeFace(page, d);
    await expect(page.getByRole("heading", { name: d["guest.done.title"] })).toBeVisible();
  });

  test("同意书在页面打开期间更新了 → 提示重新同意，换成新版本", async ({ page, request }) => {
    await page.goto("/p/demo?room=101");
    await page.getByLabel(d["guest.match.phoneLast4"]!, { exact: true }).fill("1234");
    await page.getByRole("button", { name: d["guest.match.submit"] }).click();
    // 法5（T20 G2）：先要点，全文折起来；点开才看得到正本
    await expect(page.getByTestId("consent-summary")).toContainText(fill(d["guest.setup.summary.whoValue"]!, { name: "DEMO STAY" }));
    await expect(page.getByRole("heading", { name: "宿泊者登録に関する同意書（見本）" })).toBeHidden();
    await page.getByText(/全文を読む/).click();
    await expect(page.getByRole("heading", { name: "宿泊者登録に関する同意書（見本）" })).toBeVisible();
    await request.post("http://localhost:4020/__consent-version", { data: { version: "2026-12-01" } });
    await page.getByLabel(d["guest.setup.consent.agree"]!).check();
    await page.getByRole("button", { name: d["guest.setup.submitAgree"] }).click();
    await expect(page.getByText(d["guest.setup.consent.updated"]!)).toBeVisible();
    await expect(page.getByLabel(d["guest.setup.consent.agree"]!)).not.toBeChecked();
    await page.getByLabel(d["guest.setup.consent.agree"]!).check();
    await page.getByRole("button", { name: d["guest.setup.submitAgree"] }).click();
    await expect(page.getByTestId("guest-list")).toBeVisible();
  });

  test("比对时说证件上没找到人脸 → 回到拍证件，重拍后完成", async ({ page }) => {
    await page.goto("/p/demo?room=101");
    await page.getByLabel(d["guest.match.phoneLast4"]!, { exact: true }).fill("1234");
    await page.getByRole("button", { name: d["guest.match.submit"] }).click();
    await page.getByLabel(d["guest.setup.consent.agree"]!).check();
    await page.getByRole("button", { name: d["guest.setup.submitAgree"] }).click();
    await page.getByRole("button", { name: d["guest.list.start"] }).click();
    await chooseResidency(page, d);
    await page.getByTestId("doc-input").setInputFiles(DOC);
    await page.getByRole("button", { name: d["guest.doc.use"] }).click();
    await page.getByLabel(d["guest.fields.fullName"]!).fill("SAMPLE NOFACE");
    await page.getByRole("button", { name: d["guest.fields.submit"] }).click();
    await page.getByRole("button", { name: d["guest.selfie.start"] }).click();
    await page.getByRole("button", { name: d["guest.selfie.mockDone"] }).click();
    // 回到拍证件，说明原因
    await expect(page.getByText(d["guest.doc.retakeForFace"]!)).toBeVisible();
    await shot(page, "ja-retake-for-face");
    await page.getByTestId("doc-input").setInputFiles(DOC);
    await page.getByRole("button", { name: d["guest.doc.use"] }).click();
    await page.getByLabel(d["guest.fields.fullName"]!).fill("SAMPLE NOFACE");
    await page.getByRole("button", { name: d["guest.fields.submit"] }).click();
    await page.getByRole("button", { name: d["guest.selfie.start"] }).click();
    await page.getByRole("button", { name: d["guest.selfie.mockDone"] }).click();
    await agreeFace(page, d);
    await expect(page.getByRole("heading", { name: d["guest.done.title"] })).toBeVisible();
  });

  test("比对两次不过（E5）→ 回到列表：写「運営者の確認待ち」、不再出「続きから」", async ({ page, request }) => {
    await request.post("http://localhost:4020/__guest-count", { data: { phoneLast4: "1234", count: 2 } });
    await page.goto("/p/demo?room=101");
    await page.getByLabel(d["guest.match.phoneLast4"]!, { exact: true }).fill("1234");
    await page.getByRole("button", { name: d["guest.match.submit"] }).click();
    await page.getByLabel(d["guest.setup.consent.agree"]!).check();
    await page.getByRole("button", { name: d["guest.setup.submitAgree"] }).click();
    await page.getByRole("button", { name: d["guest.list.start"] }).first().click();
    await chooseResidency(page, d);
    await page.getByTestId("doc-input").setInputFiles(DOC);
    await page.getByRole("button", { name: d["guest.doc.use"] }).click();
    await page.getByLabel(d["guest.fields.fullName"]!).fill("SAMPLE FAIL");
    await page.getByRole("button", { name: d["guest.fields.submit"] }).click();
    await page.getByRole("button", { name: d["guest.selfie.start"] }).click();
    await page.getByRole("button", { name: d["guest.selfie.mockDone"] }).click();
    await page.getByRole("button", { name: d["guest.selfie.again"] }).click();
    await page.getByRole("button", { name: d["guest.selfie.mockDone"] }).click();
    const fm = page.getByTestId("problem-face-mismatch");
    await expect(fm).toBeVisible();
    // 框里不再套框
    expect(await fm.evaluate((el) => getComputedStyle(el).borderTopWidth)).toBe("0px");
    await fm.getByRole("button", { name: d["guest.problem.otherGuests"] }).click();
    const first = page.locator(".guest-slots li").first();
    await expect(first.locator(".badge")).toHaveText(d["guest.status.waitOperator"]!);
    await expect(first.getByRole("button")).toHaveCount(0);
  });

  test("別の予約に切り替える：问一次 → 回到对预约（带 t= 的从地址拿掉）→ 再对上前一笔能接着做", async ({ page, request }) => {
    await request.post("http://localhost:4020/__guest-count", { data: { phoneLast4: "1234", count: 2 } });
    await page.goto("/p/demo?room=101&t=LINKTOKEN0001");
    await page.getByLabel(d["guest.match.phoneLast4"]!, { exact: true }).fill("1234");
    await page.getByRole("button", { name: d["guest.match.submit"] }).click();
    await page.getByLabel(d["guest.setup.consent.agree"]!).check();
    await page.getByRole("button", { name: d["guest.setup.submitAgree"] }).click();
    await expect(page.getByTestId("guest-list")).toBeVisible();
    await page.getByRole("button", { name: d["guest.switch.link"] }).click();
    // 先问一次；「やめる」回去
    await page.getByTestId("switch-reservation").getByRole("button", { name: d["common.cancel"] }).click();
    await expect(page.getByTestId("guest-list")).toBeVisible();
    await page.getByRole("button", { name: d["guest.switch.link"] }).click();
    await page.getByTestId("switch-reservation").getByRole("button", { name: d["guest.switch.yes"] }).click();
    await expect(page.getByText(d["guest.switch.notice"]!)).toBeVisible();
    await expect(page.getByLabel(d["guest.match.phoneLast4"]!, { exact: true })).toBeVisible();
    expect(new URL(page.url()).searchParams.get("t")).toBeNull();
    expect(new URL(page.url()).searchParams.get("room")).toBe("101");
    // 这台手机忘了那一笔：重新打开也是对预约
    await page.reload();
    await expect(page.getByLabel(d["guest.match.phoneLast4"]!, { exact: true })).toBeVisible();
    // 再对上前一笔：是新的会话，1.42.0 起同意书按会话记（CR-20261224-1702）→ 再同意一次 G2，然后到一览
    await page.getByLabel(d["guest.match.phoneLast4"]!, { exact: true }).fill("1234");
    await page.getByRole("button", { name: d["guest.match.submit"] }).click();
    await agreeG2(page, d);
    await expect(page.getByTestId("guest-list")).toBeVisible();
  });

  test("住址点错能退回去（ISSUE-0953）：传证件之前不建住客；传了以后不再出「住所の選択に戻る」", async ({ page }) => {
    let creates = 0;
    page.on("request", (r) => {
      if (r.method() === "POST" && /\/v1\/public\/guest\/guests$/.test(r.url())) creates += 1;
    });
    await page.goto("/p/demo?room=101");
    await page.getByLabel(d["guest.match.phoneLast4"]!, { exact: true }).fill("1234");
    await page.getByRole("button", { name: d["guest.match.submit"] }).click();
    await page.getByLabel(d["guest.setup.consent.agree"]!).check();
    await page.getByRole("button", { name: d["guest.setup.submitAgree"] }).click();
    await page.getByRole("button", { name: d["guest.list.start"] }).click();
    // 点错：「日本に住所がある」→ 证件种类 → 退回
    await chooseResidency(page, d, true);
    await expect(page.getByRole("heading", { name: d["guest.doc.chooseTitle"] })).toBeVisible();
    // 左上角只有一个：回上一步（T20 第 1 节）
    await expect(page.getByTestId("wizard-back")).toHaveText("← " + d["guest.wizard.backToResidency"]);
    await page.getByTestId("wizard-back").click();
    await expect(page.getByRole("heading", { name: d["guest.residency.title"] })).toBeVisible();
    // 改选「ない」→ 护照那屏也能退回
    await chooseResidency(page, d);
    await expect(page.getByTestId("wizard-back")).toHaveText("← " + d["guest.wizard.backToResidency"]);
    expect(creates).toBe(0);
    // 最下面「あとで続ける（一覧に戻る）」→ 再进来：还是从住址开始（平台上没有这位）
    await page.getByRole("button", { name: d["guest.wizard.later"] }).click();
    await page.getByRole("button", { name: d["guest.list.start"] }).click();
    await expect(page.getByRole("heading", { name: d["guest.residency.title"] })).toBeVisible();
    await chooseResidency(page, d);
    // 传第一张证件时才建
    await page.getByTestId("doc-input").setInputFiles(DOC);
    await page.getByRole("button", { name: d["guest.doc.use"] }).click();
    await expect(page.getByRole("heading", { name: d["guest.fields.title"] })).toBeVisible();
    expect(creates).toBe(1);
    // 核对内容那一步左上角是「書類を撮り直す」；传过以后回到拍证件，左上角不再是住址（要从头再来，CR-20261224-1028）
    await expect(page.getByTestId("wizard-back")).toHaveText("← " + d["guest.doc.retake"]);
    await page.getByTestId("wizard-back").click();
    await expect(page.getByTestId("doc-input")).toBeAttached();
    // 传过证件以后「住所の答えに戻る」→ 从头再来（G13，1.41.0 restart）
    await expect(page.getByTestId("wizard-back")).toHaveText("← " + d["guest.wizard.backToResidency"]);
    await page.getByTestId("wizard-back").click();
    await expect(page.getByTestId("restart")).toBeVisible();
    await page.getByTestId("restart").getByRole("button", { name: d["guest.restart.button"] }).click();
    await chooseResidency(page, d, true);
    await expect(page.getByRole("heading", { name: d["guest.doc.chooseTitle"] })).toBeVisible();
    expect(creates).toBe(1);
  });

  test("人数按预约（CR-20261224-1247）：同意页只显示人数、没有加减；完成页没有「宿泊者を追加」；房东首页能回到登记", async ({ page, request }) => {
    await request.post("http://localhost:4020/__guest-count", { data: { phoneLast4: "1234", count: 2 } });
    await page.goto("/p/demo?room=101");
    await page.getByLabel(d["guest.match.phoneLast4"]!, { exact: true }).fill("1234");
    await page.getByRole("button", { name: d["guest.match.submit"] }).click();
    await expect(page.getByTestId("setup-count")).toHaveText(fill(d["guest.setup.count"]!, { n: 2 }));
    await expect(page.getByRole("combobox")).toHaveCount(1); // 只有语言
    await page.getByLabel(d["guest.setup.consent.agree"]!).check();
    await page.getByRole("button", { name: d["guest.setup.submitAgree"] }).click();
    await expect(page.locator(".guest-slots li")).toHaveCount(2);
    const register = async () => {
      await page.getByRole("button", { name: d["guest.list.start"] }).first().click();
      await chooseResidency(page, d);
      await page.getByTestId("doc-input").setInputFiles(DOC);
      await page.getByRole("button", { name: d["guest.doc.use"] }).click();
      await page.getByRole("button", { name: d["guest.fields.submit"] }).click();
      await page.getByRole("button", { name: d["guest.selfie.start"] }).click();
      await page.getByRole("button", { name: d["guest.selfie.mockDone"] }).click();
      await agreeFace(page, d);
    };
    await register();
    await register();
    await expect(page.getByRole("heading", { name: d["guest.done.title"] })).toBeVisible();
    await expect(page.getByTestId("done-count")).toContainText(d["guest.done.count.two"]!);
    await expect(page.getByRole("button", { name: "宿泊者を追加" })).toHaveCount(0);
    // 「ほかの物件も見る」是链接；去房东首页再回来
    await expect(page.getByRole("button", { name: d["guest.done.otherProperties"] })).toHaveCount(0);
    await page.getByRole("link", { name: d["guest.done.otherProperties"] }).click();
    await expect(page.getByTestId("tenant-home")).toBeVisible();
    const backLink = page.getByRole("link", { name: d["portal.backToRegistration"] });
    expect((await backLink.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await backLink.click();
    await expect(page.getByRole("heading", { name: d["guest.done.title"] })).toBeVisible();
    // 别的地址不认（不做开放跳转）
    await page.goto("/t/demo?back=" + encodeURIComponent("https://example.com/"));
    await expect(page.getByTestId("tenant-home")).toBeVisible();
    await expect(page.getByRole("link", { name: d["portal.backToRegistration"] })).toHaveCount(0);
  });

  test("预约里没有人数（日历读进来的，CR-1247 第 4 条）：照样能登记，后面一直留一格；不算全员登记完", async ({ page, request }) => {
    await request.post("http://localhost:4020/__guest-count", { data: { phoneLast4: "1234", count: null } });
    await page.goto("/p/demo?room=101");
    await page.getByLabel(d["guest.match.phoneLast4"]!, { exact: true }).fill("1234");
    await page.getByRole("button", { name: d["guest.match.submit"] }).click();
    await expect(page.getByTestId("setup-count")).toHaveCount(0);
    await page.getByLabel(d["guest.setup.consent.agree"]!).check();
    await page.getByRole("button", { name: d["guest.setup.submitAgree"] }).click();
    // 还没登记：「泊まる方は、お一人ずつ登録が必要です。」
    await expect(page.getByTestId("list-sub")).toHaveText(d["guest.list.eachRegisters"]!);
    await page.getByRole("button", { name: d["guest.list.start"] }).click();
    await chooseResidency(page, d);
    await page.getByTestId("doc-input").setInputFiles(DOC);
    await page.getByRole("button", { name: d["guest.doc.use"] }).click();
    await page.getByRole("button", { name: d["guest.fields.submit"] }).click();
    await page.getByRole("button", { name: d["guest.selfie.start"] }).click();
    await page.getByRole("button", { name: d["guest.selfie.mockDone"] }).click();
    await agreeFace(page, d);
    // 不是完成页；第 2 格「ほかに泊まる方がいるとき」
    await expect(page.getByTestId("guest-list")).toBeVisible();
    await expect(page.locator(".guest-slots li")).toHaveCount(2);
    await expect(page.locator(".guest-slots li").nth(1)).toContainText(d["guest.list.someoneElse"]!);
    // 登记完了：「準備ができると、このページにドアの開け方が表示されます。」
    await expect(page.getByTestId("list-sub")).toHaveText(d["guest.list.noCount"]!);
  });

  test("自拍那一步回上一步：「内容の確認に戻る」，填好的还在；换一步回到最上面", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await page.goto("/p/demo?room=101");
    await page.getByLabel(d["guest.match.phoneLast4"]!, { exact: true }).fill("1234");
    await page.getByRole("button", { name: d["guest.match.submit"] }).click();
    await page.getByLabel(d["guest.setup.consent.agree"]!).check();
    await page.getByRole("button", { name: d["guest.setup.submitAgree"] }).click();
    await page.getByRole("button", { name: d["guest.list.start"] }).click();
    await chooseResidency(page, d);
    await page.getByTestId("doc-input").setInputFiles(DOC);
    await page.getByRole("button", { name: d["guest.doc.use"] }).click();
    await page.getByLabel(d["guest.fields.fullName"]!).fill("SAMPLE BACK");
    await page.getByRole("button", { name: d["guest.fields.submit"] }).click();
    await expect(page.getByRole("heading", { name: d["guest.selfie.title"] })).toBeVisible();
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    await expect(page.getByTestId("wizard-back")).toHaveText("← " + d["guest.wizard.backToFields"]);
    await page.getByTestId("wizard-back").click();
    await expect(page.getByLabel(d["guest.fields.fullName"]!)).toHaveValue("SAMPLE BACK");
    // 读到了的证件：退回来也写「…から読み取った内容です」，不写「読み取れなかった」（T20 第十次）
    await expect(page.getByText(fill(d["guest.fields.fromDoc"]!, { doc: d["guest.doc.PASSPORT"]! }))).toBeVisible();
    await expect(page.getByText(d["guest.fields.manual"]!)).toHaveCount(0);
    // 核对内容最下面「住所の答えや書類をまちがえたとき」→ G13；自己的登记不出「ご一緒の方が…」；「一覧に戻る」什么都不删
    await page.getByRole("button", { name: d["guest.fields.wrongChoice"] }).click();
    await expect(page.getByTestId("restart")).toBeVisible();
    await expect(page.getByTestId("restart-others")).toHaveCount(0);
    await page.getByTestId("restart").getByRole("button", { name: d["guest.wizard.back"] }).click();
    await expect(page.getByRole("button", { name: d["guest.list.continue"] })).toBeVisible();
  });

  test("手机自带的「返回」：登记里一步一步往回退，不会一下退出整个登记（T20 第 1 节）", async ({ page }) => {
    await page.goto("/p/demo?room=101");
    await page.getByLabel(d["guest.match.phoneLast4"]!, { exact: true }).fill("1234");
    await page.getByRole("button", { name: d["guest.match.submit"] }).click();
    await page.getByLabel(d["guest.setup.consent.agree"]!).check();
    await page.getByRole("button", { name: d["guest.setup.submitAgree"] }).click();
    await page.getByRole("button", { name: d["guest.list.start"] }).click();
    await chooseResidency(page, d);
    await page.getByTestId("doc-input").setInputFiles(DOC);
    await page.getByRole("button", { name: d["guest.doc.use"] }).click();
    await page.getByLabel(d["guest.fields.fullName"]!).fill("SAMPLE HISTORY");
    await page.getByRole("button", { name: d["guest.fields.submit"] }).click();
    await expect(page.getByRole("heading", { name: d["guest.selfie.title"] })).toBeVisible();
    // 自拍 → 核对内容（填好的还在）
    await page.goBack();
    await expect(page.getByLabel(d["guest.fields.fullName"]!)).toHaveValue("SAMPLE HISTORY");
    // 核对内容 → 拍证件
    await page.goBack();
    await expect(page.getByTestId("doc-input")).toBeAttached();
    // 拍证件（传过了）→ 从头再来（G13，这里什么都不删）→ 一览（还在登记页上）
    await page.goBack();
    await expect(page.getByTestId("restart")).toBeVisible();
    await page.goBack();
    await expect(page.getByTestId("guest-list")).toBeVisible();
    expect(new URL(page.url()).pathname).toBe("/p/demo");
  });

  test("各自用手机登记（老板 12:46，T20 第 2、3 节）：自己登完写「あなたの登録が終わりました」「あと1名」；リンクを送る；另一台登完，这台回来自动变完成", async ({ page, browser, request, context, browserName }) => {
    test.skip(browserName === "webkit", "剪贴板权限只有 Chromium 能给（WebKit 不认 clipboard-write）");
    await request.post("http://localhost:4020/__guest-count", { data: { phoneLast4: "1234", count: 2 } });
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    const registerOn = async (p: typeof page, name: string, fresh: boolean) => {
      if (fresh) {
        await p.goto("/p/demo?room=101");
        await p.getByLabel(d["guest.match.phoneLast4"]!, { exact: true }).fill("1234");
        await p.getByRole("button", { name: d["guest.match.submit"] }).click();
        // 自己的手机：G2 自己同意（1.42.0 按手机问）
        await agreeG2(p, d);
      }
      await p.getByRole("button", { name: d["guest.list.start"] }).first().click();
      await chooseResidency(p, d);
      await p.getByTestId("doc-input").setInputFiles(DOC);
      await p.getByRole("button", { name: d["guest.doc.use"] }).click();
      await p.getByLabel(d["guest.fields.fullName"]!).fill(name);
      await p.getByRole("button", { name: d["guest.fields.submit"] }).click();
      await p.getByRole("button", { name: d["guest.selfie.start"] }).click();
      await p.getByRole("button", { name: d["guest.selfie.mockDone"] }).click();
    };
    // 手机 A：还没登记时的标题
    await page.goto("/p/demo?room=101");
    await page.getByLabel(d["guest.match.phoneLast4"]!, { exact: true }).fill("1234");
    await page.getByRole("button", { name: d["guest.match.submit"] }).click();
    await page.getByLabel(d["guest.setup.consent.agree"]!).check();
    await page.getByRole("button", { name: d["guest.setup.submitAgree"] }).click();
    await expect(page.getByTestId("guest-list").getByRole("heading", { level: 1 })).toHaveText(fill(d["guest.list.titleCount"]!, { n: 2 }));
    // 进一览时在最上面（T20 第八次第 1 条）
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    await expect(page.getByTestId("list-sub")).toHaveText(d["guest.list.sub"]!);
    // リンクを送る（这个浏览器没有分享 → 复制）
    await page.getByTestId("share-link").getByRole("button", { name: d["guest.share.button"] }).click();
    await expect(page.getByTestId("share-link").getByRole("status")).toHaveText(d["guest.share.copied"]!);
    expect(await page.evaluate(() => navigator.clipboard.readText())).toContain("/p/demo?room=101");
    // 手机 A 登记自己
    await registerOn(page, "SAMPLE A", false);
    // 自拍过了马上问本人（G8b 单人版）
    await agreeFace(page, d);
    await expect(page.getByTestId("guest-list").getByRole("heading", { level: 1 })).toHaveText(d["guest.list.mineDone"]!);
    await expect(page.getByTestId("list-sub")).toHaveText(d["guest.list.remaining.one"]!);
    // 自己登完：下一位的「登録する」是白底，「リンクを送る」是绿色（T20 第八次随手 4）
    await expect(page.getByRole("button", { name: d["guest.list.start"] })).toHaveClass(/secondary/);
    await expect(page.getByTestId("share-link").getByRole("button")).toHaveClass(/primary/);
    await shot(page, "ja-g3-mine-done");
    // 手机 B 登记自己 → 全员完成
    const ctxB = await browser.newContext({ locale: "ja-JP" });
    const b = await ctxB.newPage();
    await registerOn(b, "SAMPLE B", true);
    await agreeFace(b, d);
    await expect(b.getByRole("heading", { name: d["guest.done.title"] })).toBeVisible();
    await ctxB.close();
    // 手机 A 回到这一页（重新亮起）→ 自动取最新的 → 完成页
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect(page.getByRole("heading", { name: d["guest.done.title"] })).toBeVisible();
  });

  test("G4 替别人登记（CR-20261224-1702）：这台手机登记了本人以后，再加的人先勾「同意を得ました」；没勾就选住址 → 提示", async ({ page, request }) => {
    await request.post("http://localhost:4020/__guest-count", { data: { phoneLast4: "1234", count: 2 } });
    await page.goto("/p/demo?room=101");
    await page.getByLabel(d["guest.match.phoneLast4"]!, { exact: true }).fill("1234");
    await page.getByRole("button", { name: d["guest.match.submit"] }).click();
    await agreeG2(page, d);
    // 第 1 位是本人：没有 G4
    await page.getByRole("button", { name: d["guest.list.start"] }).first().click();
    await expect(page.getByRole("heading", { name: d["guest.residency.title"] })).toBeVisible();
    await expect(page.getByTestId("proxy")).toHaveCount(0);
    await chooseResidency(page, d);
    await page.getByTestId("doc-input").setInputFiles(DOC);
    await page.getByRole("button", { name: d["guest.doc.use"] }).click();
    await page.getByLabel(d["guest.fields.fullName"]!).fill("SAMPLE ME");
    await page.getByRole("button", { name: d["guest.fields.submit"] }).click();
    await page.getByRole("button", { name: d["guest.selfie.start"] }).click();
    await page.getByRole("button", { name: d["guest.selfie.mockDone"] }).click();
    await agreeFace(page, d);
    // 第 2 位：G4，一开始不勾
    await page.getByRole("button", { name: d["guest.list.start"] }).first().click();
    const g4 = page.getByTestId("proxy");
    await expect(g4.getByRole("heading", { level: 1 })).toHaveText(fill(d["guest.proxy.title"]!, { who: fill(d["guest.list.guestN"]!, { n: 2 }) }));
    await expect(g4.getByRole("checkbox")).not.toBeChecked();
    await expect(g4).toContainText(d["guest.proxy.agree.child"]!);
    // 没勾就选住址：提示，不往下走
    await g4.getByRole("button", { name: d["guest.proxy.no"] }).click();
    await expect(g4.getByRole("alert")).toHaveText(d["guest.proxy.needCheck"]!);
    await expect(page.getByTestId("doc-input")).toHaveCount(0);
    await shot(page, "ja-g4-proxy");
    // 「内容をもう一度読む」：同意书全文
    await g4.getByText(d["guest.proxy.readAgain"]!).click();
    await expect(g4.locator(".consent-body")).toBeVisible();
    await g4.getByRole("checkbox").check();
    await expect(g4.getByRole("alert")).toHaveCount(0);
    await g4.getByRole("button", { name: d["guest.proxy.no"] }).click();
    await page.getByTestId("doc-input").setInputFiles(DOC);
    await page.getByRole("button", { name: d["guest.doc.use"] }).click();
    // 平台收了 consentByProxy: true（没送的话模拟服务器回 422 byProxy）
    await expect(page.getByRole("heading", { name: d["guest.fields.title"] })).toBeVisible();
  });

  test("G4：这台手机没记着本人（以前登记的、存储被清了）→ 传证件时平台回 byProxy → 回到 G4 先勾", async ({ page, request }) => {
    await request.post("http://localhost:4020/__guest-count", { data: { phoneLast4: "1234", count: 2 } });
    await page.goto("/p/demo?room=101");
    await page.getByLabel(d["guest.match.phoneLast4"]!, { exact: true }).fill("1234");
    await page.getByRole("button", { name: d["guest.match.submit"] }).click();
    await agreeG2(page, d);
    await page.getByRole("button", { name: d["guest.list.start"] }).first().click();
    await chooseResidency(page, d);
    await page.getByTestId("doc-input").setInputFiles(DOC);
    await page.getByRole("button", { name: d["guest.doc.use"] }).click();
    await page.getByRole("button", { name: d["guest.fields.submit"] }).click();
    await page.getByRole("button", { name: d["guest.selfie.start"] }).click();
    await page.getByRole("button", { name: d["guest.selfie.mockDone"] }).click();
    await agreeFace(page, d);
    // 回到一览（登记结束时会退掉自己压的那层历史，等它退完再 reload）
    await expect(page.getByTestId("guest-list")).toBeVisible();
    // 页面忘了谁是本人（令牌还在）
    await page.evaluate(() => {
      for (const k of Object.keys(localStorage)) {
        if (!k.startsWith("fs.guest.")) continue;
        const v = JSON.parse(localStorage.getItem(k) ?? "null");
        if (v && typeof v === "object" && "principalGuestId" in v) {
          delete v.principalGuestId;
          localStorage.setItem(k, JSON.stringify(v));
        }
      }
    });
    await page.reload();
    await page.getByRole("button", { name: d["guest.list.start"] }).first().click();
    await expect(page.getByTestId("proxy")).toHaveCount(0);
    await page.getByRole("button", { name: d["guest.residency.no"] }).click();
    await page.getByTestId("doc-input").setInputFiles(DOC);
    await page.getByRole("button", { name: d["guest.doc.use"] }).click();
    const g4 = page.getByTestId("proxy");
    await expect(g4.getByRole("alert")).toHaveText(d["guest.proxy.needCheck"]!);
    await g4.getByRole("checkbox").check();
    await g4.getByRole("button", { name: d["guest.proxy.no"] }).click();
    await page.getByTestId("doc-input").setInputFiles(DOC);
    await page.getByRole("button", { name: d["guest.doc.use"] }).click();
    await expect(page.getByRole("heading", { name: d["guest.fields.title"] })).toBeVisible();
  });

  test("G4：页面记着的「本人」平台不认（T4 #500 回 400 self_first）→ 忘掉，照本人再送一次", async ({ page, browser, request }) => {
    await request.post("http://localhost:4020/__guest-count", { data: { phoneLast4: "1234", count: 2 } });
    // 手机 B 先登记自己（传了证件就建好了住客）
    const ctxB = await browser.newContext({ locale: "ja-JP" });
    const b = await ctxB.newPage();
    await b.goto("/p/demo?room=101");
    await b.getByLabel(d["guest.match.phoneLast4"]!, { exact: true }).fill("1234");
    await b.getByRole("button", { name: d["guest.match.submit"] }).click();
    await agreeG2(b, d);
    await b.getByRole("button", { name: d["guest.list.start"] }).first().click();
    await chooseResidency(b, d);
    await b.getByTestId("doc-input").setInputFiles(DOC);
    await b.getByRole("button", { name: d["guest.doc.use"] }).click();
    await expect(b.getByRole("heading", { name: d["guest.fields.title"] })).toBeVisible();
    const other = await b.evaluate(() => {
      for (const k of Object.keys(localStorage)) {
        const v = JSON.parse(localStorage.getItem(k) ?? "null");
        if (v && typeof v === "object" && typeof v.principalGuestId === "string") return v.principalGuestId as string;
      }
      return null;
    });
    expect(other).not.toBeNull();
    await ctxB.close();
    // 手机 A：页面错记成「本人是 B 那位」→ 出 G4；平台说 A 还没有本人 → 照本人再送，能往下走
    await page.goto("/p/demo?room=101");
    await page.getByLabel(d["guest.match.phoneLast4"]!, { exact: true }).fill("1234");
    await page.getByRole("button", { name: d["guest.match.submit"] }).click();
    await agreeG2(page, d);
    await page.evaluate((id) => {
      for (const k of Object.keys(localStorage)) {
        if (!k.startsWith("fs.guest.")) continue;
        const v = JSON.parse(localStorage.getItem(k) ?? "null");
        if (v && typeof v === "object" && typeof v.token === "string") localStorage.setItem(k, JSON.stringify({ ...v, principalGuestId: id }));
      }
    }, other);
    await page.reload();
    await page.getByRole("button", { name: d["guest.list.start"] }).first().click();
    await expect(page.getByTestId("proxy")).toBeVisible();
    await chooseResidency(page, d);
    await page.getByTestId("doc-input").setInputFiles(DOC);
    await page.getByRole("button", { name: d["guest.doc.use"] }).click();
    await expect(page.getByRole("heading", { name: d["guest.fields.title"] })).toBeVisible();
    // 记住的本人换成了这位（再加的人才出 G4）
    const mine = await page.evaluate(() => {
      for (const k of Object.keys(localStorage)) {
        const v = JSON.parse(localStorage.getItem(k) ?? "null");
        if (v && typeof v === "object" && typeof v.principalGuestId === "string") return v.principalGuestId as string;
      }
      return null;
    });
    expect(mine).not.toBeNull();
    expect(mine).not.toBe(other);
  });

  test("切换语言：页面马上换，已填的不丢", async ({ page }) => {
    await page.goto("/p/demo?room=101");
    await page.getByLabel(d["guest.match.phoneLast4"]!, { exact: true }).fill("12");
    await page.getByLabel(d["common.language"]!).selectOption("en");
    await expect(page.getByRole("heading", { name: dict("en")["guest.match.title"] })).toBeVisible();
    await expect(page.getByLabel(dict("en")["guest.match.phoneLast4"]!, { exact: true })).toHaveValue("12");
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
  });
});
