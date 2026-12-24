import { lawKey, usePortal } from "./portalContext";
import { useI18n } from "../../i18n";

/** 页面上写明证件图像和自拍怎么处理（S6、S8、M14 的说明要求）；和住客同意书统一版 v1.1 第 3、4 项一致（ISSUE-20261204-1338） */
export function PrivacyNote() {
  const { t } = useI18n();
  const portal = usePortal();
  return (
    // 同意页先看要点（T20 G2），这里的细则折起来
    <details className="privacy">
      <summary>{t("guest.privacy.title")}</summary>
      <ul>
        <li>{t("guest.privacy.passport", { law: t(lawKey(portal)) })}</li>
        <li>{t("guest.privacy.japaneseId")}</li>
        <li>{t("guest.privacy.reading")}</li>
        <li>{t("guest.privacy.myNumber")}</li>
        <li>{t("guest.privacy.selfie")}</li>
        <li>{t("guest.privacy.checkout")}</li>
        <li>{t("guest.privacy.capture")}</li>
      </ul>
    </details>
  );
}
