/* eslint-disable no-console -- 命令行工具：输出就是给人看的摘要 */
/**
 * 生成 SBOM 和第三方许可清单：node scripts/sbom/sbom-cli.ts [输出目录]（先 pnpm install）。
 * 默认写 sbom/facesec-web.cdx.json、sbom/THIRD_PARTY_NOTICES.md（中文说明，内部核对）、sbom/THIRD_PARTY_NOTICES.en.md（英文说明，给页面）。打印摘要（只报告，不失败）。
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { authorName, buildBom, notices, type PkgTexts, type PnpmNode } from "./sbom.ts";

const dir = process.argv[2] ?? "sbom";
const NAME = "facesec-web";
const list = (prod: boolean): PnpmNode[] =>
  JSON.parse(execFileSync("pnpm", ["list", "-r", "--depth", "Infinity", "--json", ...(prod ? ["--prod"] : [])], { encoding: "utf8", maxBuffer: 512 * 1024 * 1024 }));
const sha = (process.env.GITHUB_SHA ?? execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" })).trim().slice(0, 7);
const readPkg = (p: string): Record<string, unknown> | undefined => {
  try {
    return JSON.parse(readFileSync(join(p, "package.json"), "utf8"));
  } catch {
    return undefined;
  }
};
const readLicense = (p: string): unknown => {
  const pkg = readPkg(p);
  return pkg?.license ?? pkg?.licenses;
};
const isInstalled = (p: string) => existsSync(join(p, "package.json"));

const all = list(false);
// 名字@版本 → 装在哪（读许可证原文用）
const where = new Map<string, string>();
const walk = (n: PnpmNode) => {
  for (const [k, c] of Object.entries({ ...n.dependencies, ...n.optionalDependencies, ...n.devDependencies })) {
    const key = `${k}@${c.version}`;
    if (c.path && !where.has(key)) {
      where.set(key, c.path);
      walk(c);
    }
  }
};
all.forEach(walk);
const readTexts = (name: string, version: string): PkgTexts | undefined => {
  const p = where.get(`${name}@${version}`);
  if (!p || !existsSync(p)) return undefined;
  const files = readdirSync(p);
  const pick = (re: RegExp) => {
    const f = files.find((x) => re.test(x));
    return f ? readFileSync(join(p, f), "utf8") : undefined;
  };
  return {
    license: pick(/^(licen[cs]e|copying)(\.(md|txt|markdown))?$/i),
    notice: pick(/^notice(\.(md|txt|markdown))?$/i),
    author: authorName(readPkg(p)?.author),
  };
};
// Apache-2.0 标准原文（到「END OF TERMS AND CONDITIONS」为止）：包里没带原文的 Apache 包附这份
const apache = readFileSync(new URL("./licenses/Apache-2.0.txt", import.meta.url), "utf8");

const { bom, stats } = buildBom({ all, prod: list(true), readLicense, isInstalled, name: NAME, version: sha });
mkdirSync(dir, { recursive: true });
writeFileSync(join(dir, `${NAME}.cdx.json`), JSON.stringify(bom, null, 2) + "\n");
const md = notices(bom, readTexts, "zh", { apache });
writeFileSync(join(dir, "THIRD_PARTY_NOTICES.md"), md + "\n");
// 页面用英文版（T7 12/24）：固定说明换成英文，许可证原文照旧
writeFileSync(join(dir, "THIRD_PARTY_NOTICES.en.md"), notices(bom, readTexts, "en", { apache }) + "\n");
const listed = Number(/生产依赖 (\d+) 个/.exec(md)?.[1] ?? 0);
const uniq = (md.match(/^### \[L\d+\]/gm) ?? []).length;
const filled = (md.match(/包里没带原文，(附标准原文|用标准原文)/g) ?? []).length;
const missing = (md.match(/也没有标准原文可补/g) ?? []).length;
const noticeN = (md.match(/^### \[N\d+\]/gm) ?? []).length;
console.log(`SBOM 写好了：${join(dir, `${NAME}.cdx.json`)}（CycloneDX 1.5，${NAME}@${sha}）`);
console.log(`第三方包 ${stats.components} 个：生产 ${stats.prod}、只开发用 ${stats.dev}（其中别的平台的可选包、本机没装的 ${stats.notInstalled} 个，许可证不读）`);
console.log(`没写许可证的 ${stats.noLicense.length} 个${stats.noLicense.length ? "：" + stats.noLicense.slice(0, 20).join("、") : ""}`);
console.log(`生产依赖里的传染性许可证（GPL、LGPL、MPL、EPL 等，只报告）${stats.copyleftProd.length} 个${stats.copyleftProd.length ? "：" + stats.copyleftProd.join("、") : ""}`);
console.log(`第三方许可清单：${join(dir, "THIRD_PARTY_NOTICES.md")}、英文版 THIRD_PARTY_NOTICES.en.md（生产依赖 ${listed} 个；原文 ${uniq} 份（一样的只印一次）；包里没带原文、用标准原文补的 ${filled} 个；补不了的 ${missing} 个；NOTICE ${noticeN} 份）`);
