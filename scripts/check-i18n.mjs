// 多语言检查（CI 跑）：日语为基准，英语、中文的 key 必须一样、不能为空、{参数} 一致；代码里用到的 key 必须存在。
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const dir = new URL("../src/i18n/", import.meta.url);
const load = (l) => JSON.parse(readFileSync(new URL(`${l}.json`, dir), "utf8"));
const base = load("ja");
const problems = [];
const params = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(",");

for (const l of ["en", "zh"]) {
  const d = load(l);
  for (const k of Object.keys(base)) {
    if (!(k in d)) problems.push(`${l}: 缺 ${k}`);
    else if (!String(d[k]).trim()) problems.push(`${l}: ${k} 是空的`);
    else if (params(d[k]) !== params(base[k])) problems.push(`${l}: ${k} 的参数和日语不一致`);
  }
  for (const k of Object.keys(d)) if (!(k in base)) problems.push(`${l}: 多出 ${k}（日语没有）`);
}
for (const [k, v] of Object.entries(base)) if (!String(v).trim()) problems.push(`ja: ${k} 是空的`);

// 活体组件（Amplify）的文案：三种语言 key 一样、不能为空
const lv = (l) => JSON.parse(readFileSync(new URL(`liveness/${l}.json`, dir), "utf8"));
const lvBase = lv("ja");
for (const l of ["en", "zh"]) {
  const d = lv(l);
  for (const k of Object.keys(lvBase)) if (!String(d[k] ?? "").trim()) problems.push(`liveness/${l}: 缺 ${k}`);
  for (const k of Object.keys(d)) if (!(k in lvBase)) problems.push(`liveness/${l}: 多出 ${k}`);
}

function walk(p, out = []) {
  for (const f of readdirSync(p)) {
    const q = join(p, f);
    if (statSync(q).isDirectory()) walk(q, out);
    else if (/\.(ts|tsx)$/.test(f) && !/\.test\./.test(f)) out.push(q);
  }
  return out;
}
const src = new URL("../src/", import.meta.url).pathname;
const used = new Set();
for (const f of walk(src)) {
  for (const m of readFileSync(f, "utf8").matchAll(/"((?:common|guest|hostEntry|error)\.[A-Za-z0-9_.]+)"/g)) used.add(m[1]);
}
for (const k of used) if (!(k in base)) problems.push(`代码用到但日语没有：${k}`);

if (problems.length) {
  console.error(problems.join("\n"));
  process.exit(1);
}
console.log(`i18n ok: ${Object.keys(base).length} keys × 3 languages, ${used.size} referenced in code`);
