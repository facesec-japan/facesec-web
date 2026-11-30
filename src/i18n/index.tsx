import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { errorMessage } from "@facesec/sdk/errors";
import ja from "./ja.json";
import en from "./en.json";
import zh from "./zh.json";

/** 页面语言：日语为基准，英语、中文必须齐（scripts/check-i18n.mjs 检查） */
export type Lang = "ja" | "en" | "zh";
export const LANGS: readonly Lang[] = ["ja", "en", "zh"];
export const LANG_LABELS: Record<Lang, string> = { ja: "日本語", en: "English", zh: "中文" };
/** <html lang> 和 Intl 用的标签 */
export const LANG_TAGS: Record<Lang, string> = { ja: "ja", en: "en", zh: "zh-Hans" };

export type MessageKey = keyof typeof ja;
type Dict = Record<MessageKey, string>;
const DICTS: Record<Lang, Dict> = { ja, en: en as Dict, zh: zh as Dict };

const STORAGE_KEY = "fs.lang";

export function isLang(v: unknown): v is Lang {
  return v === "ja" || v === "en" || v === "zh";
}

/** 浏览器语言 → 页面语言：日、中、英按浏览器，其他语言用英语 */
export function detectLang(languages: readonly string[] | undefined): Lang {
  for (const l of languages ?? []) {
    const p = l.toLowerCase();
    if (p.startsWith("ja")) return "ja";
    if (p.startsWith("zh")) return "zh";
    if (p.startsWith("en")) return "en";
  }
  return languages && languages.length > 0 ? "en" : "ja";
}

function initialLang(): Lang {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (isLang(saved)) return saved;
  } catch {
    /* 隐私模式等读不了存储 */
  }
  return detectLang(typeof navigator === "undefined" ? undefined : navigator.languages);
}

export function format(template: string, params: Record<string, unknown> = {}): string {
  return template.replace(/\{(\w+)\}/g, (m, k: string) => (params[k] === undefined ? m : String(params[k])));
}

export function translate(lang: Lang, key: MessageKey, params?: Record<string, unknown>): string {
  return format(DICTS[lang][key] ?? DICTS.ja[key] ?? key, params);
}

/** 错误码 → 文案：先看页面自己的覆盖（error.<CODE>），再用契约的默认文案，都没有就用通用文案 */
export function translateError(lang: Lang, code: string, params: Record<string, unknown> = {}): string {
  const own = (DICTS[lang] as Record<string, string>)[`error.${code}`];
  if (own) return format(own, params);
  return errorMessage(code, lang, params) ?? translate(lang, "error.unknown");
}

interface I18n {
  lang: Lang;
  setLang: (l: Lang) => void;
  t: (key: MessageKey, params?: Record<string, unknown>) => string;
  tError: (code: string, params?: Record<string, unknown>) => string;
  tag: string;
}

const Ctx = createContext<I18n | null>(null);

export function I18nProvider({ children, initial }: { children: ReactNode; initial?: Lang }) {
  const [lang, setLangState] = useState<Lang>(() => initial ?? initialLang());
  const setLang = useCallback((l: Lang) => {
    setLangState(l);
    try {
      localStorage.setItem(STORAGE_KEY, l);
    } catch {
      /* 忽略 */
    }
  }, []);
  useEffect(() => {
    document.documentElement.lang = LANG_TAGS[lang];
  }, [lang]);
  const value = useMemo<I18n>(
    () => ({
      lang,
      setLang,
      t: (key, params) => translate(lang, key, params),
      tError: (code, params) => translateError(lang, code, params),
      tag: LANG_TAGS[lang],
    }),
    [lang, setLang],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useI18n(): I18n {
  const v = useContext(Ctx);
  if (!v) throw new Error("useI18n outside I18nProvider");
  return v;
}
