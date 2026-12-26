import { createFaceSecClient, newIdempotencyKey, type Schemas } from "@facesec/sdk";

export type { Schemas };
export { newIdempotencyKey };

/** 平台 API 的地址（含 /v1）。不设就用同源的 /v1：本地开发由 Vite 转给模拟服务器 */
export const API_BASE_URL: string = import.meta.env.VITE_API_BASE_URL || `${globalThis.location?.origin ?? ""}/v1`;

export interface ApiFailure {
  ok: false;
  /** HTTP 状态码；0 = 网络不通 */
  status: number;
  /** 契约的错误码；网络不通时是 NETWORK_ERROR */
  code: string;
  params: Record<string, unknown>;
  /** VALIDATION_FAILED 时哪些字段不对（契约 ErrorResponse.error.fields） */
  fields?: { path: string; code: string }[];
}
export type ApiResult<T> = { ok: true; data: T } | ApiFailure;

interface FetchResult<T> {
  data?: T;
  error?: unknown;
  response: Response;
}

/** 把 openapi-fetch 的结果统一成 ok / 错误码。错误正文只取 code 和 params，不记日志（可能含个人信息）。 */
export async function run<T>(p: Promise<FetchResult<T>>): Promise<ApiResult<T>> {
  try {
    const { data, error, response } = await p;
    if (error !== undefined || !response.ok) {
      const e = (error as { error?: { code?: unknown; params?: unknown; fields?: unknown } } | undefined)?.error;
      return {
        ok: false,
        status: response.status,
        code: typeof e?.code === "string" ? e.code : response.status === 404 ? "NOT_FOUND" : `HTTP_${response.status}`,
        params: e?.params && typeof e.params === "object" ? (e.params as Record<string, unknown>) : {},
        ...(Array.isArray(e?.fields) ? { fields: e.fields as { path: string; code: string }[] } : {}),
      };
    }
    return { ok: true, data: data as T };
  } catch {
    return { ok: false, status: 0, code: "NETWORK_ERROR", params: {} };
  }
}

/** 公开 API 的客户端。getToken 返回住客临时令牌（没有就不带 Authorization） */
export function makeClient(opts: { getToken?: () => string | undefined; getLang?: () => string | undefined } = {}) {
  return createFaceSecClient({
    baseUrl: API_BASE_URL,
    getToken: opts.getToken,
    language: opts.getLang,
  });
}

export type ApiClient = ReturnType<typeof makeClient>;
