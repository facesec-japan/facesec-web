import { readFileSync } from "node:fs";
import { expect, type Page } from "@playwright/test";

// 证件实时取景 + 自动拍（ISSUE-20261210-1520）。摄像头用 Chrome 的假设备，喂合成的“护照资料页”
// （fixtures/doc-*.mjpeg：虚构国 UTOPIA 的 ICAO 样例内容，不是真证件）。
export const d: Record<string, string> = JSON.parse(readFileSync(new URL("../src/i18n/ja.json", import.meta.url), "utf8"));
export const fake = (name: string) => ({
  locale: "ja-JP",
  permissions: ["camera"],
  launchOptions: {
    args: [
      "--use-fake-device-for-media-stream",
      "--use-fake-ui-for-media-stream",
      `--use-file-for-fake-video-capture=${new URL(`./fixtures/${name}`, import.meta.url).pathname}`,
    ],
  },
});

/** retake：模拟服务器第一次识别给轻微问题（反光）的预约（102、5678、HMBBB22222） */
export async function toPassportStep(page: Page, reservation: "plain" | "retake" = "plain") {
  await page.request.post("http://localhost:4020/__reset");
  await page.goto(reservation === "retake" ? "/p/demo?room=102" : "/p/demo?room=101");
  await page.getByLabel(d["guest.match.phoneLast4"]!, { exact: true }).fill(reservation === "retake" ? "5678" : "1234");
  await page.getByRole("button", { name: d["guest.match.submit"] }).click();
  if (reservation === "retake") {
    await page.getByLabel(d["guest.match.confirmationCode"]!).fill("HMBBB22222");
    await page.getByRole("button", { name: d["guest.match.submit"] }).click();
  }
  await page.getByLabel(d["guest.setup.guestCount"]!).selectOption("1");
  await page.getByLabel(d["guest.setup.consent.agree"]!).check();
  await page.getByRole("button", { name: d["guest.setup.submitAgree"] }).click();
  await page.getByRole("button", { name: d["guest.list.start"] }).click();
  await page.getByRole("button", { name: d["guest.residency.no"] }).click();
  await expect(page.getByTestId("live-capture")).toBeVisible();
}

