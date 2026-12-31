/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** 平台 API 的地址（含 /v1），如 https://api.example.com/v1。不设就用同源的 /v1（本地开发转给模拟服务器） */
  readonly VITE_API_BASE_URL?: string;
  /** 1 = 活体自拍用模拟组件（本地和模拟服务器用；上线构建不要设） */
  readonly VITE_MOCK_LIVENESS?: string;
  /** 「ほかの物件も見る」：服务端房东首页接口上 dev 前默认关（"1" 才显示） */
  readonly VITE_TENANT_PORTAL?: string;
  /** 住客 OTP（ISSUE-20261213-2135，1 月）："1" 才看平台的 otp.available；默认关 */
  readonly VITE_GUEST_OTP?: string;
  /** 证件拍照调试栏（`?capdebug=1`）："off" = 构建时关死；不设 = 地址带参数才出。prod 构建设 "off"（T11 12/31） */
  readonly VITE_CAPDEBUG?: string;
}
interface ImportMeta {
  readonly env: ImportMetaEnv;
}
