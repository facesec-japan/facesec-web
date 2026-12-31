import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// 部署的批准只由老板在网页上点（T11 12/25 07:04，ISSUE-0725 ⑬；照 platform #580）：
// 对话用的 GitHub 账号就是老板的，「要人批准」挡不住一个有审批权限的令牌自己去批。所以工作流、脚本里一处都不许调批准的接口。
describe("没有任何工作流、脚本替人批准部署", () => {
  const root = join(__dirname, "..");
  const files = (dir: string, ext: RegExp): string[] =>
    readdirSync(join(root, dir), { withFileTypes: true }).flatMap((d) =>
      d.isDirectory() ? files(join(dir, d.name), ext) : ext.test(d.name) && !d.name.endsWith(".test.ts") ? [join(dir, d.name)] : [],
    );
  const all = [...files(".github/workflows", /\.ya?ml$/), ...files("scripts", /\.(mjs|js|ts|sh|py)$/), ...files("tools", /\.(mjs|js|ts|sh|py)$/)];

  it("扫得到东西（工作流、脚本都在里面）", () => {
    expect(all).toContain(join(".github/workflows", "deploy-dev.yml"));
    expect(all).toContain(join("scripts", "check-i18n.mjs"));
  });

  it.each([
    ["GitHub 环境的批准（pending_deployments）", /pending_deployments/],
    ["CodePipeline 的批准（put-approval-result／PutApprovalResult）", /put-approval-result|PutApprovalResult/i],
  ])("不调 %s", (_name, re) => {
    const hits = all.filter((f) => re.test(readFileSync(join(root, f), "utf8")));
    expect(hits).toEqual([]);
  });
});

// 本地全套和 CI 一模一样（ISSUE-20261227-0434）：ci.yml 里每一条 run、gitleaks 的版本，tools/local-ci.sh 里都要有
describe("tools/local-ci.sh 跟着 ci.yml", () => {
  const root = join(__dirname, "..");
  const ci = readFileSync(join(root, ".github/workflows/ci.yml"), "utf8");
  const local = readFileSync(join(root, "tools/local-ci.sh"), "utf8");

  it("ci.yml 的每条命令本地都跑", () => {
    const runs = [...ci.matchAll(/^\s*- run: (.+)$/gm)].map((m) => m[1]!.trim());
    expect(runs.length).toBeGreaterThan(5);
    const missing = runs.filter((cmd) => {
      const [tool, ...rest] = cmd.split(/\s+/);
      const args = rest.join(" ");
      if (tool === "pnpm") return !local.includes(`"\${PNPM[@]}" ${args.replace(/ --with-deps/, "")}`);
      return !local.includes(cmd);
    });
    expect(missing).toEqual([]);
  });

  it("gitleaks 版本一样", () => {
    const v = /gitleaks:v([\d.]+)/.exec(ci)?.[1];
    expect(v).toBeTruthy();
    expect(local).toContain(`GITLEAKS_VERSION="${v}"`);
    // 下载的二进制对的是写死的官方 SHA-256：换版本时四种都要抄进来
    for (const f of ["linux_x64", "linux_arm64", "darwin_x64", "darwin_arm64"]) expect(local).toMatch(new RegExp(`gitleaks_${v}_${f}\\.tar\\.gz\\) want=[0-9a-f]{64} ;;`));
  });

  it("Node 大版本一样", () => {
    const v = /node-version: (\d+)/.exec(ci)?.[1];
    expect(local).toContain(`NODE_MAJOR="${v}"`);
  });
});

// 省钱（ISSUE-20261227-0434，T0 12/27 18:09、18:51；T11 18:25、19:15；T21 19:32）：
// PR、合进 main 只跑短的；全套只在定时（每 2 小时）和手动；部署只认 main 上真跑绿了的全套
describe("全套每 2 小时一次，部署只认它", () => {
  const root = join(__dirname, "..");
  const ci = readFileSync(join(root, ".github/workflows/ci.yml"), "utf8");
  const dev = readFileSync(join(root, ".github/workflows/deploy-dev.yml"), "utf8");
  const full = "github.event_name == 'schedule' || github.event_name == 'workflow_dispatch'";
  const job = (name: string) => ci.split(new RegExp(`^  ${name}:$`, "m"))[1]!.split(/^ {2}[\w-]+:$/m)[0]!;

  it("定时、手动都能跑；定时的 gate 看 main 上跑绿过全套没有", () => {
    expect(ci).toMatch(/^ {2}schedule:\n {4}# .+\n {4}- cron: "22 23,1,3,5,7,9,11,13,15 \* \* \*"$/m);
    expect(ci).toMatch(/^ {2}workflow_dispatch:$/m);
    expect(job("gate")).toContain("if: github.event_name == 'schedule'");
    expect(job("gate")).toContain('.head_branch == "main")] | length');
  });

  it("全套的几样只在定时、手动；secrets 每次都跑；依赖在锁文件变了时也查", () => {
    expect(job("test")).toContain(`FULL: \${{ ${full} }}`);
    for (const cmd of ["pnpm test", "pnpm build", "pnpm e2e"]) expect(job("test")).toContain(`- run: ${cmd}\n        if: env.FULL == 'true'`);
    expect(job("test")).toMatch(/pnpm-lock\\\.yaml\|package\\\.json[^\n]+then\n\s+node scripts\/audit-deps\.mjs\n/);
    expect(job("webkit")).toContain(`(${full})`);
    expect(job("deps")).toContain(`(${full})`);
    expect(job("secrets")).not.toContain("event_name");
    for (const j of ["test", "webkit", "secrets", "deps"]) expect(job(j), j).toContain("needs: gate");
    // 只读：不因为后面接着部署就多拿权限（T11 18:25）；只有 kick-deploy-dev 能起 deploy-dev（actions: write）
    expect(ci.split(/^ {2}kick-deploy-dev:$/m)[0]).not.toMatch(/id-token|: write/);
    expect(ci).not.toContain("id-token");
  });

  it("定时不起也一天至少一次：nightly-security 看 main 没跑过全套就起 ci.yml", () => {
    const n = readFileSync(join(root, ".github/workflows/nightly-security.yml"), "utf8");
    const fullCi = n.split(/^ {2}full-ci:$/m)[1]!;
    expect(fullCi).toContain("actions: write");
    expect(fullCi).toContain('select((.event == "schedule" or .event == "workflow_dispatch") and .head_branch == "main" and (.status != "completed" or .conclusion == "success"))');
    expect(fullCi).toContain('gh workflow run ci.yml --repo "$GITHUB_REPOSITORY" --ref main');
    // 起的那个作业不碰代码、不拿别的写权限
    expect(fullCi).not.toContain("checkout");
    expect(fullCi).not.toMatch(/contents: write|id-token/);
  });

  it("bot 起的全套（不触发 workflow_run）由 kick-deploy-dev 起 deploy-dev，deploy-dev 等它跑完、核过再部署", () => {
    const kick = ci.split(/^ {2}kick-deploy-dev:$/m)[1]!;
    expect(kick).toContain("needs: [test, webkit, secrets, deps]");
    expect(kick).toContain("github.event_name == 'workflow_dispatch' && github.ref == 'refs/heads/main' && github.actor == 'github-actions[bot]'");
    for (const j of ["test", "webkit", "secrets", "deps"]) expect(kick).toContain(`needs.${j}.result == 'success'`);
    expect(kick).toMatch(/permissions:\n {6}actions: write\n {4}steps:/);
    expect(kick).not.toContain("checkout");
    expect(kick).toContain('-f ref=main -f "inputs[after_ci_run]=${GITHUB_RUN_ID}"');
    expect(dev).toMatch(/after_ci_run:\n(?: {8}.+\n)+? {8}type: string/);
    expect(dev).toContain('[ "$path" = ".github/workflows/ci.yml" ] && [ "$ev" = workflow_dispatch ] && [ "$br" = main ]');
    expect(dev).toContain('[ "$concl" = success ]');
    expect(dev.split('elif [ -n "$AFTER_CI" ]')[1]!.split("else")[0]).toContain('select((.name == "test" or .name == "webkit") and .conclusion == "success")');
  });

  it("deploy-dev 只认 main 上真跑绿了的全套（定时 gate 没跑的那次不部署）", () => {
    expect(dev).toContain("(github.event.workflow_run.event == 'schedule' || github.event.workflow_run.event == 'workflow_dispatch') && github.event.workflow_run.head_branch == 'main'");
    expect(dev).toContain('{ [ "$RUN_EVENT" = "schedule" ] || [ "$RUN_EVENT" = "workflow_dispatch" ]; } && [ "$RUN_BRANCH" = "main" ]');
    expect(dev).toContain('select((.name == "test" or .name == "webkit") and .conclusion == "success")');
    expect(dev).toContain('select((.event == "schedule" or .event == "workflow_dispatch") and .head_branch == "main")');
    expect(dev).not.toContain("event=push");
    expect(dev).not.toContain('"push"');
    expect(dev).toContain("ref: ${{ needs.check.outputs.sha }}");
    expect(dev).toContain("needs.check.outputs.sha != ''");
  });
});

// 1/4 staging 第 6 步（07-运维/staging部署_0104_步骤单.md；T9 0900 12/27 04:27）：住客页自己的 deploy-staging，能填 commit（照 platform #720）
describe("deploy-staging：只手动、只认 main 上真跑绿全套的提交；部署那段和 deploy-dev 一样", () => {
  const root = join(__dirname, "..");
  const dev = readFileSync(join(root, ".github/workflows/deploy-dev.yml"), "utf8");
  const stg = readFileSync(join(root, ".github/workflows/deploy-staging.yml"), "utf8");

  it("只 workflow_dispatch，带 commit 输入；运行名写部署的提交", () => {
    const on = stg.split(/^on:$/m)[1]!.split(/^concurrency:$/m)[0]!;
    expect(on.trim().split("\n")[0]).toBe("workflow_dispatch:");
    expect(on).not.toMatch(/push|schedule|workflow_run|pull_request/);
    expect(on).toMatch(/commit:\n {8}description: .+\n {8}required: false/);
    expect(stg).toContain("run-name: deploy-staging ${{ inputs.commit || github.sha }}");
  });

  it("核四样：40 位、在 main 上、本文件一样、全套真跑绿（test、webkit）", () => {
    expect(stg).toContain('[[ "$c" =~ ^[0-9a-f]{40}$ ]]');
    expect(stg).toContain('git merge-base --is-ancestor "$c" "$GITHUB_SHA"');
    expect(stg).toContain('git diff --quiet "$c" "$GITHUB_SHA" -- .github/workflows/deploy-staging.yml');
    expect(stg).toContain('select(.event == "schedule" or .event == "workflow_dispatch")');
    expect(stg).toContain('[ "$br" = main ] || [ "$same_ci" = true ] || continue');
    expect(stg).toContain('select((.name == "test" or .name == "webkit") and .conclusion == "success")');
    expect(stg).toContain('if [ "${GITHUB_REF}" != "refs/heads/main" ]');
  });

  it("部署那段和 deploy-dev 一样，只换环境名", () => {
    const job = (f: string) => f.slice(f.indexOf("\n  deploy:\n"));
    const asDev = job(stg)
      .replace("environment: staging", "environment: dev")
      .replace("ENV_NAME: staging", "ENV_NAME: dev")
      .replace("web-deploy-staging-", "web-deploy-dev-")
      .replace("web-sites-staging-", "web-sites-dev-")
      .replace("facesec-platform 的 deploy-staging ⑦", "facesec-platform 的 deploy-dev ⑦")
      .replace("## deploy-staging（住客页）", "## deploy-dev（住客页）");
    expect(asDev).toBe(job(dev));
    expect(job(stg)).toContain("ref: ${{ needs.check.outputs.sha }}");
  });
});

// 上生产走甲（T0 12/30 15:49、T9 17:06）：构建、上传冒烟都在仓库脚本里，dev、staging、生产（release 堆栈 CodeBuild）调同一份
describe("release-build.sh、release-publish.sh：三个环境同一份", () => {
  const root = join(__dirname, "..");
  const build = readFileSync(join(root, "scripts/release-build.sh"), "utf8");
  const publish = readFileSync(join(root, "scripts/release-publish.sh"), "utf8");
  for (const f of ["deploy-dev.yml", "deploy-staging.yml"]) {
    it(`${f} 调这两个脚本，自己不再写构建、上传那几行`, () => {
      const w = readFileSync(join(root, ".github/workflows", f), "utf8");
      expect(w).toContain('run: scripts/release-build.sh "$ENV_NAME"');
      expect(w).toContain('run: scripts/release-publish.sh "$BUCKET" "$DIST" "$WEB"');
      expect(w).not.toMatch(/pnpm build|aws s3 sync|create-invalidation/);
    });
  }
  it("构建：不开模拟活体、开房东首页、带许可清单", () => {
    expect(build).toContain("set -euo pipefail");
    expect(build).toContain("unset VITE_API_BASE_URL VITE_MOCK_LIVENESS");
    expect(build).toContain("export VITE_TENANT_PORTAL=1");
    expect(build).toContain("pnpm install --frozen-lockfile");
    expect(build).toContain("grep -lq 'mock-liveness' dist/assets/*.js");
    expect(build).toContain("cp sbom/THIRD_PARTY_NOTICES.en.md dist/third-party-licenses.txt");
  });
  it("构建：要说是哪个环境；prod 关死证件拍照调试栏、包里查一遍（T11 12/31 10:24）", () => {
    expect(build).toContain("dev|staging|prod) ;;");
    expect(build).toContain('if [ "$env_name" = prod ]; then export VITE_CAPDEBUG=off; else unset VITE_CAPDEBUG; fi');
    expect(build).toContain(`if [ "$env_name" = prod ] && grep -lq 'capdebug' dist/assets/*.js; then`);
  });
  it("上传冒烟：缓存分两种、history 路由、/v1、许可清单、no-referrer", () => {
    expect(publish).toContain('--cache-control "public,max-age=31536000,immutable"');
    expect(publish).toContain('--exclude "assets/*" --delete --cache-control "no-cache"');
    expect(publish).toContain('"/p/smoke-test?room=101" "/host-entry/smoke-test-token-0000000000"');
    expect(publish).toContain('case "$api" in 401|404)');
    expect(publish).toContain("^# Third-party licenses");
    expect(publish).toContain("referrer-policy: *no-referrer");
  });
});
