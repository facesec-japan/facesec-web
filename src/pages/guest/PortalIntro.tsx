import { SimpleMarkdown } from "../../components/SimpleMarkdown";
import { InfoNotice } from "../../components/Notice";
import { formatLocalTime } from "../../lib/dates";
import { useI18n } from "../../i18n";
import type { Schemas } from "../../lib/api";
import { PropertyPhotos, PropertyVideo } from "./PropertyMedia";

/** 物件专属链接打开的第一页：相册、房东品牌、物件介绍、介绍视频、房屋规则、入住退房时刻 */
export function PortalIntro({ portal, room }: { portal: Schemas["PropertyPortal"]; room: string | undefined }) {
  const { t } = useI18n();
  const p = portal.property;
  return (
    <section className="card intro">
      <PropertyPhotos property={p} />
      <h1 className="title">{p.name}</h1>
      {room ? <p className="room-badge">{t("guest.portal.room", { room })}</p> : null}
      {portal.tenant.welcome ? <p className="welcome">{portal.tenant.welcome}</p> : null}
      <dl className="facts">
        <div>
          <dt>{t("guest.portal.checkIn")}</dt>
          <dd>{formatLocalTime(p.checkInTime)}</dd>
        </div>
        <div>
          <dt>{t("guest.portal.checkOut")}</dt>
          <dd>{formatLocalTime(p.checkOutTime)}</dd>
        </div>
      </dl>
      {p.introduction ? <SimpleMarkdown className="prose" text={p.introduction} /> : null}
      <PropertyVideo property={p} />
      {p.hasNoiseMonitor ? <InfoNotice>{t("guest.portal.noiseMonitor")}</InfoNotice> : null}
      {p.houseRules ? (
        <details className="more">
          <summary>{t("guest.portal.houseRules")}</summary>
          <SimpleMarkdown className="prose" text={p.houseRules} />
        </details>
      ) : null}
      {portal.tenant.legalInfo ? (
        <details className="more">
          <summary>{t("guest.portal.operator")}</summary>
          <SimpleMarkdown className="prose" text={portal.tenant.legalInfo} />
        </details>
      ) : null}
      <p className="lead">{t("guest.portal.lead")}</p>
    </section>
  );
}
