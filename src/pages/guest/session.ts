import { useCallback, useState } from "react";
import { readJson, remove, writeJson } from "../../lib/storage";
import type { Schemas } from "../../lib/api";

type GuestToken = Schemas["GuestToken"];
/** 存在 localStorage 里的：令牌＋这个会话的「本人」（替别人登记用，见 proxy.ts） */
type Stored = GuestToken & { principalGuestId?: string };

/** 房间链接（物件 + 房间）对应一个保存的住客令牌，代表者关掉页面后回来能接着登记。到期（退房后）自动作废 */
export function sessionKey(property: string, room: string | undefined): string {
  return `fs.guest.${property}.${room ?? "-"}`;
}

export interface SessionState {
  token: GuestToken | undefined;
  /** 保存过的令牌到期或被平台作废了：回到对预约时提示一句，不让页面不声不响地回到输入框 */
  expired: boolean;
  /** 住客自己点了「別の予約を登録する」：回到对预约时说一句前一笔还能接着做 */
  switched?: boolean;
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
  const [principal, setPrincipal] = useState<string | null>(() => (state.token ? (readJson<Stored>(key)?.principalGuestId ?? null) : null));
  const save = useCallback(
    (t: GuestToken) => {
      writeJson(key, t);
      setState({ token: t, expired: false });
      setPrincipal(null);
    },
    [key],
  );
  /** 这台手机（这个会话）不代勾加的那位：和令牌存在一起，换了令牌就没了 */
  const rememberPrincipal = useCallback(
    (guestId: string | null) => {
      const cur = readJson<Stored>(key);
      if (!cur) return;
      const next: Stored = { ...cur };
      if (guestId) next.principalGuestId = guestId;
      else delete next.principalGuestId;
      writeJson(key, next);
      setPrincipal(guestId);
    },
    [key],
  );
  /** 接口说令牌失效（过期、作废）：删掉，回到对预约并提示 */
  const invalidate = useCallback(() => {
    remove(key);
    setState({ token: undefined, expired: true });
    setPrincipal(null);
  }, [key]);
  /**
   * 「別の予約を登録する」（T2 12/23：一台手机连着登记几笔、前台共用平板）：这台手机忘掉这一笔，回到对预约。
   * 平台上的登记不动，再对一次就能接着做。
   */
  const leave = useCallback(() => {
    remove(key);
    setState({ token: undefined, expired: false, switched: true });
    setPrincipal(null);
  }, [key]);
  return { token: state.token, expired: state.expired, switched: state.switched === true, principal, save, invalidate, leave, rememberPrincipal };
}

/** 令牌失效（过期、作废）时接口返回的错误码 */
export const TOKEN_INVALID_CODES = new Set(["AUTH_REQUIRED", "AUTH_INVALID", "GUEST_TOKEN_EXPIRED"]);
