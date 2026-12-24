import { useEffect, useState } from "react";
import { makeClient, run, type Schemas } from "../../lib/api";

export type PublicSite = Schemas["PublicSite"];

/** 拿不到（404：服务端 1 月第一周才实现、或别的错）就当平台公开面，照路径走（域9 规矩、契约 1.36.0） */
const PLATFORM: PublicSite = { kind: "platform", homePath: "/", managementLoginUrl: "" };

let cached: Promise<PublicSite> | null = null;

/** 这个网址属于谁（GET /public/site）。一页只问一次；页面里不自己判断主机名 */
export function loadSite(): Promise<PublicSite> {
  cached ??= run<PublicSite>(makeClient().GET("/public/site", {})).then((r) => (r.ok ? r.data : PLATFORM));
  return cached;
}

/** 测试用：换一个网址的情况 */
export function resetSiteCache() {
  cached = null;
}

/** null＝还在问 */
export function useSite(): PublicSite | null {
  const [site, setSite] = useState<PublicSite | null>(null);
  useEffect(() => {
    let alive = true;
    void loadSite().then((s) => {
      if (alive) setSite(s);
    });
    return () => {
      alive = false;
    };
  }, []);
  return site;
}

/** 房东首页的路径：房东自己的域名上是 homePath（"/"），平台公开面上是 /t/{slug} */
export function tenantHomePath(site: PublicSite | null, slug: string): string {
  return site?.kind === "tenant" && site.tenant?.slug === slug ? site.homePath : `/t/${encodeURIComponent(slug)}`;
}

/** 服务端给的物件门户地址是绝对地址；页面里只用路径，换了域名也对（域9 第 4 节） */
export function relativeHref(url: string): string {
  try {
    const u = new URL(url);
    return u.pathname + u.search;
  } catch {
    return url;
  }
}

/**
 * 从住客的完成页去房东首页时带上「回来的地址」（?back=），房东首页上出「← 登録に戻る」（ISSUE-20261224-0953）。
 * 只认本站的住客页路径（/p/…），别的一律不要（不做开放跳转）。
 */
export function safeBackPath(v: string | null): string | null {
  if (!v || !/^\/p\/[A-Za-z0-9_-]{1,64}(\?[A-Za-z0-9_=&%-]{0,200})?$/.test(v)) return null;
  return v;
}
export function withBack(path: string, back: string): string {
  return `${path}${path.includes("?") ? "&" : "?"}back=${encodeURIComponent(back)}`;
}
