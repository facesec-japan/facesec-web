/**
 * SBOM（软件物料清单，CycloneDX 1.5 JSON）——安全总览 v0.1 第 6 节第 3 条（T10、T9），JC-STAR ★1／★3 都会看。
 * 和 facesec-platform 的 tests/security/src/sbom.ts 同一份逻辑（两个库不共用代码，改一边记得改另一边）；这边多一个第三方许可清单（notices）：
 * 住客页的打包文件发到住客的浏览器里，算「分发」，生产依赖的许可证要随着给（T11 12/23 23:17）。
 * 输入是 `pnpm list -r --depth Infinity --json` 的结果（全部依赖、和只看生产依赖的各一份），不加任何新依赖。
 * 每个第三方包一条 component（purl、许可证；生产依赖 scope=required，只在开发、测试用的 scope=excluded），每个包的直接依赖记进 dependencies。
 * 工作区自己的包（link:）算 application，不算第三方。
 */
import { randomUUID } from "node:crypto";

/** pnpm list --json 的一个节点（只用到的字段） */
export interface PnpmNode {
  name?: string;
  version?: string;
  from?: string;
  path?: string;
  private?: boolean;
  dependencies?: Record<string, PnpmNode>;
  devDependencies?: Record<string, PnpmNode>;
  optionalDependencies?: Record<string, PnpmNode>;
}

export interface CdxComponent {
  type: "library" | "application";
  "bom-ref": string;
  name: string;
  version: string;
  purl?: string;
  scope: "required" | "excluded";
  licenses?: ({ expression: string } | { license: { name: string } })[];
  properties?: { name: string; value: string }[];
}

export interface Bom {
  bomFormat: "CycloneDX";
  specVersion: "1.5";
  serialNumber: string;
  version: 1;
  metadata: { timestamp: string; tools: { components: { type: "application"; name: string }[] }; component: { type: "application"; name: string; version: string; "bom-ref": string } };
  components: CdxComponent[];
  dependencies: { ref: string; dependsOn: string[] }[];
}

/** pkg:npm/%40scope/name@version（purl 规范：@ 要编码） */
export function purl(name: string, version: string): string {
  const n = name.startsWith("@") ? `%40${name.slice(1)}` : name;
  return `pkg:npm/${n}@${encodeURIComponent(version)}`;
}

/** 工作区内部的包：版本是 link:、file:、workspace: */
export function isWorkspace(version: string | undefined): boolean {
  return !version || /^(link|file|workspace):/.test(version);
}

/** 像 SPDX 表达式：许可证 ID 用 AND、OR、WITH（大写）连起来，可以带括号；「MIT and ISC」「SEE LICENSE IN …」不算 */
export function isSpdxExpression(v: string): boolean {
  if (/^SEE LICEN[CS]E/i.test(v)) return false;
  const toks = v.replace(/[()]/g, " ").split(/\s+/).filter(Boolean);
  if (!toks.length) return false;
  return toks.every((t, n) => (n % 2 === 1 ? /^(AND|OR|WITH)$/.test(t) : /^[A-Za-z0-9.+-]+$/.test(t) && !/^(and|or|with)$/i.test(t))) && toks.length % 2 === 1;
}

/** package.json 的 license 字段 → CycloneDX（像 SPDX 表达式的用 expression，否则当名字） */
export function toLicenses(raw: unknown): CdxComponent["licenses"] {
  const vals: string[] = [];
  if (typeof raw === "string") vals.push(raw);
  else if (raw && typeof raw === "object" && "type" in raw && typeof (raw as { type: unknown }).type === "string") vals.push((raw as { type: string }).type);
  else if (Array.isArray(raw)) for (const x of raw) if (x && typeof x === "object" && typeof x.type === "string") vals.push(x.type);
  const clean = vals.map((v) => v.trim()).filter(Boolean);
  if (!clean.length) return undefined;
  if (clean.length === 1 && isSpdxExpression(clean[0]!)) return [{ expression: clean[0]! }];
  return clean.map((name) => ({ license: { name } }));
}

export interface BuildInput {
  all: PnpmNode[];
  prod: PnpmNode[];
  /** 读某个包的 license 字段（按 pnpm list 给的 path）；读不到回 undefined */
  readLicense?: (path: string) => unknown;
  /** 这个包装在本机没有（别的平台的可选包：pnpm 列出来但没下载） */
  isInstalled?: (path: string) => boolean;
  name: string;
  version: string;
  now?: Date;
  uuid?: string;
}

export interface BuildResult {
  bom: Bom;
  stats: { components: number; prod: number; dev: number; notInstalled: number; noLicense: string[]; copyleftProd: string[] };
}

const COPYLEFT = /\b(A?GPL|LGPL|MPL|EPL|EUPL|CDDL|SSPL|OSL)\b/i;

export function buildBom(i: BuildInput): BuildResult {
  const key = (n: string, v: string) => `${n}@${v}`;
  const prodKeys = new Set<string>();
  const walkKeys = (node: PnpmNode, into: Set<string>) => {
    for (const [n, c] of Object.entries({ ...node.dependencies, ...node.optionalDependencies })) {
      if (isWorkspace(c.version)) continue;
      const k = key(n, c.version!);
      if (into.has(k)) continue;
      into.add(k);
      walkKeys(c, into);
    }
  };
  for (const root of i.prod) walkKeys(root, prodKeys);

  const comps = new Map<string, CdxComponent>();
  const deps = new Map<string, Set<string>>();
  const ref = (n: string, v: string) => (isWorkspace(v) ? `workspace:${n}` : purl(n, v));
  const visit = (n: string, node: PnpmNode) => {
    const v = node.version ?? "";
    const r = ref(n, v);
    const edges = deps.get(r) ?? new Set<string>();
    deps.set(r, edges);
    const kids = { ...node.dependencies, ...node.optionalDependencies, ...node.devDependencies };
    for (const [cn, c] of Object.entries(kids)) {
      const cv = c.version ?? "";
      const cr = ref(cn, cv);
      edges.add(cr);
      if (isWorkspace(cv)) continue; // 工作区包作为根单独处理
      if (!comps.has(cr)) {
        comps.set(cr, {
          type: "library",
          "bom-ref": cr,
          name: cn,
          version: cv,
          purl: cr,
          scope: prodKeys.has(key(cn, cv)) ? "required" : "excluded",
          licenses: c.path && i.readLicense ? toLicenses(i.readLicense(c.path)) : undefined,
          ...(c.path && i.isInstalled && !i.isInstalled(c.path) ? { properties: [{ name: "facesec:installed", value: "false" }] } : {}),
        });
        visit(cn, c);
      } else if (!deps.has(cr)) visit(cn, c);
    }
  };
  for (const root of i.all) {
    const n = root.name ?? "(root)";
    const r = `workspace:${n}`;
    comps.set(r, { type: "application", "bom-ref": r, name: n, version: root.version ?? "0.0.0", scope: "required" });
    visit(n, { ...root, version: "link:." });
  }
  // 去掉空的 licenses 字段，排好序（同一份锁文件每次生成一样）
  const top = `workspace:${i.name}`;
  // bom-ref 全文唯一：顶层那个只放 metadata.component，不再进 components
  const components: CdxComponent[] = [...comps.values()]
    .filter((c) => c["bom-ref"] !== top)
    // 没有许可证的不写 licenses 字段（undefined 在 JSON 里不出现）
    .map((c): CdxComponent => (c.licenses ? c : { ...c, licenses: undefined }))
    .sort((a, b) => a["bom-ref"].localeCompare(b["bom-ref"]));
  const dependencies = [...deps.entries()]
    .filter(([r]) => comps.has(r) || r === top)
    .map(([r, s]) => ({ ref: r, dependsOn: [...s].filter((x) => comps.has(x)).sort() }))
    .sort((a, b) => a.ref.localeCompare(b.ref));
  const libs = components.filter((c) => c.type === "library");
  const notHere = (c: CdxComponent) => (c.properties ?? []).some((p) => p.name === "facesec:installed" && p.value === "false");
  const licText = (c: CdxComponent) => (c.licenses ?? []).map((l) => ("expression" in l ? l.expression : l.license.name)).join(" ");
  const bom: Bom = {
    bomFormat: "CycloneDX",
    specVersion: "1.5",
    serialNumber: `urn:uuid:${i.uuid ?? randomUUID()}`,
    version: 1,
    metadata: {
      timestamp: (i.now ?? new Date()).toISOString(),
      tools: { components: [{ type: "application", name: "facesec tests/security sbom (T10)" }] },
      component: { type: "application", name: i.name, version: i.version, "bom-ref": top },
    },
    components,
    dependencies,
  };
  return {
    bom,
    stats: {
      components: libs.length,
      prod: libs.filter((c) => c.scope === "required").length,
      dev: libs.filter((c) => c.scope === "excluded").length,
      notInstalled: libs.filter(notHere).length,
      noLicense: libs.filter((c) => !c.licenses && !notHere(c)).map((c) => `${c.name}@${c.version}`),
      copyleftProd: libs.filter((c) => c.scope === "required" && COPYLEFT.test(licText(c))).map((c) => `${c.name}@${c.version}（${licText(c)}）`),
    },
  };
}

/** 第三方许可清单的固定说明：中文给内部核对，英文给页面（许可证原文本来是英文；T7 12/24 09:37） */
export type NoticeLang = "zh" | "en";
const NOTICE_TEXT: Record<NoticeLang, { title: (name: string, version: string) => string; count: (n: number) => string; noText: string; textAt: string; unstated: string; sep: string }> = {
  zh: {
    title: (n, v) => `# 第三方许可（${n} ${v}）`,
    count: (n) => `生产依赖 ${n} 个，从 SBOM 生成（scripts/sbom/sbom-cli.ts）。`,
    noText: "包里没有许可证文件",
    textAt: "许可证原文：",
    unstated: "（没写）",
    sep: "；",
  },
  en: {
    title: (n, v) => `# Third-party licenses (${n} ${v})`,
    count: (n) => `${n} production dependencies, generated from the SBOM.`,
    noText: "No license file in the package",
    textAt: "License text: ",
    unstated: "(not stated)",
    sep: "; ",
  },
};

/** 第三方许可清单（Markdown）：生产依赖（本机装了的），每个一节：名字、版本、许可证、许可证原文（包里没有原文的，附 SPDX 的原文地址） */
export function notices(bom: Bom, readLicenseText: (name: string, version: string) => string | undefined, lang: NoticeLang = "zh"): string {
  const T = NOTICE_TEXT[lang];
  const libs = bom.components.filter(
    (c) => c.type === "library" && c.scope === "required" && !(c.properties ?? []).some((p) => p.name === "facesec:installed" && p.value === "false"),
  );
  const lic = (c: CdxComponent) => (c.licenses ?? []).map((l) => ("expression" in l ? l.expression : l.license.name)).join(" ") || T.unstated;
  const out = [T.title(bom.metadata.component.name, bom.metadata.component.version), "", T.count(libs.length), ""];
  for (const c of libs) {
    const text = readLicenseText(c.name, c.version)?.trim();
    // 包里没带许可证文件、但写了标准 SPDX 许可证的：附上 SPDX 的原文地址
    const ids = (c.licenses ?? []).flatMap((l) => ("expression" in l ? l.expression.replace(/[()]/g, " ").split(/\s+/).filter((t) => t && !/^(AND|OR|WITH)$/.test(t)) : []));
    const spdx = ids.length ? `${T.sep}${T.textAt}${ids.map((id) => `https://spdx.org/licenses/${id}.html`).join(lang === "zh" ? "、" : ", ")}` : "";
    const none = lang === "zh" ? `（${T.noText}${spdx}）` : `(${T.noText}${spdx})`;
    out.push(`## ${c.name}@${c.version} — ${lic(c)}`, "", text ? "```\n" + text.replace(/```/g, "ˋˋˋ") + "\n```" : none, "");
  }
  return out.join("\n");
}
