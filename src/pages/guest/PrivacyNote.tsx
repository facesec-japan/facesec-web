import { useI18n } from "../../i18n";

/** 页面上写明证件图像和自拍怎么处理（S6、S8、M14 的说明要求） */
export function PrivacyNote() {
  const { t } = useI18n();
  return (
    <div className="privacy">
      <h3>{t("guest.privacy.title")}</h3>
      <ul>
        <li>{t("guest.privacy.passport")}</li>
        <li>{t("guest.privacy.japaneseId")}</li>
        <li>{t("guest.privacy.myNumber")}</li>
        <li>{t("guest.privacy.selfie")}</li>
        <li>{t("guest.privacy.checkout")}</li>
      </ul>
    </div>
  );
}
