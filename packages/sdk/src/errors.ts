import { ERROR_MESSAGES, type ErrorCode } from "./generated/errors";

export { ERROR_MESSAGES, type ErrorCode };
export type ErrorLang = "ja" | "zh" | "en";

/** 错误码 → 文案（契约 errors.yaml 的默认文案，{name} 换成参数）。不认识的码返回 undefined。 */
export function errorMessage(code: string, lang: ErrorLang, params: Record<string, unknown> = {}): string | undefined {
  const entry = (ERROR_MESSAGES as Record<string, { ja: string; zh: string; en: string }>)[code];
  if (!entry) return undefined;
  return entry[lang].replace(/\{(\w+)\}/g, (m, k: string) => (params[k] === undefined ? m : String(params[k])));
}
