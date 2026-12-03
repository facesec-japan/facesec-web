/**
 * 终端显示和播报的语言（TerminalLanguage，BCP 47）。住客默认按证件国籍，登记时可以改。
 * 老板 12/3 定（Q-20261122-2350 Q4）：民宿终端显示日、英、简体中文、繁体中文、韩语，其他国籍用英语（S22）。
 * 只列终端真的会显示的，免得住客选了泰语、终端却是英语。
 * 代码用契约 Lang 的值（1.8.0：ja、en、zh、ko、zh-Hant；zh 是简体），终端（T8）和人脸登记（T2）都按 Lang 认，不用再解析 BCP 47。
 */
export const TERMINAL_LANGUAGES: readonly { code: string; label: string }[] = [
  { code: "ja", label: "日本語" },
  { code: "en", label: "English" },
  { code: "zh", label: "简体中文" },
  { code: "zh-Hant", label: "繁體中文" },
  { code: "ko", label: "한국어" },
];

const BY_NATIONALITY: Record<string, string> = {
  JPN: "ja",
  CHN: "zh",
  TWN: "zh-Hant",
  HKG: "zh-Hant",
  MAC: "zh-Hant",
  KOR: "ko",
};

/** 国籍（ISO 3166-1 alpha-3）→ 默认终端语言；终端不支持的用英语 */
export function terminalLanguageFor(nationality: string | undefined | null): string {
  return (nationality && BY_NATIONALITY[nationality.toUpperCase()]) || "en";
}

/** 页面语言 → 终端语言（还不知道国籍时的初始值） */
export function terminalLanguageForPage(lang: "ja" | "en" | "zh"): string {
  return lang;
}
