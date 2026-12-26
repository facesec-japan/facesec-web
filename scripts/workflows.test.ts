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
  const all = [...files(".github/workflows", /\.ya?ml$/), ...files("scripts", /\.(mjs|js|ts|sh|py)$/)];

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
