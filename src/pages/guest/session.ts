import { useCallback, useState } from "react";
import { readJson, remove, writeJson } from "../../lib/storage";
import type { Schemas } from "../../lib/api";

type GuestToken = Schemas["GuestToken"];

/** 房间链接（物件 + 房间）对应一个保存的住客令牌，代表者关掉页面后回来能接着登记。到期（退房后）自动作废 */
export function sessionKey(property: string, room: string | undefined): string {
  return `fs.guest.${property}.${room ?? "-"}`;
}

export interface SessionState {
  token: GuestToken | undefined;
  /** 保存过的令牌到期或被平台作废了：回到对预约时提示一句，不让页面不声不响地回到输入框 */
  expired: boolean;
}

export function loadSession(key: string, now = Date.now()): SessionState {
  const t = readJson<GuestToken>(key);
  if (!t || typeof t.token !== "string" || typeof t.expiresAt !== "string") return { token: undefined, expired: false };
  if (Date.parse(t.expiresAt) <= now) {
    remove(key);
    return { token: undefined, expired: true };
  }
  return { token: t, expired: false };
}

export function loadToken(key: string, now = Date.now()): GuestToken | undefined {
  return loadSession(key, now).token;
}

export function useGuestSession(property: string, room: string | undefined) {
  const key = sessionKey(property, room);
  const [state, setState] = useState<SessionState>(() => loadSession(key));
  const save = useCallback(
    (t: GuestToken) => {
      writeJson(key, t);
      setState({ token: t, expired: false });
    },
    [key],
  );
  /** 接口说令牌失效（过期、作废）：删掉，回到对预约并提示 */
  const invalidate = useCallback(() => {
    remove(key);
    setState({ token: undefined, expired: true });
  }, [key]);
  return { token: state.token, expired: state.expired, save, invalidate };
}

/** 令牌失效（过期、作废）时接口返回的错误码 */
export const TOKEN_INVALID_CODES = new Set(["AUTH_REQUIRED", "AUTH_INVALID", "GUEST_TOKEN_EXPIRED"]);
