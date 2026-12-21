/**
 * 是不是电脑（ISSUE-20261214-2327）：住客页第一屏劝换手机用。只在页面里判断，不记录、不上传。
 * 手机、平板（含报成 Mac 的 iPadOS Safari）不算；主要指针是鼠标、能悬停的算电脑（带触屏的 Windows 笔记本也算）。
 */
export interface DeviceEnv {
  ua: string;
  maxTouchPoints: number;
  /** matchMedia("(pointer: fine)") */
  finePointer: boolean;
  /** matchMedia("(hover: hover)") */
  hover: boolean;
}

export function isDesktop(e: DeviceEnv): boolean {
  if (/Mobi|Android|iPhone|iPad|iPod/i.test(e.ua)) return false;
  if (/Macintosh/.test(e.ua) && e.maxTouchPoints > 1) return false;
  return e.finePointer && e.hover;
}

export function currentDeviceEnv(): DeviceEnv | null {
  if (typeof window === "undefined" || typeof navigator === "undefined" || !window.matchMedia) return null;
  return {
    ua: navigator.userAgent,
    maxTouchPoints: navigator.maxTouchPoints ?? 0,
    finePointer: window.matchMedia("(pointer: fine)").matches,
    hover: window.matchMedia("(hover: hover)").matches,
  };
}
