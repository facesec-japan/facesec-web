/**
 * 第三方许可清单（scripts/sbom 生成的 THIRD_PARTY_NOTICES.en.md，部署时放在 /third-party-licenses.txt）→ 页面用的结构。
 * 格式（T10 host-app #44 c83de48）：
 *   ## Packages
 *   - name@version — License — text [L1] (note) — notice [N1]
 *   ## License texts
 *   ### [L1] — …            然后一段 ``` 原文 ```
 *   ## Notices
 *   ### [N1] — …            然后一段 ``` NOTICE 原文 ```
 */
export interface NoticePackage {
  name: string;
  version: string;
  license: string;
  textId: string | null;
  noticeId: string | null;
  /** 包里没带原文等说明（英文，照清单原样） */
  note: string | null;
}

export interface Notices {
  packages: NoticePackage[];
  texts: Record<string, string>;
}

const PKG = /^- (.+)@([^@\s]+) — (.+?) — (.+)$/;

export function parseNotices(md: string): Notices | null {
  if (!md.startsWith("# Third-party licenses")) return null;
  const lines = md.split("\n");
  const packages: NoticePackage[] = [];
  const texts: Record<string, string> = {};
  let section = "";
  let current: string | null = null;
  let inCode = false;
  let buf: string[] = [];
  for (const line of lines) {
    if (inCode) {
      if (line === "```") {
        inCode = false;
        if (current) texts[current] = buf.join("\n");
        buf = [];
      } else buf.push(line);
      continue;
    }
    if (line.startsWith("## ")) {
      section = line.slice(3).trim();
      continue;
    }
    if (section === "Packages") {
      const m = PKG.exec(line);
      if (!m) continue;
      const [, name, version, license, rest] = m as unknown as [string, string, string, string, string];
      const text = /text \[(L\d+)\]/.exec(rest);
      const notice = /notice \[(N\d+)\]/.exec(rest);
      const note = /\(([^)]+)\)/.exec(rest)?.[1] ?? (text ? null : rest);
      packages.push({ name, version, license, textId: text?.[1] ?? null, noticeId: notice?.[1] ?? null, note });
      continue;
    }
    const h = /^### \[([LN]\d+)\]/.exec(line);
    if (h) {
      current = h[1]!;
      continue;
    }
    if (line === "```" && current) {
      inCode = true;
      buf = [];
    }
  }
  return { packages, texts };
}
