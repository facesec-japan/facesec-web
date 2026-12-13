import { useMemo, useState } from "react";
import { InfoNotice } from "../../components/Notice";
import { detectInAppBrowser, externalBrowserUrl } from "../../lib/inAppBrowser";
import { useI18n } from "../../i18n";

/** 在 App 内浏览器打开时，对预约之前提示改用 Safari / Chrome；LINE 给一个直接跳出去的按钮，其余给“复制链接” */
export function InAppBrowserNotice() {
  const { t } = useI18n();
  const kind = useMemo(() => (typeof navigator === "undefined" ? null : detectInAppBrowser(navigator.userAgent)), []);
  const [copied, setCopied] = useState(false);
  if (!kind) return null;
  const external = externalBrowserUrl(kind, window.location.href);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };
  return (
    <div className="in-app-notice" data-testid="in-app-notice">
      <InfoNotice>
        <p>{t("guest.inApp.notice")}</p>
        <div className="in-app-actions">
          {external ? (
            <a className="primary button-like" href={external}>
              {t("guest.inApp.open")}
            </a>
          ) : null}
          <button type="button" className="secondary" onClick={() => void copy()} aria-live="polite">
            {copied ? t("guest.inApp.copied") : t("guest.inApp.copy")}
          </button>
        </div>
      </InfoNotice>
    </div>
  );
}
