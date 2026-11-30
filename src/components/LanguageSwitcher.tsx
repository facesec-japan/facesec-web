import { LANGS, LANG_LABELS, useI18n } from "../i18n";

export function LanguageSwitcher() {
  const { lang, setLang, t } = useI18n();
  return (
    <label className="lang-switch">
      <span className="visually-hidden">{t("common.language")}</span>
      <select value={lang} onChange={(e) => setLang(e.target.value as typeof lang)} aria-label={t("common.language")}>
        {LANGS.map((l) => (
          <option key={l} value={l}>
            {LANG_LABELS[l]}
          </option>
        ))}
      </select>
    </label>
  );
}
