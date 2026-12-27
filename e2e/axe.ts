import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import type { Page } from "@playwright/test";

// axe-core（开源，MPL-2.0，只在测试里用、不进页面包）：查 WCAG 2.2 A/AA 和常见做法
const AXE = readFileSync(createRequire(import.meta.url).resolve("axe-core/axe.min.js"), "utf8");

type Violation = { id: string; impact: string | null; help: string; nodes: { target: string[] }[] };

/** 当前页面上 axe 查出来的问题，一条一行「规则 · 严重度 · 哪里」；没有＝空数组 */
export async function axe(page: Page, opts: { exclude?: string[] } = {}): Promise<string[]> {
  await page.evaluate(AXE);
  const violations = await page.evaluate(async (exclude) => {
    const w = window as unknown as { axe: { run: (ctx: unknown, o: unknown) => Promise<{ violations: Violation[] }> } };
    const r = await w.axe.run(
      { include: [["body"]], exclude: exclude.map((s) => [s]) },
      { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"] } },
    );
    return r.violations;
  }, opts.exclude ?? []);
  return violations.flatMap((v) => v.nodes.map((n) => `${v.id} · ${v.impact ?? "?"} · ${n.target.join(" ")} · ${v.help}`));
}
