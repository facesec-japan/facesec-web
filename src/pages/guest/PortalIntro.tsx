import { Link } from "react-router";
import { SimpleMarkdown } from "../../components/SimpleMarkdown";
import { InfoNotice } from "../../components/Notice";
import { formatLocalTime } from "../../lib/dates";
import { useI18n } from "../../i18n";
import type { Schemas } from "../../lib/api";
import { PropertyPhotos, PropertyVideo } from "./PropertyMedia";

/** 物件专属链接打开的第一页：相册、房东品牌、物件介绍、介绍视频、房屋规则、入住退房时刻 */
/** below=true：放在「ご予約の確認」下面（带 room= 或 t= 时），物件名用 h2（每屏一个 h1） */
export function PortalIntro({
  portal,
  room,
  below = false,
  onMediaExpired,
}: {
  portal: Schemas["PropertyPortal"];
  room: string | undefined;
  below?: boolean;
  /** 相册、视频的签名地址过期了（读不出来）：再取一次门户 */
  onMediaExpired?: () => void;
}) {
  const { t } = useI18n();
  const p = portal.property;
  return (
    <section className="card intro">
      <PropertyPhotos property={p} onExpired={onMediaExpired} />
      {below ? <h2 className="title">{p.name}</h2> : <h1 className="title">{p.name}</h1>}
      {room ? <p className="room-badge">{t("guest.portal.room", { room })}</p> : null}
      {portal.tenant.welcome ? <p className="welcome">{portal.tenant.welcome}</p> : null}
      <dl className="facts">
        {/* 1.41.0（法2）：届出／許可番号，按种类写名目 */}
        {p.permit ? (
          <div data-testid="permit">
            <dt>{t(`portal.permit.${p.permit.kind}`)}</dt>
            <dd>{p.permit.number}</dd>
          </div>
        ) : null}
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
      <PropertyVideo property={p} onExpired={onMediaExpired} below={below} />
      {/* 「ご到着前に、宿泊される全員の…」：放在房规上面，不像是运营者信息的一部分（T20 验收） */}
      <p className="lead">{t("guest.portal.lead")}</p>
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
      {/* 物件页最下面：第三方许可（T20 P5；登记的步骤里不放，所以 below 时不出） */}
      {below ? null : (
        <p className="licenses-link">
          <Link to="/licenses">{t("licenses.title")}</Link>
        </p>
      )}
    </section>
  );
}
