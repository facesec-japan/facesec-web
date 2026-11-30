import { Fragment, type ReactNode } from "react";

/**
 * 只认很少几种写法的 Markdown（标题、段落、列表、粗体、http(s) 链接、换行），全部按纯文本渲染成 React 元素：
 * 租户编辑的同意书、房屋规则里写了 HTML 也不会被执行。
 */
export function SimpleMarkdown({ text, className }: { text: string; className?: string }) {
  return <div className={className}>{parseBlocks(text)}</div>;
}

type Block = { kind: "h"; level: number; text: string } | { kind: "ul" | "ol"; items: string[] } | { kind: "p"; text: string };

export function toBlocks(src: string): Block[] {
  const lines = src.replace(/\r\n?/g, "\n").split("\n");
  const blocks: Block[] = [];
  let para: string[] = [];
  let list: { kind: "ul" | "ol"; items: string[] } | null = null;
  const flush = () => {
    if (para.length) blocks.push({ kind: "p", text: para.join("\n") });
    para = [];
    if (list) blocks.push(list);
    list = null;
  };
  for (const raw of lines) {
    const line = raw.trimEnd();
    const h = /^(#{1,3})\s+(.*)$/.exec(line);
    const ul = /^\s*[-*]\s+(.*)$/.exec(line);
    const ol = /^\s*\d+[.)]\s+(.*)$/.exec(line);
    if (!line.trim()) {
      flush();
    } else if (h) {
      flush();
      blocks.push({ kind: "h", level: h[1]!.length, text: h[2]! });
    } else if (ul || ol) {
      const kind = ul ? "ul" : "ol";
      if (para.length) {
        blocks.push({ kind: "p", text: para.join("\n") });
        para = [];
      }
      if (!list || list.kind !== kind) {
        if (list) blocks.push(list);
        list = { kind, items: [] };
      }
      list.items.push((ul ?? ol)![1]!);
    } else {
      if (list) {
        blocks.push(list);
        list = null;
      }
      para.push(line);
    }
  }
  flush();
  return blocks;
}

function parseBlocks(src: string): ReactNode[] {
  return toBlocks(src).map((b, i) => {
    if (b.kind === "h") {
      const Tag = (["h3", "h4", "h5"] as const)[b.level - 1] ?? "h5";
      return <Tag key={i}>{inline(b.text)}</Tag>;
    }
    if ("items" in b) {
      const Tag = b.kind;
      return (
        <Tag key={i}>
          {b.items.map((it, j) => (
            <li key={j}>{inline(it)}</li>
          ))}
        </Tag>
      );
    }
    return (
      <p key={i}>
        {b.text.split("\n").map((l, j, arr) => (
          <Fragment key={j}>
            {inline(l)}
            {j < arr.length - 1 ? <br /> : null}
          </Fragment>
        ))}
      </p>
    );
  });
}

const INLINE = /\*\*([^*]+)\*\*|\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g;

function inline(text: string): ReactNode[] {
  const out: ReactNode[] = [];
  let last = 0;
  let k = 0;
  for (const m of text.matchAll(INLINE)) {
    if (m.index > last) out.push(text.slice(last, m.index));
    if (m[1] !== undefined) out.push(<strong key={k++}>{m[1]}</strong>);
    else
      out.push(
        <a key={k++} href={m[3]} target="_blank" rel="noopener noreferrer">
          {m[2]}
        </a>,
      );
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}
