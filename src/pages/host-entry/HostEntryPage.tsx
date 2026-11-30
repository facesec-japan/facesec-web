import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useParams } from "react-router";
import { BrandFrame } from "../../components/BrandFrame";
import { Field } from "../../components/Field";
import { ErrorNotice, InfoNotice, Loading } from "../../components/Notice";
import { makeClient, newIdempotencyKey, run, type Schemas } from "../../lib/api";
import { formatLocalDate, todayIn, addDays } from "../../lib/dates";
import { useI18n, type MessageKey } from "../../i18n";
import { toEntryBody, validateEntry, WHOLE, type EntryForm, type EntryProblem } from "./logic";

type Entry = { tenant: Schemas["TenantBrand"]; properties: { code: string; name: string; rooms: { areaId: string; code: string; name: string }[] }[] };
type HostReservation = Schemas["HostEntryReservation"];

const STATUS_KEY: Record<HostReservation["status"], MessageKey> = {
  CONFIRMED: "hostEntry.status.CONFIRMED",
  CANCELLED: "hostEntry.status.CANCELLED",
  CHECKED_IN: "hostEntry.status.CHECKED_IN",
  CHECKED_OUT: "hostEntry.status.CHECKED_OUT",
  NEEDS_HOST_CONFIRMATION: "hostEntry.status.NEEDS_HOST_CONFIRMATION",
};

// 录入页面只有日本的物件，日期默认按东京
const TZ = "Asia/Tokyo";

function emptyForm(e: Entry | null, keep?: Pick<EntryForm, "propertyCode" | "areaId">): EntryForm {
  const first = e?.properties[0];
  const propertyCode = keep?.propertyCode ?? (e?.properties.length === 1 ? first?.code ?? "" : "");
  const prop = e?.properties.find((p) => p.code === propertyCode);
  const areaId = keep?.areaId ?? (prop ? (prop.rooms.length === 0 ? WHOLE : prop.rooms.length === 1 ? prop.rooms[0]!.areaId : "") : "");
  const today = todayIn(TZ);
  return { propertyCode, areaId, checkInDate: today, checkOutDate: addDays(today, 1), phoneLast4: "", leadGuestName: "", guestCount: "" };
}

/** 房东“录入预约”页：令牌链接，不登录。给 Airbnb 以外的预约填日期 */
export function HostEntryPage() {
  const { token = "" } = useParams();
  const { t, tError, lang, tag } = useI18n();
  const client = useMemo(() => makeClient({ getLang: () => lang }), [lang]);

  const [entry, setEntry] = useState<{ kind: "loading" } | { kind: "error"; code: string } | { kind: "ok"; entry: Entry }>({ kind: "loading" });
  const [list, setList] = useState<HostReservation[] | null>(null);
  const [form, setForm] = useState<EntryForm>(() => emptyForm(null));
  const [problems, setProblems] = useState<EntryProblem[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<HostReservation | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState<string | null>(null);
  const lastAttempt = useRef<{ key: string; body: string } | null>(null);
  const formReady = useRef(false);

  const fetchList = useCallback(
    () => run<{ items: HostReservation[] }>(client.GET("/public/host-entry/{token}/reservations", { params: { path: { token } } })),
    [client, token],
  );
  const loadList = useCallback(
    () =>
      fetchList().then((r) => {
        if (r.ok) setList(r.data.items);
      }),
    [fetchList],
  );

  useEffect(() => {
    let alive = true;
    void run<Entry>(client.GET("/public/host-entry/{token}", { params: { path: { token } } })).then((r) => {
      if (!alive) return;
      if (r.ok) {
        setEntry({ kind: "ok", entry: r.data });
        // 只在第一次取到时填默认值；切换语言时重新取，不清掉已经填的内容
        if (!formReady.current) {
          formReady.current = true;
          setForm(emptyForm(r.data));
        }
      } else setEntry({ kind: "error", code: r.code });
    });
    void fetchList().then((r) => {
      if (alive && r.ok) setList(r.data.items);
    });
    return () => {
      alive = false;
    };
  }, [client, token, fetchList]);

  if (entry.kind === "loading") {
    return (
      <BrandFrame>
        <Loading label={t("common.loading")} />
      </BrandFrame>
    );
  }
  if (entry.kind === "error") {
    return (
      <BrandFrame>
        <ErrorNotice>{entry.code === "NOT_FOUND" ? t("hostEntry.invalidLink") : tError(entry.code)}</ErrorNotice>
      </BrandFrame>
    );
  }

  const e = entry.entry;
  const prop = e.properties.find((p) => p.code === form.propertyCode);
  const set = <K extends keyof EntryForm>(k: K, v: EntryForm[K]) => {
    setForm((f) => ({ ...f, [k]: v }));
    // 改了哪项就先收起哪项的错误提示
    const related: EntryProblem[] =
      k === "phoneLast4" ? ["phoneLast4", "identity"] : k === "leadGuestName" ? ["identity"] : k === "checkInDate" ? ["checkInDate", "checkOutDate"] : [k as EntryProblem];
    setProblems((ps) => ps.filter((p) => !related.includes(p)));
  };
  const bad = (p: EntryProblem) => problems.includes(p);

  async function submit(ev: FormEvent) {
    ev.preventDefault();
    const pr = validateEntry(form);
    setProblems(pr);
    setCreated(null);
    if (pr.length) return;
    const body = toEntryBody(form);
    const json = JSON.stringify(body);
    // 同样的内容重试用同一个幂等键（房东手机上重复点提交只录一次）；内容变了就换新键
    const key = lastAttempt.current?.body === json ? lastAttempt.current.key : newIdempotencyKey();
    lastAttempt.current = { key, body: json };
    setBusy(true);
    setError(null);
    const post = () =>
      run<HostReservation>(
        client.POST("/public/host-entry/{token}/reservations", { params: { path: { token }, header: { "Idempotency-Key": key } }, body }),
      );
    let r = await post();
    // 第一次的请求还在处理：1 秒后用同一个键再试（契约 IdempotencyKey）
    for (let i = 0; i < 3 && !r.ok && r.code === "IDEMPOTENCY_IN_PROGRESS"; i++) {
      await new Promise((res) => setTimeout(res, 1000));
      r = await post();
    }
    setBusy(false);
    if (r.ok) {
      lastAttempt.current = null;
      setCreated(r.data);
      setForm((f) => emptyForm(e, { propertyCode: f.propertyCode, areaId: f.areaId }));
      void loadList();
    } else setError(r.code);
  }

  async function cancel(id: string) {
    setConfirmCancel(null);
    setError(null);
    const r = await run<HostReservation>(
      client.POST("/public/host-entry/{token}/reservations/{reservationId}/cancel", {
        params: { path: { token, reservationId: id }, header: { "Idempotency-Key": newIdempotencyKey() } },
      }),
    );
    if (r.ok) void loadList();
    else setError(r.code === "INVALID_STATUS_TRANSITION" ? "HOST_ENTRY_CANNOT_CANCEL" : r.code);
  }

  const roomName = (r: HostReservation) => r.areaName ?? t("hostEntry.wholeBuilding");
  const propName = (code: string) => e.properties.find((p) => p.code === code)?.name ?? code;

  return (
    <BrandFrame brand={e.tenant}>
      <section className="card">
        <h1 className="title">{t("hostEntry.title")}</h1>
        <p className="muted">{t("hostEntry.lead")}</p>
        <form onSubmit={submit} noValidate>
          {e.properties.length > 1 ? (
            <Field label={t("hostEntry.property")} error={bad("propertyCode") ? t("hostEntry.required") : null}>
              {(p) => (
                <select {...p} name="propertyCode" value={form.propertyCode} onChange={(ev) => {
                    setForm(emptyForm(e, { propertyCode: ev.target.value, areaId: "" }));
                    setProblems((ps) => ps.filter((x) => x !== "propertyCode" && x !== "areaId"));
                  }}
                >
                  <option value="">{t("hostEntry.choose")}</option>
                  {e.properties.map((x) => (
                    <option key={x.code} value={x.code}>
                      {x.name}
                    </option>
                  ))}
                </select>
              )}
            </Field>
          ) : (
            <p className="property-name">{e.properties[0]?.name}</p>
          )}

          {prop && prop.rooms.length > 0 ? (
            <Field label={t("hostEntry.room")} error={bad("areaId") ? t("hostEntry.required") : null}>
              {(p) => (
                <select {...p} name="areaId" value={form.areaId} onChange={(ev) => set("areaId", ev.target.value)}>
                  <option value="">{t("hostEntry.choose")}</option>
                  {prop.rooms.map((r) => (
                    <option key={r.areaId} value={r.areaId}>
                      {r.name} ({r.code})
                    </option>
                  ))}
                  <option value={WHOLE}>{t("hostEntry.wholeBuilding")}</option>
                </select>
              )}
            </Field>
          ) : null}

          <div className="two">
            <Field label={t("hostEntry.checkIn")} error={bad("checkInDate") ? t("hostEntry.required") : null}>
              {(p) => <input {...p} type="date" name="checkInDate" value={form.checkInDate} onChange={(ev) => set("checkInDate", ev.target.value)} />}
            </Field>
            <Field label={t("hostEntry.checkOut")} error={bad("checkOutDate") ? t("hostEntry.checkOut.invalid") : null}>
              {(p) => <input {...p} type="date" name="checkOutDate" value={form.checkOutDate} onChange={(ev) => set("checkOutDate", ev.target.value)} />}
            </Field>
          </div>

          <Field
            label={t("hostEntry.phoneLast4")}
            error={bad("phoneLast4") ? t("guest.match.phoneLast4.invalid") : bad("identity") ? t("hostEntry.identity.required") : null}
          >
            {(p) => (
              <input {...p} name="phoneLast4" inputMode="numeric" maxLength={4} autoComplete="off" value={form.phoneLast4} onChange={(ev) => set("phoneLast4", ev.target.value)} />
            )}
          </Field>
          <Field label={t("hostEntry.leadGuestName")} hint={t("hostEntry.identity.hint")} error={bad("identity") ? t("hostEntry.identity.required") : null}>
            {(p) => <input {...p} name="leadGuestName" maxLength={60} autoComplete="off" value={form.leadGuestName} onChange={(ev) => set("leadGuestName", ev.target.value)} />}
          </Field>
          <Field label={t("hostEntry.guestCount")} error={bad("guestCount") ? t("guest.fields.invalid") : null}>
            {(p) => (
              <input {...p} name="guestCount" type="number" inputMode="numeric" min={1} max={50} value={form.guestCount} onChange={(ev) => set("guestCount", ev.target.value)} />
            )}
          </Field>

          {error ? <ErrorNotice>{tError(error)}</ErrorNotice> : null}
          {created ? (
            <InfoNotice>
              <strong>{t("hostEntry.created")}</strong>
              <br />
              {propName(created.propertyCode)} · {roomName(created)} · {formatLocalDate(created.checkInDate, tag)} – {formatLocalDate(created.checkOutDate, tag)}
              <br />
              {t("hostEntry.created.receipt")}
            </InfoNotice>
          ) : null}
          <button className="primary" type="submit" disabled={busy}>
            {busy ? t("common.sending") : t("hostEntry.submit")}
          </button>
        </form>
      </section>

      <section className="card">
        <h2>{t("hostEntry.list.title")}</h2>
        {list === null ? (
          <Loading label={t("common.loading")} />
        ) : list.length === 0 ? (
          <p className="muted">{t("hostEntry.list.empty")}</p>
        ) : (
          <ul className="entry-list">
            {list.map((r) => (
              <li key={r.id} className={r.status === "CANCELLED" ? "cancelled" : ""}>
                <div>
                  <strong>
                    {formatLocalDate(r.checkInDate, tag)} – {formatLocalDate(r.checkOutDate, tag)}
                  </strong>
                  <div className="muted small">
                    {propName(r.propertyCode)} · {roomName(r)}
                    {r.phoneLast4 ? ` · ****${r.phoneLast4}` : ""}
                    {r.leadGuestName ? ` · ${r.leadGuestName}` : ""}
                    {r.guestCount ? ` · ${t("guest.setup.guestCount.option", { n: r.guestCount })}` : ""}
                  </div>
                </div>
                <div className="entry-actions">
                  <span className="badge">{t(STATUS_KEY[r.status])}</span>
                  {r.status === "CONFIRMED" ? (
                    confirmCancel === r.id ? (
                      <span className="row">
                        <button className="danger small" type="button" onClick={() => void cancel(r.id)}>
                          {t("hostEntry.cancel.yes")}
                        </button>
                        <button className="link small" type="button" onClick={() => setConfirmCancel(null)}>
                          {t("common.cancel")}
                        </button>
                      </span>
                    ) : (
                      <button className="link small" type="button" onClick={() => setConfirmCancel(r.id)}>
                        {t("hostEntry.cancel")}
                      </button>
                    )
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
      <p className="muted small center">{t("hostEntry.keepPrivate")}</p>
    </BrandFrame>
  );
}
