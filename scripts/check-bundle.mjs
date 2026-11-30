// 构建体积检查（CI 在 pnpm build 之后跑）：首屏的 JS（index.html 直接引用的）gzip 后不超过上限，
// 且活体组件（TensorFlow、Rekognition 流式客户端、Amplify UI）不在首屏里，只在按需加载的分块里。
import { readFileSync, readdirSync } from "node:fs";
import { gzipSync } from "node:zlib";

const LIMIT_KB = 150;
const dist = new URL("../dist/", import.meta.url);
const html = readFileSync(new URL("index.html", dist), "utf8");
const entry = [...html.matchAll(/<script[^>]+src="\/([^"]+\.js)"/g)].map((m) => m[1]);
const preload = [...html.matchAll(/<link[^>]+rel="modulepreload"[^>]+href="\/([^"]+\.js)"/g)].map((m) => m[1]);
const first = [...new Set([...entry, ...preload])];
if (!first.length) throw new Error("index.html 里没找到入口 JS");

let total = 0;
const problems = [];
for (const f of first) {
  const buf = readFileSync(new URL(f, dist));
  total += gzipSync(buf).length;
  const text = buf.toString("utf8");
  for (const marker of ["FaceLivenessDetector", "tfjs-backend-wasm", "rekognitionstreaming", "StartFaceLivenessSession"]) {
    if (text.includes(marker)) problems.push(`首屏 ${f} 里有 ${marker}（活体组件应该按需加载）`);
  }
}
const kb = Math.round(total / 1024);
if (kb > LIMIT_KB) problems.push(`首屏 JS gzip 后 ${kb} KB，超过 ${LIMIT_KB} KB`);

const chunks = readdirSync(new URL("assets/", dist)).filter((f) => f.endsWith(".js"));
const lazy = chunks.filter((f) => readFileSync(new URL(`assets/${f}`, dist), "utf8").includes("FaceLivenessDetector"));
if (!lazy.length) problems.push("没找到活体组件的分块");

if (problems.length) {
  console.error(problems.join("\n"));
  process.exit(1);
}
const lazyKb = Math.round(lazy.reduce((n, f) => n + gzipSync(readFileSync(new URL(`assets/${f}`, dist))).length, 0) / 1024);
console.log(`bundle ok: 首屏 ${first.length} 个文件 gzip ${kb} KB（上限 ${LIMIT_KB}）；活体分块 gzip ${lazyKb} KB，按需加载`);
