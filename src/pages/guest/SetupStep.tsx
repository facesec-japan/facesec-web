import { useState, type FormEvent } from "react";
import { Field } from "../../components/Field";
import { ErrorNotice } from "../../components/Notice";
import { SimpleMarkdown } from "../../components/SimpleMarkdown";
import { run, type ApiClient, type Schemas } from "../../lib/api";
import { formatLocalDate } from "../../lib/dates";
import { useI18n } from "../../i18n";
import { PrivacyNote } from "./PrivacyNote";
import { ReservationSummary } from "./ReservationSummary";

type Reservation = Schemas["GuestReservation"];

const MAX_GUESTS = 20;

/** 代表者：确认入住人数、同意住客登记的同意书 */
export function SetupStep({
  client,
  portal,
  reservation,
  onDone,
  onConsentOutdated,
}: {
  client: ApiClient;
  portal: Schemas["PropertyPortal"];
  reservation: Reservation;
  onDone: (r: Reservation) => void;
  /** 页面上的同意书不是现行版本（PATCH 回 CONSENT_REQUIRED）：重新取门户 */
  onConsentOutdated: () => void;
}) {
  const { t, tError, lang, tag } = useI18n();
  const min = Math.max(1, reservation.guests.length);
  const [count, setCount] = useState(() => Math.max(min, reservation.guestCount ?? 1));
  const consent = portal.consent;
  const consentNeeded = reservation.consentRequired === true;
  const [agreed, setAgreed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (consentNeeded && !agreed) {
      setError("CONSENT_REQUIRED");
      return;
    }
    setBusy(true);
    setError(null);
    const r = await run<Reservation>(
      client.PATCH("/public/guest/reservation", {
        body: { guestCount: count, language: lang, ...(consentNeeded && consent ? { consentVersion: consent.version } : {}) },
      }),
    );
    setBusy(false);
    if (r.ok) onDone(r.data);
    else if (r.code === "CONSENT_REQUIRED") {
      // 同意书在页面打开期间更新了：取新版本，请代表者重新同意
      setAgreed(false);
      setError("CONSENT_UPDATED");
      onConsentOutdated();
    } else setError(r.code);
  }

  return (
    <section className="card">
      <h2>{t("guest.setup.title")}</h2>
      <ReservationSummary reservation={reservation} timeZone={portal.property.timeZone} />
      <form onSubmit={submit}>
        <Field label={t("guest.setup.guestCount")} hint={t("guest.setup.guestCount.hint")}>
          {(p) => (
            <select {...p} name="guestCount" value={count} onChange={(e) => setCount(Number(e.target.value))}>
              {Array.from({ length: MAX_GUESTS - min + 1 }, (_, i) => min + i).map((n) => (
                <option key={n} value={n}>
                  {t("guest.setup.guestCount.option", { n })}
                </option>
              ))}
            </select>
          )}
        </Field>

        <PrivacyNote />

        {consentNeeded ? (
          consent ? (
            <div className="consent">
              <h3>{consent.title}</h3>
              <p className="muted">{t("guest.setup.consent.effective", { date: formatLocalDate(consent.effectiveDate, tag) })}</p>
              <div className="consent-body" tabIndex={0}>
                <SimpleMarkdown className="prose" text={consent.bodyMarkdown} />
              </div>
              <label className="check">
                <input type="checkbox" name="agree" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
                <span>{t("guest.setup.consent.agree")}</span>
              </label>
            </div>
          ) : (
            <ErrorNotice>{t("guest.setup.consent.missing")}</ErrorNotice>
          )
        ) : null}

        {error ? <ErrorNotice>{error === "CONSENT_UPDATED" ? t("guest.setup.consent.updated") : tError(error)}</ErrorNotice> : null}
        <button className="primary" type="submit" disabled={busy || (consentNeeded && (!consent || !agreed))}>
          {busy ? t("common.sending") : t("guest.setup.submit")}
        </button>
      </form>
    </section>
  );
}
