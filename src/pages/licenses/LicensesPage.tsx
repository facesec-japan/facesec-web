import { useEffect, useState } from "react";
import { BrandFrame } from "../../components/BrandFrame";
import { ErrorNotice, Skeleton } from "../../components/Notice";
import { useI18n } from "../../i18n";
import { parseNotices, type Notices } from "./notices";

/** 部署时放的清单（.github/workflows/deploy-dev.yml：scripts/sbom 生成的 THIRD_PARTY_NOTICES.en.md） */
export const NOTICES_PATH = "/third-party-licenses.txt";

type State = { kind: "loading" } | { kind: "error" } | { kind: "ok"; notices: Notices };

/**
 * 第三方许可页（T20 P5，`设计/住客登记_退回和重来_v0.1.md` 第 6 节）：住客页的打包文件发到浏览器里算分发，生产依赖的许可证要随着给（T11 12/23）。
 * 每个包一行（名字、版本、许可证），点开看原文；原文一律英文，照原样。同一份原文清单里只印一次，这里按包展开时才放进页面。
 */
export function LicensesPage() {
  const { t } = useI18n();
  const [state, setState] = useState<State>({ kind: "loading" });
  const [open, setOpen] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    void fetch(NOTICES_PATH, { cache: "no-cache" })
      .then((r) => (r.ok ? r.text() : ""))
      .catch(() => "")
      .then((md) => {
        if (!alive) return;
        const n = parseNotices(md);
        setState(n ? { kind: "ok", notices: n } : { kind: "error" });
      });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    document.title = t("licenses.title");
  }, [t]);

  return (
    <BrandFrame>
      <section className="card licenses" data-testid="licenses">
        <h1 className="screen-title">{t("licenses.title")}</h1>
        <p>{t("licenses.lead")}</p>
        {state.kind === "loading" ? <Skeleton label={t("common.loading")} /> : null}
        {state.kind === "error" ? <ErrorNotice>{t("licenses.unavailable")}</ErrorNotice> : null}
        {state.kind === "ok" ? (
          <ul className="license-list">
            {state.notices.packages.map((p) => {
              const id = `${p.name}@${p.version}`;
              const text = p.textId ? state.notices.texts[p.textId] : undefined;
              const notice = p.noticeId ? state.notices.texts[p.noticeId] : undefined;
              return (
                <li key={id}>
                  <details open={open === id} onToggle={(e) => setOpen((e.currentTarget as HTMLDetailsElement).open ? id : (o) => (o === id ? null : o))}>
                    <summary>
                      <span className="pkg" lang="en">
                        {p.name} <span className="muted">{p.version}</span>
                      </span>
                      <span className="lic" lang="en">
                        {p.license}
                      </span>
                    </summary>
                    {open === id ? (
                      <div lang="en">
                        {p.note ? <p className="muted small">{p.note}</p> : null}
                        {text ? <pre className="license-text">{text}</pre> : null}
                        {notice ? (
                          <>
                            <p className="small">NOTICE</p>
                            <pre className="license-text">{notice}</pre>
                          </>
                        ) : null}
                      </div>
                    ) : null}
                  </details>
                </li>
              );
            })}
          </ul>
        ) : null}
      </section>
    </BrandFrame>
  );
}
