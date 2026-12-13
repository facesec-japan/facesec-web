import { describe, expect, it } from "vitest";
import { detectInAppBrowser, externalBrowserUrl } from "./inAppBrowser";

const IOS = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko)";
const ANDROID = "Mozilla/5.0 (Linux; Android 15; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko)";

describe("App 内浏览器", () => {
  it("认得出 LINE、Instagram、Facebook、微信、Kakao、Android WebView", () => {
    expect(detectInAppBrowser(`${IOS} Mobile/15E148 Safari Line/14.20.0`)).toBe("line");
    expect(detectInAppBrowser(`${IOS} Mobile/15E148 Instagram 350.0.0.0 (iPhone15,2; iOS 18_1; ja_JP)`)).toBe("instagram");
    expect(detectInAppBrowser(`${IOS} Mobile/15E148 [FBAN/FBIOS;FBAV/480.0.0]`)).toBe("facebook");
    expect(detectInAppBrowser(`${IOS} Mobile/15E148 MicroMessenger/8.0.50(0x18003231) NetType/WIFI Language/zh_CN`)).toBe("wechat");
    expect(detectInAppBrowser(`${ANDROID} Chrome/131.0 Mobile Safari/537.36 KAKAOTALK 10.8.0`)).toBe("kakao");
    expect(detectInAppBrowser("Mozilla/5.0 (Linux; Android 15; Pixel 8; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0 Mobile Safari/537.36")).toBe("webview");
  });

  it("Safari、Chrome、Airbnb/Gmail 用的系统浏览器不提示", () => {
    expect(detectInAppBrowser(`${IOS} Version/18.1 Mobile/15E148 Safari/604.1`)).toBeNull();
    expect(detectInAppBrowser(`${IOS} CriOS/131.0 Mobile/15E148 Safari/604.1`)).toBeNull();
    expect(detectInAppBrowser(`${ANDROID} Chrome/131.0 Mobile Safari/537.36`)).toBeNull();
  });

  it("LINE 加 openExternalBrowser=1，其余没有直接跳出去的办法", () => {
    expect(externalBrowserUrl("line", "https://x.example/p/abc?room=102")).toBe("https://x.example/p/abc?room=102&openExternalBrowser=1");
    expect(externalBrowserUrl("instagram", "https://x.example/p/abc")).toBeNull();
  });
});
