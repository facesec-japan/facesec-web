#!/usr/bin/env bash
# 把 scripts/release-build.sh 产出的 dist/ 传到住客页的桶、刷新 CloudFront、冒烟。dev、staging、生产都调这一个。
# 用法：scripts/release-publish.sh <桶名> <CloudFront 分发 ID> <住客页地址，如 https://app.example.com>
# 要已经登好能写这个桶、刷这个分发的 AWS 身份（dev、staging：facesec-ci-<env>-sites；生产：release 堆栈的 CodeBuild 角色）。
set -euo pipefail
cd "$(dirname "$0")/.."
BUCKET="${1:?桶名}"; DIST="${2:?分发 ID}"; WEB="${3:?住客页地址}"; WEB="${WEB%/}"
[ -f dist/index.html ] || { echo "::error::没有 dist/index.html，先跑 scripts/release-build.sh" >&2; exit 1; }

# 带哈希的文件长期缓存，旧的先留着（正在用的页面还会来取）；其余（index.html、sw.js、manifest 等）不缓存，删掉多余的
if [ -d dist/assets ]; then
  aws s3 sync dist/assets "s3://$BUCKET/assets" --cache-control "public,max-age=31536000,immutable" --only-show-errors
fi
aws s3 sync dist "s3://$BUCKET" --exclude "assets/*" --delete --cache-control "no-cache" --only-show-errors
aws cloudfront create-invalidation --distribution-id "$DIST" --paths "/*" --query 'Invalidation.Id' --output text

code=""
for _ in $(seq 1 20); do
  code=$(curl -s -o /dev/null -w '%{http_code}' "$WEB/" || true)
  if [ "$code" = "200" ]; then break; fi
  sleep 15
done
[ "$code" = "200" ] || { echo "::error::住客页首页不是 200（最后一次 $code）" >&2; exit 1; }
# history 路由：房间链接、录入链接要回 index.html（200）
for path in "/p/smoke-test?room=101" "/host-entry/smoke-test-token-0000000000"; do
  c=$(curl -s -o /dev/null -w '%{http_code}' "$WEB$path" || true)
  [ "$c" = "200" ] || { echo "::error::$path 不是 200（$c），history 路由回退没生效" >&2; exit 1; }
done
# /v1 要到 API（404 或 401 说明转发通了；403 多半是落到了 S3）
api=$(curl -s -o /dev/null -w '%{http_code}' "$WEB/v1/__no_such_path__" || true)
case "$api" in 401|404) ;; *) echo "::error::/v1 经 CloudFront 没到 API（$api）" >&2; exit 1 ;; esac
# 第三方许可清单（/licenses 页读的）。先存下来再看第一行（curl | head 在 pipefail 下会报错，12/24 #52）
tpl=$(mktemp)
curl -fsS "$WEB/third-party-licenses.txt" -o "$tpl" || { echo "::error::/third-party-licenses.txt 取不到" >&2; exit 1; }
head -1 "$tpl" | grep -q '^# Third-party licenses' || { echo "::error::/third-party-licenses.txt 不是许可清单" >&2; exit 1; }
rm -f "$tpl"
# 链接里有令牌：Referrer-Policy 必须是 no-referrer
curl -sI "$WEB/" | grep -qi '^referrer-policy: *no-referrer' || { echo "::error::缺 Referrer-Policy: no-referrer" >&2; exit 1; }
echo "$WEB → 首页、/p、/host-entry 200；/v1 → $api；响应头 OK"
