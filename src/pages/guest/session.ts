import { useCallback, useState } from "react";
import { readJson, remove, writeJson } from "../../lib/storage";
import type { Schemas } from "../../lib/api";

type GuestToken = Schemas["GuestToken"];

/** 房间链接（物件 + 房间）对应一个保存的住客令牌，代表者关掉页面后回来能接着登记。到期（退房后）自动作废 */
export function sessionKey(property: string, room: string | undefined): string {
  return `fs.guest.${property}.${room ?? "-"}`;
}

export function loadToken(key: string, now = Date.now()): GuestToken | undefined {
  const t = readJson<GuestToken>(key);
  if (!t || typeof t.token !== "string" || typeof t.expiresAt !== "string") return undefined;
  if (Date.parse(t.expiresAt) <= now) {
    remove(key);
    return undefined;
  }
  return t;
}

export function useGuestSession(property: string, room: string | undefined) {
  const key = sessionKey(property, room);
  const [token, setToken] = useState<GuestToken | undefined>(() => loadToken(key));
  const save = useCallback(
    (t: GuestToken) => {
      writeJson(key, t);
      setToken(t);
    },
    [key],
  );
  const clear = useCallback(() => {
    remove(key);
    setToken(undefined);
  }, [key]);
  return { token, save, clear };
}

/** 令牌失效（过期、作废）时接口返回的错误码 */
export const TOKEN_INVALID_CODES = new Set(["AUTH_REQUIRED", "AUTH_INVALID", "GUEST_TOKEN_EXPIRED"]);
