/**
 * App 内浏览器（LINE、Instagram、Facebook、微信、KakaoTalk、Android 的 WebView）的判断。
 * 这些浏览器里相机、活体可能用不了；住客中途换到 Safari / Chrome，平台会当成别的端末（「別の端末で登録中です」），
 * 所以在对预约之前就提示一句“从一开始就用 Safari / Chrome 打开”（真机测试清单 14a、14b）。
 * Airbnb、Gmail 的 App 在 iOS 用 SFSafariViewController、在 Android 用 Chrome Custom Tabs，相机能用，不算。
 */
export type InAppBrowser = "line" | "instagram" | "facebook" | "wechat" | "kakao" | "webview";

export function detectInAppBrowser(ua: string): InAppBrowser | null {
  if (/\bLine\/\d/i.test(ua)) return "line";
  if (/\bInstagram\b/i.test(ua)) return "instagram";
  if (/\bFBAN\/|\bFBAV\/|\bFB_IAB\//.test(ua)) return "facebook";
  if (/\bMicroMessenger\//i.test(ua)) return "wechat";
  if (/\bKAKAOTALK\b/i.test(ua)) return "kakao";
  if (/\bAndroid\b.*;\s*wv\)/.test(ua)) return "webview";
  return null;
}

/** 能直接跳到外部浏览器的：LINE 认 openExternalBrowser=1（用系统默认浏览器打开） */
export function externalBrowserUrl(kind: InAppBrowser, href: string): string | null {
  if (kind !== "line") return null;
  const u = new URL(href);
  u.searchParams.set("openExternalBrowser", "1");
  return u.toString();
}
