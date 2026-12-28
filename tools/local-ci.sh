#!/usr/bin/env bash
# facesec-web 本地全套（ISSUE-20261227-0434）：和 .github/workflows/ci.yml 全套那一次（每 2 小时的定时、手动）跑的一模一样。
#
#   tools/local-ci.sh            # 在当前提交（HEAD）的干净副本里跑全套：secrets、deps、test、webkit
#   tools/local-ci.sh --here     # 直接在工作区跑（没提交的改动也算；PR 上不能贴这种结果）
#   tools/local-ci.sh --only test,webkit
#   tools/local-ci.sh --keep     # 跑完留着临时副本（查失败用）
#   tools/local-ci.sh --quick    # 只跑 PR、合进 main 时 GitHub 跑的那几样（secrets、lint、typecheck）
#   tools/local-ci.sh --post 74  # 跑完把结果贴成 PR #74 的评论（要 gh；PR 的头提交要和 HEAD 一样）
#
# 步骤、版本和 CI 对齐：
#   secrets  gitleaks v8.24.3（有 docker 用同一个镜像，没有就下官方二进制、对写死的官方 SHA-256），.gitleaks.toml，只扫当前代码
#   deps     node scripts/audit-deps.mjs（高危、严重失败）
#   test     pnpm install --frozen-lockfile → lint → typecheck → test → build → e2e（CI=1，Chrome）
#   webkit   playwright install webkit → e2e:webkit（CI=1）
#   Node 24（CI 的 setup-node 24；本机不是 24 就下 nodejs.org 的 24.x、对 SHASUMS256，放缓存）
#   pnpm 照 package.json 的 packageManager；时区 UTC（和 runner 一样）
#
# 最后印「提交号＋过了几项＋失败几项＋用了多久」，同样的内容写进 .local-ci/summary.md（贴进 PR）。
# 每一步的输出在 .local-ci/<步骤>.log。有一项失败退出码就是 1。
# 不用任何密钥、不连 AWS；只从 npm、nodejs.org、GitHub 下载工具。
set -uo pipefail
# GitHub 的 runner 是 UTC；工作区多半是日本时间，日期边上的测试会不一样（T1 12/27 05:17 platform 那边红过 48 个）
export TZ=UTC

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
JOBS="secrets,deps,test,webkit"
HERE=0
KEEP=0
QUICK=0
POST=""
while [ $# -gt 0 ]; do
  case "$1" in
    --here) HERE=1 ;;
    --keep) KEEP=1 ;;
    --only) shift; JOBS="${1:?--only 后面写 secrets,deps,test,webkit 里的几个}" ;;
    --quick) QUICK=1; JOBS="secrets,test" ;;
    --post) shift; POST="${1:?--post 后面写 PR 号}" ;;
    -h|--help) sed -n '2,20p' "$0"; exit 0 ;;
    *) echo "不认得的参数：$1（--here、--keep、--only a,b）" >&2; exit 2 ;;
  esac
  shift
done

CACHE="${XDG_CACHE_HOME:-$HOME/.cache}/facesec-ci"
OUT="$ROOT/.local-ci"
mkdir -p "$CACHE" "$OUT"
rm -f "$OUT"/*.log "$OUT/summary.md"

GITLEAKS_VERSION="8.24.3"
NODE_MAJOR="24"
START=$(date +%s)
PASS=0
FAIL=0
LINES=()

has_job() { [[ ",$JOBS," == *",$1,"* ]]; }
say() { printf '%s\n' "$*" >&2; }

case "$(uname -m)" in
  x86_64|amd64) ARCH_NODE="x64"; ARCH_GL="x64" ;;
  aarch64|arm64) ARCH_NODE="arm64"; ARCH_GL="arm64" ;;
  *) say "这台机器的 CPU（$(uname -m)）没准备，只支持 x64、arm64"; exit 2 ;;
esac
case "$(uname -s)" in
  Linux) OS_NODE="linux"; OS_GL="linux" ;;
  Darwin) OS_NODE="darwin"; OS_GL="darwin" ;;
  *) say "只支持 Linux、macOS"; exit 2 ;;
esac

sha256() { if command -v sha256sum >/dev/null; then sha256sum "$1" | cut -d' ' -f1; else shasum -a 256 "$1" | cut -d' ' -f1; fi; }

# ---- Node 24 ----
NOTE_NODE=""
if [ "$(node -p 'process.versions.node.split(".")[0]' 2>/dev/null)" != "$NODE_MAJOR" ]; then
  NODE_DIR="$(ls -d "$CACHE"/node-v${NODE_MAJOR}.*-${OS_NODE}-${ARCH_NODE} 2>/dev/null | sort -V | tail -1)"
  if [ -z "$NODE_DIR" ]; then
    say "· 本机 Node 不是 ${NODE_MAJOR}，下载 nodejs.org 的 ${NODE_MAJOR}.x …"
    VER="$(curl -fsSL https://nodejs.org/dist/index.json | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const v=JSON.parse(s).find(x=>x.version.startsWith("v'"$NODE_MAJOR"'."));console.log(v?v.version:"")})')"
    if [ -n "$VER" ]; then
      TGZ="node-${VER}-${OS_NODE}-${ARCH_NODE}.tar.gz"
      if curl -fsSL -o "$CACHE/$TGZ" "https://nodejs.org/dist/${VER}/${TGZ}" &&
        curl -fsSL -o "$CACHE/SHASUMS256-${VER}.txt" "https://nodejs.org/dist/${VER}/SHASUMS256.txt" &&
        grep " ${TGZ}\$" "$CACHE/SHASUMS256-${VER}.txt" | grep -q "^$(sha256 "$CACHE/$TGZ") "; then
        tar -xzf "$CACHE/$TGZ" -C "$CACHE" && NODE_DIR="$CACHE/node-${VER}-${OS_NODE}-${ARCH_NODE}"
      else
        say "  Node ${NODE_MAJOR} 没下下来或校验和不对"
      fi
      rm -f "$CACHE/$TGZ"
    fi
  fi
  if [ -n "$NODE_DIR" ] && [ -x "$NODE_DIR/bin/node" ]; then
    export PATH="$NODE_DIR/bin:$PATH"
  else
    NOTE_NODE="Node $(node -v)（CI 是 ${NODE_MAJOR}）"
  fi
fi

# ---- pnpm：照 packageManager ----
PNPM_WANT="$(node -p 'require(process.argv[1]).packageManager.split("@")[1]' "$ROOT/package.json")"
if [ "$(pnpm -v 2>/dev/null)" = "$PNPM_WANT" ]; then
  PNPM=(pnpm)
else
  PNPM=(npx -y "pnpm@${PNPM_WANT}")
fi

# ---- gitleaks ----
gitleaks_cmd() {
  # $1 = 要扫的目录
  if command -v docker >/dev/null && docker info >/dev/null 2>&1; then
    docker run --rm -v "$1:/repo" "ghcr.io/gitleaks/gitleaks:v${GITLEAKS_VERSION}" dir /repo --config /repo/.gitleaks.toml --redact --no-banner -v
    return
  fi
  local bin="$CACHE/gitleaks-${GITLEAKS_VERSION}/gitleaks"
  if [ ! -x "$bin" ]; then
    # 官方 checksums 里的值写死在这里（版本跟着 ci.yml 换时一起换）；下下来对不上就停，不用
    local tgz="gitleaks_${GITLEAKS_VERSION}_${OS_GL}_${ARCH_GL}.tar.gz" want
    case "$tgz" in
      gitleaks_8.24.3_linux_x64.tar.gz) want=9991e0b2903da4c8f6122b5c3186448b927a5da4deef1fe45271c3793f4ee29c ;;
      gitleaks_8.24.3_linux_arm64.tar.gz) want=5f2edbe1f49f7b920f9e06e90759947d3c5dfc16f752fb93aaafc17e9d14cf07 ;;
      gitleaks_8.24.3_darwin_x64.tar.gz) want=41c44ae8ad1d6eef57d4526ad0fd67d8129eee9a856f55c2b3b9395fd3d9ec0f ;;
      gitleaks_8.24.3_darwin_arm64.tar.gz) want=b90f13bb8c90ab72083d9b0c842e39dafb82c0e5c3f872f407366b7a58909013 ;;
      *) echo "没有 ${tgz} 的校验和（换了 gitleaks 版本要把官方 checksums 抄进来）"; return 1 ;;
    esac
    mkdir -p "$CACHE/gitleaks-${GITLEAKS_VERSION}"
    curl -fsSL -o "$CACHE/$tgz" "https://github.com/gitleaks/gitleaks/releases/download/v${GITLEAKS_VERSION}/$tgz" || { echo "gitleaks 下载不了"; return 1; }
    if [ "$(sha256 "$CACHE/$tgz")" != "$want" ]; then
      rm -f "$CACHE/$tgz"; echo "gitleaks ${tgz} 的 SHA-256 和官方的对不上，不用"; return 1
    fi
    tar -xzf "$CACHE/$tgz" -C "$CACHE/gitleaks-${GITLEAKS_VERSION}" gitleaks
    rm -f "$CACHE/$tgz"
    [ -x "$bin" ] || { echo "gitleaks 解不出来"; return 1; }
  fi
  (cd "$1" && "$bin" dir . --config .gitleaks.toml --redact --no-banner -v)
}

# ---- 在哪里跑 ----
SHA="$(git -C "$ROOT" rev-parse --short=7 HEAD)"
if [ "$HERE" = 1 ]; then
  WORK="$ROOT"
  WHERE="工作区（含没提交的改动）"
  [ -n "$(git -C "$ROOT" status --porcelain)" ] && SHA="${SHA}+改动"
else
  WORK="${TMPDIR:-/tmp}/facesec-web-ci-${SHA}"
  rm -rf "$WORK"
  git -C "$ROOT" worktree prune
  git -C "$ROOT" worktree add -q --detach "$WORK" HEAD || { say "临时副本建不起来"; exit 2; }
  WHERE="提交 ${SHA} 的干净副本"
  [ -n "$(git -C "$ROOT" status --porcelain --untracked-files=no)" ] && say "· 提醒：工作区有没提交的改动，这次不算（要算用 --here）"
fi
cleanup() { [ "$HERE" = 1 ] || [ "$KEEP" = 1 ] || { git -C "$ROOT" worktree remove --force "$WORK" 2>/dev/null; rm -rf "$WORK"; }; }
trap cleanup EXIT

# ---- 和 CI 不一样的地方（印在结果里） ----
DIFFS=()
[ -n "$NOTE_NODE" ] && DIFFS+=("$NOTE_NODE")
if has_job secrets && ! { command -v docker >/dev/null && docker info >/dev/null 2>&1; }; then DIFFS+=("gitleaks 用官方二进制（CI 用同版本的 docker 镜像）"); fi
if has_job test; then DIFFS+=("Chrome 用本机装的 $(google-chrome --version 2>/dev/null | grep -oE '[0-9]+' | head -1 || echo '?') 版（CI 用 runner 自带的）"); fi
if has_job webkit; then DIFFS+=("WebKit 不装系统依赖（CI 是 --with-deps）"); fi
[ "$QUICK" = 1 ] && DIFFS+=("--quick：只跑 PR 上那几样，不能当全套贴")

# ---- 一步 ----
STOP_JOB=""
step() {
  # step <job> <名字> <命令…>；同一个 job 里前面失败了，后面的记「没跑」（和 CI 一样）
  local job="$1" name="$2"; shift 2
  if [ "$STOP_JOB" = "$job" ]; then
    LINES+=("| ${job} | ${name} | 没跑（前面失败） | |"); return 1
  fi
  local t0=$(date +%s) log="$OUT/${job}-${name}.log"
  say "▶ ${job} · ${name}"
  if (cd "$WORK" && "$@") >"$log" 2>&1; then
    PASS=$((PASS + 1)); LINES+=("| ${job} | ${name} | 过 | $(( $(date +%s) - t0 ))s |")
  else
    FAIL=$((FAIL + 1)); STOP_JOB="$job"; LINES+=("| ${job} | ${name} | **失败**（.local-ci/${job}-${name}.log） | $(( $(date +%s) - t0 ))s |")
    say "  ✗ 失败，最后几行："; tail -15 "$log" | sed 's/^/    /' >&2
    return 1
  fi
}

# CI 的 secrets、deps 两个 job 不装依赖，先跑。
# secrets 扫的是「仓库里的文件」：--here 时把跟踪的和没忽略的新文件拷到临时目录再扫（不扫 node_modules、dist，和 CI 的检出一样）
if has_job secrets; then
  SCAN="$WORK"
  if [ "$HERE" = 1 ]; then
    SCAN="$(mktemp -d)"
    (cd "$ROOT" && git ls-files -z -co --exclude-standard | tar --null -T - -cf - | tar -xf - -C "$SCAN")
  fi
  step secrets gitleaks gitleaks_cmd "$SCAN"
  [ "$SCAN" = "$WORK" ] || rm -rf "$SCAN"
fi
if has_job deps; then step deps audit node scripts/audit-deps.mjs; fi
STOP_JOB=""
if has_job test || has_job webkit; then
  step test install "${PNPM[@]}" install --frozen-lockfile
  INSTALLED=$?
fi
if has_job test; then
  [ "${INSTALLED:-1}" = 0 ] || STOP_JOB=test
  step test lint "${PNPM[@]}" lint
  step test typecheck "${PNPM[@]}" typecheck
  if [ "$QUICK" = 0 ]; then
    step test unit "${PNPM[@]}" test
    step test build "${PNPM[@]}" build
    step test e2e env CI=1 "${PNPM[@]}" e2e
  fi
fi
if has_job webkit; then
  STOP_JOB=""
  [ "${INSTALLED:-1}" = 0 ] || STOP_JOB=webkit
  step webkit install-webkit "${PNPM[@]}" exec playwright install webkit
  step webkit e2e-webkit env CI=1 "${PNPM[@]}" e2e:webkit
fi

# ---- 结果 ----
SECS=$(( $(date +%s) - START ))
DUR="$((SECS / 60))分$((SECS % 60))秒"
NODEV="$(node -v)"
{
  if [ "$QUICK" = 1 ]; then
    echo "### 本地短跑（tools/local-ci.sh --quick，不是全套）"
    echo
    echo "提交 \`${SHA}\` · 短跑 ${PASS} 项过 · 失败 ${FAIL} 项 · 用时 ${DUR}"
  else
    echo "### 本地全套（tools/local-ci.sh）"
    echo
    echo "提交 \`${SHA}\` · 过 ${PASS} 项 · 失败 ${FAIL} 项 · 用时 ${DUR}"
  fi
  echo
  echo "在：${WHERE}；Node ${NODEV}、pnpm ${PNPM_WANT}、gitleaks ${GITLEAKS_VERSION}；跑的：${JOBS}$([ "$QUICK" = 1 ] && echo "（--quick）")"
  if [ ${#DIFFS[@]} -gt 0 ]; then
    echo
    echo "和 CI 不一样："
    printf -- '- %s\n' "${DIFFS[@]}"
  fi
  echo
  echo "| job | 步骤 | 结果 | 用时 |"
  echo "|---|---|---|---|"
  printf '%s\n' "${LINES[@]}"
} >"$OUT/summary.md"
cat "$OUT/summary.md"
echo
echo "提交 ${SHA}  过 ${PASS} 项  失败 ${FAIL} 项  用时 ${DUR}"
if [ -n "$POST" ]; then
  REPO="$(git -C "$ROOT" remote get-url origin | sed -E 's#(git@github.com:|https://github.com/)##; s#\.git$##')"
  HEAD_PR="$(gh api "repos/$REPO/pulls/$POST" --jq .head.sha 2>/dev/null)"
  if [ "$HERE" = 1 ] || [ "$QUICK" = 1 ] || [ "${HEAD_PR:0:7}" != "${SHA:0:7}" ]; then
    say "不贴：--here／--quick 的结果，或者 PR #$POST 的头提交（${HEAD_PR:0:7}）不是 ${SHA}"
  else
    gh api "repos/$REPO/issues/$POST/comments" -F body=@"$OUT/summary.md" --jq '"贴在 \(.html_url)"' || say "贴不上 PR #$POST"
  fi
fi
[ "$FAIL" = 0 ]
