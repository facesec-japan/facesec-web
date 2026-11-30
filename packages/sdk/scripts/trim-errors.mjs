// 从平台契约的 errors.yaml 里只取公开 API 用到的错误码，写成 spec/errors.public.yaml。
// 用法：node scripts/trim-errors.mjs <平台 packages/contracts/errors.yaml>
// 临时：@facesec/sdk 发到 npm 之前用（见 spec/SOURCE.md）。
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import YAML from "yaml";

const here = dirname(fileURLToPath(import.meta.url));
const src = process.argv[2];
if (!src) throw new Error("usage: trim-errors.mjs <errors.yaml>");
const all = YAML.parse(readFileSync(src, "utf8"));
const spec = readFileSync(join(here, "../spec/public.openapi.yaml"), "utf8");
const out = {};
for (const [code, v] of Object.entries(all)) {
  if (!new RegExp(`\\b${code}\\b`).test(spec)) continue;
  out[code] = { http: v.http, params: v.params ?? [], ja: v.ja, zh: v.zh, en: v.en };
}
const header =
  "# 生成文件，不要手改。来源：facesec-platform packages/contracts/errors.yaml（契约 1.1.0），只保留公开 API 用到的错误码。\n" +
  "# 重新生成：node packages/sdk/scripts/trim-errors.mjs <errors.yaml>\n";
writeFileSync(join(here, "../spec/errors.public.yaml"), header + YAML.stringify(out));
console.log(`kept ${Object.keys(out).length} of ${Object.keys(all).length} codes`);
