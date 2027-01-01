// 调试栏开不开：单放一个小文件，GuestApp 判断要不要放「調査ログ」条时不用把整个调试栏拉进首屏的包。
/**
 * 构建时的总开关：VITE_CAPDEBUG="off" 时写死成关，地址带 capdebug=1 也开不了（这个判断在构建时就定了，
 * 下面读地址的那几行不进包）。dev、staging 留着（老板用它定阈值），**prod 构建要设 "off"**（T11 2026-12-31 10:24）。
 */
export function debugEnabled(): boolean {
  if (import.meta.env.VITE_CAPDEBUG === "off") return false;
  try {
    return new URLSearchParams(window.location.search).get("capdebug") === "1";
  } catch {
    return false;
  }
}
