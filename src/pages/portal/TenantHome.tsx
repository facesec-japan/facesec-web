import { useEffect, useMemo, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router";
import { BrandFrame } from "../../components/BrandFrame";
import { ErrorNotice, Skeleton } from "../../components/Notice";
import { SimpleMarkdown } from "../../components/SimpleMarkdown";
import { useI18n } from "../../i18n";
import { makeClient, run, type Schemas } from "../../lib/api";
import { relativeHref, safeBackPath, useSite } from "./site";

type Portal = Schemas["TenantPortal"];
type State = { kind: "loading" } | { kind: "ok"; portal: Portal } | { kind: "error"; code: string };

/** 平台公开面上的房东首页：/t/{tenant} */
export function TenantHomeRoute() {
  const { tenant = "" } = useParams();
  return <TenantHome slug={tenant} />;
}

/**
 * 房东首页（方案 v1.0 第 3.1 节；S23、C24）：事業者名、Logo、介绍、全部物件；底部运营者信息、「管理者ログイン」、Tech service by FaceSec。
 * 欢迎语（welcome）是说给有预约的住客的，这里不出，只出房东自己的介绍（T20 验收）。
 * 房东自己的域名上在 "/"，平台公开面上在 /t/{tenant}（域9）。链接都用路径，不写主机名。
 * 房东的隐私政策链接（法6）、特商法表记的字段等服务端定了再加。
 */
export function TenantHome({ slug }: { slug: string }) {
  const { t, tError, lang } = useI18n();
  const client = useMemo(() => makeClient({ getLang: () => lang }), [lang]);
  const site = useSite();
  const [state, setState] = useState<State>({ kind: "loading" });
  // 从住客完成页来的：能回到自己的登记
  const [search] = useSearchParams();
  const back = safeBackPath(search.get("back"));

  useEffect(() => {
    let alive = true;
    void run<Portal>(client.GET("/public/t/{tenant}/portal", { params: { path: { tenant: slug } } })).then((r) => {
      if (alive) setState(r.ok ? { kind: "ok", portal: r.data } : { kind: "error", code: r.code });
    });
    return () => {
      alive = false;
    };
  }, [client, slug]);

  useEffect(() => {
    if (state.kind === "ok") document.title = state.portal.tenant.name;
  }, [state]);

  if (state.kind === "loading")
    return (
      <BrandFrame>
        <Skeleton label={t("common.loading")} />
      </BrandFrame>
    );
  if (state.kind === "error")
    return (
      <BrandFrame>
        <ErrorNotice>{state.code === "NOT_FOUND" ? t("common.notFound") : tError(state.code)}</ErrorNotice>
      </BrandFrame>
    );

  const { tenant, properties } = state.portal;
  const entity = Object.values(state.portal.legalEntity ?? {}).filter((v): v is string => typeof v === "string" && v.trim() !== "");
  return (
    <BrandFrame brand={tenant}>
      <section className="tenant-home" data-testid="tenant-home">
        {back ? (
          <p className="back-step">
            <Link className="link" to={back}>
              ← {t("portal.backToRegistration")}
            </Link>
          </p>
        ) : null}
        <h1>{tenant.name}</h1>
        {tenant.description ? <SimpleMarkdown className="prose" text={tenant.description} /> : null}

        <h2>{t("portal.properties")}</h2>
        {properties.length === 0 ? (
          <p className="small">{t("portal.noProperties")}</p>
        ) : (
          <ul className="property-grid">
            {properties.map((p) => (
              <li key={p.code} className="property-card">
                <Link to={relativeHref(p.url)}>
                  {p.photoUrl ? (
                    <img src={p.photoUrl} alt="" loading="lazy" referrerPolicy="no-referrer" />
                  ) : (
                    <div className="property-noimg" aria-hidden="true">
                      <HouseIcon />
                    </div>
                  )}
                  <span className="property-name">{p.name}</span>
                </Link>
                {p.airbnbListingUrl ? (
                  <a className="small" href={p.airbnbListingUrl} target="_blank" rel="noopener noreferrer">
                    {t("portal.airbnb")}
                  </a>
                ) : null}
              </li>
            ))}
          </ul>
        )}

        {tenant.operator || entity.length > 0 || tenant.legalInfo ? (
          <section className="operator" data-testid="operator">
            <h2>{t("portal.operator")}</h2>
            {tenant.operator ? (
              // 1.41.0（法1）：每行写名目；个人房东不回地址
              <dl className="facts">
                {(
                  [
                    ["portal.operator.name", tenant.operator.name],
                    ["portal.operator.representative", tenant.operator.representative],
                    ["portal.operator.address", tenant.operator.address],
                    ["portal.operator.phone", tenant.operator.phone],
                    ["portal.operator.email", tenant.operator.email],
                  ] as const
                )
                  .filter(([, v]) => v)
                  .map(([k, v]) => (
                    <div key={k}>
                      <dt>{t(k)}</dt>
                      <dd>{v}</dd>
                    </div>
                  ))}
              </dl>
            ) : (
              entity.map((v, i) => <p key={i}>{v}</p>)
            )}
            {tenant.operator?.privacyPolicyUrl ? (
              <p>
                <a href={tenant.operator.privacyPolicyUrl} rel="noopener">
                  {t("portal.operator.privacy")}
                </a>
              </p>
            ) : null}
            {/* 有了结构化的运营者（1.41.0）就不再出旧的自由文字，免得同一件事写两遍、还可能对不上 */}
            {tenant.legalInfo && !tenant.operator ? <SimpleMarkdown className="prose" text={tenant.legalInfo} /> : null}
          </section>
        ) : null}

        {/* 「管理者ログイン」只在房东自己的域名上出（域4）。平台公开面上 dev 现在回的是运营后台的地址，房东点了也没用 */}
        {site?.kind === "tenant" && site.managementLoginUrl ? (
          <p className="management-login">
            <a className="small" href={site.managementLoginUrl} rel="noopener">
              {t("portal.managementLogin")}
            </a>
          </p>
        ) : null}
        {/* 第三方许可：放在最下面，不打扰（T20 P5） */}
        <p className="licenses-link">
          <Link to="/licenses">{t("licenses.title")}</Link>
        </p>
      </section>
    </BrandFrame>
  );
}

/** 没照片的物件：房子图标（Lucide「house」，ISC，线宽 2；设计规范第 4 节） */
function HouseIcon() {
  return (
    <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8" />
      <path d="M3 10a2 2 0 0 1 .709-1.528l7-5.999a2 2 0 0 1 2.582 0l7 5.999A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
    </svg>
  );
}
