import { Route, Routes } from "react-router";
import { BrandFrame } from "./components/BrandFrame";
import { ErrorNotice } from "./components/Notice";
import { useI18n } from "./i18n";
import { GuestApp } from "./pages/guest/GuestApp";
import { HostEntryPage } from "./pages/host-entry/HostEntryPage";

export function App() {
  return (
    <Routes>
      {/* 住客的房间链接：/p/{物件短 ID}?room={房间码} */}
      <Route path="/p/:property" element={<GuestApp />} />
      {/* 房东“录入预约”链接：/host-entry/{令牌} */}
      <Route path="/host-entry/:token" element={<HostEntryPage />} />
      <Route path="*" element={<NotFound />} />
    </Routes>
  );
}

function NotFound() {
  const { t } = useI18n();
  return (
    <BrandFrame>
      <ErrorNotice>{t("common.notFound")}</ErrorNotice>
    </BrandFrame>
  );
}
