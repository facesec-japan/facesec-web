import { lazy, Suspense, type ReactNode } from "react";
import { Route, Routes } from "react-router";
import { BrandFrame } from "./components/BrandFrame";
import { ErrorNotice, Skeleton } from "./components/Notice";
import { useI18n } from "./i18n";
import { GuestApp } from "./pages/guest/GuestApp";
import { debugEnabled } from "./pages/guest/capture/debugFlag";
import { TenantHome, TenantHomeRoute } from "./pages/portal/TenantHome";
import { useSite } from "./pages/portal/site";

// 住客不会打开的页（房东录入预约、第三方许可）按需加载，不占住客页首屏的 JS（上限 150 KB）
const HostEntryPage = lazy(() => import("./pages/host-entry/HostEntryPage").then((m) => ({ default: m.HostEntryPage })));
const LicensesPage = lazy(() => import("./pages/licenses/LicensesPage").then((m) => ({ default: m.LicensesPage })));
// 证件拍照测试页：只在 ?capdebug=1（debugEnabled）时有；不连平台、不上传。prod 构建关死（VITE_CAPDEBUG=off）
const CaptureTestPage =
  import.meta.env.VITE_CAPDEBUG === "off" ? null : lazy(() => import("./pages/capture-test/CaptureTestPage").then((m) => ({ default: m.CaptureTestPage })));

export function App() {
  return (
    <Routes>
      {/* 住客的房间链接：/p/{物件短 ID}?room={房间码} */}
      <Route path="/p/:property" element={<GuestApp />} />
      {/* 房东“录入预约”链接：/host-entry/{令牌} */}
      <Route path="/host-entry/:token" element={<Later><HostEntryPage /></Later>} />
      {/* 房东首页（平台公开面）：/t/{租户} */}
      <Route path="/t/:tenant" element={<TenantHomeRoute />} />
      {/* 首页：房东自己的域名上是房东首页；平台公开面的首页 T20 设计好再做 */}
      {/* 第三方许可（T20 P5） */}
      <Route path="/licenses" element={<Later><LicensesPage /></Later>} />
      {/* 证件拍照测试（多人测自动拍照，ISSUE-20261222-1619）：/capture-test?capdebug=1 */}
      <Route path="/capture-test" element={CaptureTestPage && debugEnabled() ? <Later><CaptureTestPage /></Later> : <NotFound />} />
      <Route path="/" element={<SiteHome />} />
      <Route path="*" element={<NotFound />} />
    </Routes>
  );
}

function Later({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  return (
    <Suspense fallback={<BrandFrame><Skeleton label={t("common.loading")} /></BrandFrame>}>
      {children}
    </Suspense>
  );
}

/** "/"：按 GET /public/site 判断这个网址属于谁（域9），页面里不自己看主机名 */
function SiteHome() {
  const { t } = useI18n();
  const site = useSite();
  if (!site)
    return (
      <BrandFrame>
        <Skeleton label={t("common.loading")} />
      </BrandFrame>
    );
  if (site.kind === "tenant" && site.tenant) return <TenantHome slug={site.tenant.slug} />;
  return <NotFound />;
}

function NotFound() {
  const { t } = useI18n();
  return (
    <BrandFrame>
      <ErrorNotice>{t("common.notFound")}</ErrorNotice>
    </BrandFrame>
  );
}
