# facesec-web

FaceSec 平台的 C 端页面（PWA，MIT 许可）。The customer-facing PWA of the FaceSec platform.

- 只调用平台的**公开 API**，不含任何密钥。
- 页面按租户（房东、门店运营方）的品牌显示（Logo、名称、主色），底部固定显示 “Tech service by FaceSec”。
- 日语、英语、中文（`src/i18n/`，日语为基准，`pnpm lint` 检查三种语言的 key 一致）。

## 页面

| 路径 | 页面 | 状态 |
| --- | --- | --- |
| `/p/{物件短 ID}?room={房间码}` | 民宿住客页：物件介绍 → 对上预约（同房间同一天多个时再要确认码）→ 人数和同意 → 每位住客：证件拍照、确认字段和终端语言、活体自拍 → 完成 | 第一步 |
| `/host-entry/{令牌}` | 房东“录入预约”页（令牌链接，不登录）：录入 Airbnb 以外的预约、看已录的、取消录错的 | 第一步 |
| 门店页、咖啡扫码页、运营方门户 | | 以后 |

证件照片在手机上缩小、重新编码成 JPEG（去掉拍摄地点等 EXIF）后直传，不存在手机里；Service Worker 只预缓存首屏，不缓存接口和照片。

**活体自拍**用 Amazon Rekognition Face Liveness 的前端组件（`@aws-amplify/ui-react-liveness`）。组件约 1 MB，只在住客点“开始拍摄”时按需加载（`pnpm build` 会检查首屏里没有它、首屏 JS gzip 不超过 150 KB）。临时凭证用开活体会话时平台返回的 Cognito 身份池 id（`credentialsProvider`）去换，页面里不写死任何 id；组件的人脸检测模型从 AWS 的 CDN（`cdn.liveness.rekognition.amazonaws.com`）取。本地和模拟服务器用 `VITE_MOCK_LIVENESS=1` 换成模拟组件。

## 开发

需要 Node 22.12 以上（推荐 24）和 pnpm 10。

```bash
pnpm install          # 会从 packages/sdk/spec 生成 SDK 的类型
pnpm dev:mock         # 模拟服务器 + Vite：http://localhost:5174/p/demo?room=101
pnpm lint             # ESLint + 多语言检查
pnpm typecheck
pnpm test             # 单元测试 + 模拟服务器对契约的校验
pnpm e2e              # Playwright（日英中，用本机的 Chrome）
pnpm build            # 上线构建：VITE_API_BASE_URL 指向平台 API
```

模拟服务器的场景（哪个手机号会对上、哪个会要确认码等）见 [mock/README.md](mock/README.md)。

## 部署

`.github/workflows/deploy-dev.yml`：main 上的全套 CI（每 2 小时一次，日本时间 8:22〜0:22，有新提交才跑；急的在 main 上手动跑 CI；GitHub 定时常常不起，nightly-security 每天看一次，main 没跑过全套就起一次）跑绿了，接着把那次测过的提交部署到 AWS 测试账号的 dev（CloudFront + S3，和 API 同源，地址在 SSM `/facesec/dev/edge/web/url`）。GitHub OIDC 换临时凭证，不存密钥；要有仓库变量 `AWS_DEPLOY_ROLE_ARN`（Settings → Secrets and variables → Actions → Variables，和 facesec-platform 同一个值），没设就跳过。GitHub 环境 `dev` 第一次运行时会自动建。staging 从 W4 起加。
- `.github/workflows/deploy-staging.yml`：只手动（GitHub → Actions → deploy-staging → Run workflow，从 main）。`commit` 空着＝main 最新，填 40 位＝部署 main 上那个提交（1/3 晚挑、1/4 部署，照 platform #720）。要那个提交在 main 上跑绿过全套 CI（定时或手动，test、webkit 都绿）。部署那段和 deploy-dev 一样

## SDK

公开 API 的类型和客户端来自 `@facesec/sdk`（由平台的 OpenAPI 规格生成）。正式包发到 npm 之前，`packages/sdk/` 放一份同名的临时副本（契约 1.1.1），来源和替换方法见 [packages/sdk/spec/SOURCE.md](packages/sdk/spec/SOURCE.md)。

## 许可

MIT
