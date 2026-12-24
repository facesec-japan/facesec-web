// SBOM 和第三方许可清单（scripts/sbom/sbom.ts）：和 facesec-platform tests/security/test/sbom.test.ts 同一组向量，多 notices
import { describe, expect, it } from "vitest";
import { buildBom, isSpdxExpression, isWorkspace, notices, purl, toLicenses, type PnpmNode } from "./sbom.ts";

const b: PnpmNode = { version: "2.0.0", path: "/nm/b" };
const a = (): PnpmNode => ({ version: "1.0.0", path: "/nm/a", dependencies: { b } });
const c: PnpmNode = { version: "3.0.0", path: "/nm/c", dependencies: { a: a() } };
const d: PnpmNode = { version: "1.0.0", path: "/nm/d-other-platform" };
const scoped: PnpmNode = { version: "4.0.0", path: "/nm/scoped" };
const ALL: PnpmNode[] = [{ name: "facesec-web", version: "0.0.0", dependencies: { a: a(), "@x/scoped": scoped }, devDependencies: { c }, optionalDependencies: { d } }];
const PROD: PnpmNode[] = [{ name: "facesec-web", version: "0.0.0", dependencies: { a: a(), "@x/scoped": scoped }, optionalDependencies: { d } }];
const LIC: Record<string, unknown> = { "/nm/a": "MIT", "/nm/b": "GPL-3.0-only", "/nm/scoped": { type: "Apache-2.0" } };
const build = () =>
  buildBom({
    all: ALL,
    prod: PROD,
    readLicense: (p) => LIC[p],
    isInstalled: (p) => p !== "/nm/d-other-platform",
    name: "facesec-web",
    version: "abc1234",
    now: new Date("2026-12-24T00:00:00Z"),
    uuid: "00000000-0000-4000-8000-000000000000",
  });

describe("SBOM", () => {
  it("组件、生产/开发、许可证、统计", () => {
    const { bom, stats } = build();
    const by = Object.fromEntries(bom.components.map((x) => [x["bom-ref"], x]));
    expect(by["pkg:npm/a@1.0.0"]?.scope).toBe("required");
    expect(by["pkg:npm/c@3.0.0"]?.scope).toBe("excluded");
    expect(by["pkg:npm/%40x/scoped@4.0.0"]?.licenses).toEqual([{ expression: "Apache-2.0" }]);
    expect(stats).toEqual({ components: 5, prod: 4, dev: 1, notInstalled: 1, noLicense: ["c@3.0.0"], copyleftProd: ["b@2.0.0（GPL-3.0-only）"] });
  });
  it("bom-ref 唯一、顶层只在 metadata、依赖不悬空、输出稳定", () => {
    const { bom } = build();
    const refs = bom.components.map((x) => x["bom-ref"]);
    expect(new Set(refs).size).toBe(refs.length);
    expect(refs).not.toContain(bom.metadata.component["bom-ref"]);
    const known = new Set([...refs, bom.metadata.component["bom-ref"]]);
    for (const dep of bom.dependencies) {
      expect(known.has(dep.ref)).toBe(true);
      for (const x of dep.dependsOn) expect(known.has(x)).toBe(true);
    }
    expect(build().bom.components).toEqual(bom.components);
  });
  it("小工具：purl、工作区、SPDX、许可证字段", () => {
    expect(purl("@scope/name", "1.2.3")).toBe("pkg:npm/%40scope/name@1.2.3");
    expect(isWorkspace("link:../x") && !isWorkspace("1.0.0")).toBe(true);
    expect(isSpdxExpression("(MIT OR CC0-1.0)")).toBe(true);
    expect(isSpdxExpression("MIT and ISC")).toBe(false);
    expect(toLicenses([{ type: "MIT" }])).toEqual([{ expression: "MIT" }]);
  });
});

describe("第三方许可清单", () => {
  it("只列生产依赖（没装的不列），带许可证原文；没有原文的写明", () => {
    const { bom } = build();
    const texts: Record<string, string> = { "a@1.0.0": "MIT License\n\nCopyright (c) A", "b@2.0.0": "GNU GPL v3 ```x```" };
    const md = notices(bom, (n, v) => texts[`${n}@${v}`]);
    expect(md).toContain("# 第三方许可（facesec-web abc1234）");
    expect(md).toContain("生产依赖 3 个");
    expect(md).toContain("## a@1.0.0 — MIT\n\n```\nMIT License\n\nCopyright (c) A\n```");
    expect(md).toContain("## @x/scoped@4.0.0 — Apache-2.0\n\n（包里没有许可证文件；许可证原文：https://spdx.org/licenses/Apache-2.0.html）");
    expect(md).not.toContain("c@3.0.0");
    expect(md).not.toContain("d@1.0.0");
    // 原文里的 ``` 不会把代码块提前关掉
    expect(md).toContain("GNU GPL v3 ˋˋˋxˋˋˋ");
  });
  it("英文版：固定说明换成英文，许可证原文和段落一样", () => {
    const { bom } = build();
    const texts: Record<string, string> = { "a@1.0.0": "MIT License" };
    const zh = notices(bom, (n, v) => texts[`${n}@${v}`]);
    const en = notices(bom, (n, v) => texts[`${n}@${v}`], "en");
    expect(en).toContain("# Third-party licenses (facesec-web abc1234)");
    expect(en).toContain("3 production dependencies, generated from the SBOM.");
    expect(en).toContain("## @x/scoped@4.0.0 — Apache-2.0\n\n(No license file in the package; License text: https://spdx.org/licenses/Apache-2.0.html)");
    expect(en).toContain("## a@1.0.0 — MIT\n\n```\nMIT License\n```");
    // 英文版里没有中文
    expect(/[\u4e00-\u9fff]/.test(en)).toBe(false);
    // 两个版本的章节一样多、一样的顺序
    const heads = (x: string) => x.split("\n").filter((l) => l.startsWith("## ")).map((l) => l.split(" — ")[0]);
    expect(heads(en)).toEqual(heads(zh));
  });
});
