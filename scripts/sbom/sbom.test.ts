// SBOM 和第三方许可清单（scripts/sbom/sbom.ts）：和 facesec-platform tests/security/test/sbom.test.ts 同一组向量，多 notices
import { describe, expect, it } from "vitest";
import { authorName, buildBom, isSpdxExpression, isWorkspace, mitText, notices, purl, toLicenses, type PkgTexts, type PnpmNode } from "./sbom.ts";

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
  // 生产依赖：a(MIT，有原文)、b(GPL，有原文、有 NOTICE)、@x/scoped(Apache，包里没原文)；再加两个专门的
  const APACHE = "Apache License\nVersion 2.0, January 2004\n...\nEND OF TERMS AND CONDITIONS";
  const prodExtra: PnpmNode = { name: "facesec-web", version: "0.0.0", dependencies: { a: a(), "@x/scoped": scoped, m: { version: "5.0.0", path: "/nm/m" }, z: { version: "6.0.0", path: "/nm/z" }, a2: { version: "1.0.1", path: "/nm/a2" } } };
  const LIC2: Record<string, unknown> = { ...LIC, "/nm/m": "MIT", "/nm/z": "WTFPL", "/nm/a2": "MIT" };
  const bom2 = () =>
    buildBom({ all: [prodExtra], prod: [prodExtra], readLicense: (p) => LIC2[p], isInstalled: () => true, name: "facesec-web", version: "abc1234", uuid: "00000000-0000-4000-8000-000000000000" }).bom;
  const TEXTS: Record<string, PkgTexts> = {
    "a@1.0.0": { license: "MIT License\r\n\r\nCopyright (c) A   \n" },
    "a2@1.0.1": { license: "MIT License\n\nCopyright (c) A" }, // 和 a 只差换行、行尾空格：算同一份
    "b@2.0.0": { license: "GNU GPL v3 ```x```", notice: "Copyright Example Corp." },
    "@x/scoped@4.0.0": { author: "Scoped Team" },
    "m@5.0.0": { author: "Mia" },
    "z@6.0.0": {},
  };
  const read = (n: string, v: string) => TEXTS[`${n}@${v}`];

  it("一样的原文只印一次，包列表指过去；NOTICE 单独一节", () => {
    const md = notices(bom2(), read, "zh", { apache: APACHE });
    expect(md).toContain("# 第三方许可（facesec-web abc1234）");
    expect(md).toContain("生产依赖 6 个");
    expect(md).toMatch(/- a@1\.0\.0 — MIT — 原文 \[L(\d)\]\n- a2@1\.0\.1 — MIT — 原文 \[L\1\]|- a2@1\.0\.1 — MIT — 原文 \[L(\d)\][\s\S]*- a@1\.0\.0 — MIT — 原文 \[L\2\]/);
    expect(md.match(/MIT License\nCopyright \(c\) A|MIT License\n\nCopyright \(c\) A/g)?.length).toBe(1);
    expect(md).toMatch(/- b@2\.0\.0 — GPL-3\.0-only — 原文 \[L\d\] — NOTICE \[N1\]/);
    expect(md).toContain("## NOTICE\n\n### [N1] — b@2.0.0\n\n```\nCopyright Example Corp.\n```");
    expect(md).toContain("GNU GPL v3 ˋˋˋxˋˋˋ");
  });

  it("包里没带原文：Apache 附标准原文、MIT 用作者补、别的写 SPDX 地址", () => {
    const md = notices(bom2(), read, "zh", { apache: APACHE });
    expect(md).toMatch(/- @x\/scoped@4\.0\.0 — Apache-2\.0 — 原文 \[L\d\]（包里没带原文，附标准原文）/);
    expect(md).toContain("```\nApache License\nVersion 2.0, January 2004\n...\nEND OF TERMS AND CONDITIONS\n```");
    expect(md).toMatch(/- m@5\.0\.0 — MIT — 原文 \[L\d\]（包里没带原文，用标准原文和 package\.json 的作者补）/);
    expect(md).toContain("MIT License\n\nCopyright (c) Mia\n\nPermission is hereby granted");
    expect(md).toContain("- z@6.0.0 — WTFPL — 包里没带原文，也没有标准原文可补；见 https://spdx.org/licenses/WTFPL.html");
    // 没给标准 Apache 原文时，Apache 那个也只能写地址
    expect(notices(bom2(), read, "zh")).toContain("- @x/scoped@4.0.0 — Apache-2.0 — 包里没带原文，也没有标准原文可补；见 https://spdx.org/licenses/Apache-2.0.html");
  });

  it("英文版：说明都是英文，包和原文、NOTICE 编号和中文版一样", () => {
    const zh = notices(bom2(), read, "zh", { apache: APACHE });
    const en = notices(bom2(), read, "en", { apache: APACHE });
    expect(en).toContain("# Third-party licenses (facesec-web abc1234)");
    expect(en).toContain("6 production dependencies, generated from the SBOM. Identical license texts are printed once.");
    expect(en).toMatch(/- m@5\.0\.0 — MIT — text \[L\d\] \(the package ships no license file; standard text with the author from package\.json\)/);
    expect(/[\u4e00-\u9fff]/.test(en)).toBe(false);
    const refs = (x: string) => (x.match(/\[[LN]\d+\]/g) ?? []).join(" ");
    expect(refs(en)).toBe(refs(zh));
  });

  it("作者：npm 写法去掉邮箱、网址；对象取 name", () => {
    expect(authorName("Amit Gupta (https://solothought.com)")).toBe("Amit Gupta");
    expect(authorName("Kazuhiko Arase <k@example.com> (https://x)")).toBe("Kazuhiko Arase");
    expect(authorName({ name: "Julian Gruber", email: "m@example.com" })).toBe("Julian Gruber");
    expect(authorName(undefined)).toBeUndefined();
    expect(authorName("  ")).toBeUndefined();
    expect(mitText("X")).toContain("Copyright (c) X");
  });
});
