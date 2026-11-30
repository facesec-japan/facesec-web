import createClient, { type Client, type Middleware } from "openapi-fetch";
import type { components, paths } from "./generated/public";

export type { components, paths };
export type Schemas = components["schemas"];
export type ApiError = Schemas["ErrorResponse"]["error"];

export interface FaceSecClientOptions {
  /** 如 https://api.example.com/v1 */
  baseUrl: string;
  /** 返回当前令牌（Cognito 顾客令牌或住客临时令牌）；没有登录返回 undefined */
  getToken?: () => string | undefined | Promise<string | undefined>;
  /** ja / zh / en，影响租户编辑的多语言文案 */
  language?: () => string | undefined;
  /** 测试或特殊环境替换 fetch */
  fetch?: typeof fetch;
}

/**
 * 公开 API 的客户端（C 端 PWA 用）。类型从契约生成：路径、参数、请求体、响应都有类型检查。
 *
 *   const api = createFaceSecClient({ baseUrl, getToken: () => session.idToken });
 *   const { data, error } = await api.GET("/public/t/{tenant}/s/{store}", { params: { path: { tenant, store } } });
 *   if (error) showError(error.error.code);
 *
 * 下单、出杯等要幂等的接口，用 newIdempotencyKey() 生成键，重试时用同一个。
 */
export function createFaceSecClient(o: FaceSecClientOptions): Client<paths> {
  const client = createClient<paths>({ baseUrl: o.baseUrl, ...(o.fetch ? { fetch: o.fetch } : {}) });
  const auth: Middleware = {
    async onRequest({ request }) {
      const token = await o.getToken?.();
      if (token) request.headers.set("Authorization", `Bearer ${token}`);
      const lang = o.language?.();
      if (lang) request.headers.set("Accept-Language", lang);
      return request;
    },
  };
  client.use(auth);
  return client;
}

/** 幂等键（UUID v4，浏览器和 Node 都有 crypto.randomUUID） */
export function newIdempotencyKey(): string {
  return globalThis.crypto.randomUUID();
}

/** 取错误码（没有就是网络错误） */
export function errorCode(error: unknown): string | undefined {
  return (error as { error?: { code?: string } } | undefined)?.error?.code;
}
