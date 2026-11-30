// 由 spec/errors.public.yaml 生成 src/generated/errors.ts：每个错误码的 ja / zh / en 默认文案和参数名。
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import YAML from "yaml";

const here = dirname(fileURLToPath(import.meta.url));
const src = YAML.parse(readFileSync(join(here, "../spec/errors.public.yaml"), "utf8"));
const table = {};
for (const [code, v] of Object.entries(src)) table[code] = { http: v.http, params: v.params, ja: v.ja, zh: v.zh, en: v.en };
mkdirSync(join(here, "../src/generated"), { recursive: true });
writeFileSync(
  join(here, "../src/generated/errors.ts"),
  "// 生成文件，不要手改（scripts/gen-errors.mjs）。\n" +
    "export const ERROR_MESSAGES = " + JSON.stringify(table, null, 2) + " as const;\n" +
    "export type ErrorCode = keyof typeof ERROR_MESSAGES;\n",
);
