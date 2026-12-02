#!/usr/bin/env node
/**
 * 依赖漏洞检查（T9，ISSUE-20261202-1018）。CI 的 deps job 调用：
 *   pnpm audit --json  →  高危、严重的让检查失败；中、低只报告。
 * 暂时修不了的写进 .github/audit-ignore.json：[{ "id": "GHSA-xxxx-xxxx-xxxx", "reason": "为什么现在不修", "until": "2027-01-31" }]
 * 过了 until 的条目不再生效（检查会失败，提醒重新评估）。每条都要有原因和到期日。
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, existsSync } from 'node:fs';

const IGNORE_FILE = '.github/audit-ignore.json';
const BLOCKING = new Set(['high', 'critical']);
const today = new Date().toISOString().slice(0, 10);

let ignores = [];
if (existsSync(IGNORE_FILE)) {
  ignores = JSON.parse(readFileSync(IGNORE_FILE, 'utf8'));
  for (const i of ignores) {
    if (!i.id || !i.reason || !/^\d{4}-\d{2}-\d{2}$/.test(i.until ?? '')) {
      console.error(`::error::${IGNORE_FILE} 的条目要有 id、reason、until（YYYY-MM-DD）：${JSON.stringify(i)}`);
      process.exit(1);
    }
  }
}

let raw;
try {
  raw = execFileSync('pnpm', ['audit', '--json'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
} catch (e) {
  // 有漏洞时 pnpm audit 以非 0 退出，输出照样在 stdout
  raw = e.stdout;
  if (!raw) {
    console.error('::error::pnpm audit 没有输出（网络或注册表问题）');
    console.error(e.stderr || e.message);
    process.exit(1);
  }
}
const report = JSON.parse(raw);
const advisories = Object.values(report.advisories ?? {});

const rows = advisories.map((a) => {
  const ghsa = a.github_advisory_id ?? String(a.id);
  const ig = ignores.find((i) => i.id === ghsa || i.id === String(a.id));
  const ignored = ig && ig.until >= today;
  return {
    severity: a.severity,
    module: a.module_name,
    ghsa,
    title: a.title,
    paths: (a.findings ?? []).flatMap((f) => f.paths ?? []),
    versions: (a.findings ?? []).map((f) => f.version).join(','),
    patched: a.patched_versions,
    url: a.url,
    status: !BLOCKING.has(a.severity) ? '只报告' : ignored ? `忽略到 ${ig.until}：${ig.reason}` : ig ? `忽略已过期（${ig.until}）` : '要修',
  };
});

const order = { critical: 0, high: 1, moderate: 2, low: 3, info: 4 };
rows.sort((x, y) => (order[x.severity] ?? 9) - (order[y.severity] ?? 9));
console.log(`依赖漏洞：共 ${rows.length} 条（${Object.entries(report.metadata?.vulnerabilities ?? {}).map(([k, v]) => `${k} ${v}`).join('、')}）`);
for (const r of rows) {
  console.log(`- [${r.severity}] ${r.module}@${r.versions} ${r.ghsa} ${r.title} → ${r.status}  ${r.url}`);
  console.log(`    修复版本：${r.patched ?? '无'}；依赖路径：${r.paths.slice(0, 3).join(' | ')}${r.paths.length > 3 ? ` 等 ${r.paths.length} 条` : ''}`);
}
const failing = rows.filter((r) => r.status === '要修' || r.status.startsWith('忽略已过期'));
for (const r of failing) console.log(`::error title=依赖漏洞 ${r.severity}::${r.module} ${r.ghsa} ${r.title}`);
const unused = ignores.filter((i) => !rows.some((r) => r.ghsa === i.id));
for (const i of unused) console.log(`::warning::${IGNORE_FILE} 里的 ${i.id} 已经用不上了，可以删掉`);
if (failing.length) {
  console.log(`\n${failing.length} 条高危或严重：升级依赖（pnpm up、pnpm.overrides），修不了的写进 ${IGNORE_FILE}（原因 + 到期日）。`);
  process.exit(1);
}
console.log('没有要修的高危、严重漏洞。');
