#!/usr/bin/env bash
# 住客页的发布构建：dev、staging（各自的 deploy-*.yml）和生产（platform release 堆栈的 CodeBuild，上生产走甲，T0 12/30 15:49、T9 17:06）都调这一个，
# 免得三处写得不一样。产出 dist/（静态文件，传到住客页的桶）。
# 要求：Node 24、pnpm（版本照 package.json 的 packageManager；有 corepack 就用它）。
# 用法：scripts/release-build.sh dev|staging|prod   （在仓库根目录以外跑也行）
#   prod：证件拍照调试栏（?capdebug=1）构建时关死、包里不能有（T11 2026-12-31 10:24，web #88）；dev、staging 留着定阈值。
set -euo pipefail
env_name=${1:-}
case "$env_name" in
  dev|staging|prod) ;;
  *) echo "::error::用法：scripts/release-build.sh dev|staging|prod（现在是「${env_name}」）" >&2; exit 1 ;;
esac
cd "$(dirname "$0")/.."

node_major=$(node -p 'process.versions.node.split(".")[0]')
[ "$node_major" -ge 24 ] || { echo "::error::要 Node 24 以上（现在 $(node -v)）" >&2; exit 1; }
if ! command -v pnpm >/dev/null 2>&1; then
  command -v corepack >/dev/null 2>&1 || { echo "::error::没有 pnpm，也没有 corepack" >&2; exit 1; }
  corepack enable pnpm
fi

pnpm install --frozen-lockfile

# 和 API 同源（/v1 走同一个 CloudFront）；上线构建不开模拟活体
unset VITE_API_BASE_URL VITE_MOCK_LIVENESS
# 完成页「ほかの物件も見る」、房东首页（/t/）：platform #384，12/23 T7 在 dev 核过
export VITE_TENANT_PORTAL=1
if [ "$env_name" = prod ]; then export VITE_CAPDEBUG=off; else unset VITE_CAPDEBUG; fi
pnpm build

# 上线构建里不能有模拟活体组件
if grep -lq 'mock-liveness' dist/assets/*.js; then
  echo "::error::构建里带着模拟活体组件（VITE_MOCK_LIVENESS 被设了？）" >&2; exit 1
fi
# prod 包里不能有调试栏（读地址那段在 VITE_CAPDEBUG=off 时不进包）
if [ "$env_name" = prod ] && grep -lq 'capdebug' dist/assets/*.js; then
  echo "::error::prod 构建里还有证件拍照调试栏（capdebug）" >&2; exit 1
fi
# 第三方许可页（/licenses）读的清单：生产依赖的许可证原文（英文说明版，T20 P5、T11 12/23「分发要随着给」）
node scripts/sbom/sbom-cli.ts sbom
cp sbom/THIRD_PARTY_NOTICES.en.md dist/third-party-licenses.txt
echo "release-build ${env_name}: dist/ 好了（$(git rev-parse --short HEAD 2>/dev/null || echo '?')）"
