# 临时副本的来源

`@facesec/sdk`（公开 API 的 TypeScript SDK，MIT）由 facesec-platform 生成并发布到 npm。npm 组织开好之前包还发不出去，所以这里先放一份同名的本地包，接口和正式包一样：

| 文件 | 来源 |
| --- | --- |
| `spec/public.openapi.yaml` | facesec-platform `packages/contracts`（契约 **1.37.0**，2026-12-23）`node scripts/bundle.mjs` 生成的 `dist/public.openapi.yaml`，原样复制 |
| `spec/errors.public.yaml` | 同上 `errors.yaml`，只留公开 API 用到的错误码（`scripts/trim-errors.mjs`） |
| `src/index.ts` | facesec-platform `packages/sdk-ts/src/index.ts`，原样复制 |
| `src/errors.ts` | 本仓库加的：错误码文案（由 `scripts/gen-errors.mjs` 从 `errors.public.yaml` 生成） |

`src/generated/` 在安装后由 `pnpm -F @facesec/sdk generate` 生成，不进仓库。

**换成正式包**：`@facesec/sdk` 发到 npm 后，根目录 package.json 里的 `"@facesec/sdk": "workspace:*"` 改成发布的版本（契约 1.8.0 或更新），删掉 `packages/sdk/` 里除错误码文案以外的部分（错误码文案搬到 `src/i18n/`）。契约升级时同样从 facesec-platform 重新复制。
