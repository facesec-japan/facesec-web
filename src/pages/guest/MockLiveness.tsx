import { useI18n } from "../../i18n";

/** 本地开发、模拟服务器用的假活体组件（VITE_MOCK_LIVENESS=1 才会出现；上线构建不设） */
export function MockLiveness({ onComplete, onCancel }: { onComplete: () => void; onCancel: () => void }) {
  const { t } = useI18n();
  return (
    <div className="mock-liveness">
      <div className="mock-oval" aria-hidden="true" />
      <p className="muted small">{t("guest.selfie.mock")}</p>
      <div className="row">
        <button className="secondary" type="button" onClick={onCancel}>
          {t("common.cancel")}
        </button>
        <button className="primary" type="button" onClick={onComplete}>
          {t("guest.selfie.mockDone")}
        </button>
      </div>
    </div>
  );
}
