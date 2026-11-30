/**
 * 终端显示和播报的语言（TerminalLanguage，BCP 47）。住客默认按证件国籍，登记时可以改；终端不支持的语言由终端用英语（S22）。
 * 列表放在这里，终端支持的语言定了再按 T8 的清单调整。
 */
export const TERMINAL_LANGUAGES: readonly { code: string; label: string }[] = [
  { code: "ja", label: "日本語" },
  { code: "en", label: "English" },
  { code: "zh-Hans", label: "简体中文" },
  { code: "zh-Hant", label: "繁體中文" },
  { code: "ko", label: "한국어" },
  { code: "th", label: "ไทย" },
  { code: "vi", label: "Tiếng Việt" },
  { code: "id", label: "Bahasa Indonesia" },
  { code: "ms", label: "Bahasa Melayu" },
  { code: "fil", label: "Filipino" },
  { code: "fr", label: "Français" },
  { code: "de", label: "Deutsch" },
  { code: "es", label: "Español" },
  { code: "it", label: "Italiano" },
  { code: "pt", label: "Português" },
  { code: "ru", label: "Русский" },
];

const BY_NATIONALITY: Record<string, string> = {
  JPN: "ja",
  CHN: "zh-Hans",
  SGP: "en",
  TWN: "zh-Hant",
  HKG: "zh-Hant",
  MAC: "zh-Hant",
  KOR: "ko",
  THA: "th",
  VNM: "vi",
  IDN: "id",
  MYS: "ms",
  PHL: "fil",
  FRA: "fr",
  BEL: "fr",
  DEU: "de",
  AUT: "de",
  CHE: "de",
  ESP: "es",
  MEX: "es",
  ARG: "es",
  COL: "es",
  CHL: "es",
  PER: "es",
  ITA: "it",
  PRT: "pt",
  BRA: "pt",
  RUS: "ru",
};

/** 国籍（ISO 3166-1 alpha-3）→ 默认终端语言；不认识的用英语 */
export function terminalLanguageFor(nationality: string | undefined | null): string {
  return (nationality && BY_NATIONALITY[nationality.toUpperCase()]) || "en";
}

/** 页面语言 → 终端语言（还不知道国籍时的初始值） */
export function terminalLanguageForPage(lang: "ja" | "en" | "zh"): string {
  return lang === "zh" ? "zh-Hans" : lang;
}
