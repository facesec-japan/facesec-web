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
