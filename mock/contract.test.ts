// @vitest-environment node
// 模拟服务器 = 契约：按 1.8.0 的公开规格逐个校验模拟服务器的响应（状态码要在规格里声明，正文要符合 schema）。
// 这样页面对着模拟服务器开发，接 T4 的真接口时不会因为模拟数据的形状不对而出问题。
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import YAML from "yaml";
// @ts-expect-error 纯 JS 模块
import { createMockServer, HOST_ENTRY_TOKEN } from "./server.mjs";

type Json = Record<string, unknown>;
const spec = YAML.parse(readFileSync(new URL("../packages/sdk/spec/public.openapi.yaml", import.meta.url), "utf8")) as Json;
const ajv = new Ajv2020({ strict: false, allErrors: true });
addFormats(ajv);
ajv.addSchema(spec, "spec");

function responseSchema(path: string, method: string, status: number): { declared: boolean; ref?: string } {
  const op = ((spec.paths as Json)[path] as Json | undefined)?.[method] as Json | undefined;
  if (!op) throw new Error(`no operation ${method} ${path}`);
  let r = (op.responses as Json)[String(status)] as Json | undefined;
  if (!r) return { declared: false };
  if (typeof r.$ref === "string") r = ((spec.components as Json).responses as Json)[r.$ref.split("/").pop()!] as Json;
  const content = (r.content as Json | undefined)?.["application/json"] as Json | undefined;
  if (!content) return { declared: true };
  const sch = content.schema as Json;
  return { declared: true, ref: typeof sch.$ref === "string" ? `spec${sch.$ref}` : undefined };
}

/** RFC 6238（SHA-1、30 秒、6 位），只给测试用 */
function totp(b32: string, t: number): string {
  const alpha = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = "";
  for (const c of b32.replace(/=+$/, "").toUpperCase()) bits += alpha.indexOf(c).toString(2).padStart(5, "0");
  const key = Buffer.from((bits.match(/.{8}/g) ?? []).map((b) => parseInt(b, 2)));
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(Math.floor(t / 30_000)));
  const h = createHmac("sha1", key).update(msg).digest();
  const o = h[h.length - 1]! & 0xf;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}

let base = "";
let server: ReturnType<typeof createMockServer>;
beforeAll(async () => {
  server = createMockServer();
  await new Promise<void>((res) => server.listen(0, res));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  await fetch(`${base}/__reset`, { method: "POST" });
});
afterAll(() => server.close());

/** 调一次模拟服务器并按规格校验。specPath 是规格里的路径模板 */
async function call(method: string, specPath: string, url: string, opts: { body?: unknown; token?: string; headers?: Record<string, string> } = {}) {
  const res = await fetch(`${base}/v1${url}`, {
    method: method.toUpperCase(),
    headers: {
      "Content-Type": "application/json",
      "Accept-Language": "ja",
      ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}),
      ...opts.headers,
    },
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
  });
  const text = await res.text();
  const json = text ? JSON.parse(text) : undefined;
  const { declared, ref } = responseSchema(specPath, method, res.status);
  // 400 VALIDATION_FAILED 和 401 是通用错误，规格里每个接口都有
  expect(declared, `${method} ${specPath} → ${res.status} 规格里没有声明`).toBe(true);
  if (ref) {
    const validate = ajv.getSchema(ref)!;
    const ok = validate(json);
    expect(ok, `${method} ${specPath} → ${res.status}: ${ajv.errorsText(validate.errors)}`).toBe(true);
  }
  return { status: res.status, json };
}

const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tokyo", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());

describe("模拟服务器符合契约 1.8.0", () => {
  it("物件门户", async () => {
    const r = await call("get", "/public/p/{property}", "/public/p/demo");
    expect(r.status).toBe(200);
    expect((await call("get", "/public/p/{property}", "/public/p/nope")).status).toBe(404);
  });

  it("按房间对预约：唯一、要确认码、找不到、锁定、限流", async () => {
    const m = (body: unknown) => call("post", "/public/p/{property}/match", "/public/p/demo/match", { body });
    expect((await m({ checkInDate: today, phoneLast4: "1234", room: "101" })).status).toBe(200);
    const multi = await m({ checkInDate: today, phoneLast4: "5678", room: "102" });
    expect(multi.json.error.code).toBe("GUEST_MATCH_NEEDS_CODE");
    expect((await m({ checkInDate: today, phoneLast4: "5678", room: "102", confirmationCode: "HMCCC33333" })).status).toBe(200);
    expect((await m({ checkInDate: today, phoneLast4: "1111", room: "101" })).json.error.code).toBe("GUEST_MATCH_NOT_FOUND");
    expect((await m({ checkInDate: today, phoneLast4: "0000", room: "101" })).json.error.code).toBe("GUEST_LINK_LOCKED");
    expect((await m({ checkInDate: today, phoneLast4: "9999" })).status).toBe(429);
    expect((await m({ checkInDate: today, leadGuestName: "sample　taro", room: "101" })).status).toBe(200);
    expect((await m({ checkInDate: today, phoneLast4: "4321" })).status).toBe(200);
  });

  it("住客登记全流程", async () => {
    // 人数按预约（CR-1247）：房东那边定 2 位
    await fetch(`${base}/__guest-count`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ phoneLast4: "1234", count: 2 }) });
    const tok = (await call("post", "/public/p/{property}/match", "/public/p/demo/match", { body: { checkInDate: today, phoneLast4: "1234", room: "101" } })).json.token as string;
    const g = (method: string, specPath: string, url: string, body?: unknown) => call(method, specPath, url, { token: tok, body });
    const res0 = await g("get", "/public/guest/reservation", "/public/guest/reservation");
    expect(res0.json.consentRequired).toBe(true);
    expect((await g("post", "/public/guest/guests", "/public/guest/guests", { isPrimary: true, residesInJapan: false })).json.error.code).toBe("CONSENT_REQUIRED");
    // 1.41.0（CR-1247）：guestCount 已 deprecated，送了也忽略
    const setup = await g("patch", "/public/guest/reservation", "/public/guest/reservation", { guestCount: 5, language: "en", consentVersion: "2026-11-30" });
    expect(setup.json.guestCount).toBe(2);
    // 1.42.0（CR-1702，T4 #500）：这个会话还没有本人，第一位不能代勾
    const sf = await g("post", "/public/guest/guests", "/public/guest/guests", { residesInJapan: false, consentByProxy: true });
    expect(sf.status).toBe(400);
    expect(sf.json.error.fields).toEqual([{ path: "consentByProxy", code: "self_first" }]);

    // 外国住客：护照
    const p = (await g("post", "/public/guest/guests", "/public/guest/guests", { isPrimary: true, residesInJapan: false, terminalLanguage: "en" })).json;
    const doc = (await g("post", "/public/guest/guests/{guestId}/documents", `/public/guest/guests/${p.id}/documents`, { docType: "PASSPORT", contentType: "image/jpeg" })).json;
    const notYet = await g("post", "/public/guest/documents/{documentId}/analyze", `/public/guest/documents/${doc.documentId}/analyze`);
    expect(notYet.json.error.code).toBe("DOCUMENT_NOT_UPLOADED");
    const put = await fetch(doc.upload.url.replace(/^https?:\/\/[^/]+/, base), { method: "PUT", headers: doc.upload.headers, body: new Uint8Array([0xff, 0xd8, 0xff]) });
    expect(put.status).toBe(200);
    const an = (await g("post", "/public/guest/documents/{documentId}/analyze", `/public/guest/documents/${doc.documentId}/analyze`)).json;
    expect(an.issues).toEqual([]);
    const saved = await g("put", "/public/guest/guests/{guestId}", `/public/guest/guests/${p.id}`, { ...an.fields, terminalLanguage: "en" });
    expect(saved.status).toBe(200);
    const sess = (await g("post", "/public/guest/guests/{guestId}/liveness", `/public/guest/guests/${p.id}/liveness`)).json;
    const done = await g("post", "/public/guest/guests/{guestId}/liveness/{sessionId}/complete", `/public/guest/guests/${p.id}/liveness/${sess.sessionId}/complete`);
    expect(done.json.result).toBe("PASS");
    // 刷脸同意（G8b，1.41.0）：同意、旧版本 422、撤回（幂等）
    const fc = await g("put", "/public/guest/guests/{guestId}/face-consent", `/public/guest/guests/${p.id}/face-consent`, { consent: true, version: "1.0" });
    expect(fc.json.faceConsent.withdrawnAt).toBeNull();
    expect((await g("put", "/public/guest/guests/{guestId}/face-consent", `/public/guest/guests/${p.id}/face-consent`, { consent: true, version: "0.9" })).json.error.code).toBe("CONSENT_REQUIRED");
    const wd = await g("put", "/public/guest/guests/{guestId}/face-consent", `/public/guest/guests/${p.id}/face-consent`, { consent: false });
    expect(wd.json.faceConsent.withdrawnAt).not.toBeNull();
    expect((await g("put", "/public/guest/guests/{guestId}/face-consent", `/public/guest/guests/${p.id}/face-consent`, { consent: false })).status).toBe(200);

    // 日本居住者：在留卡读不出 → 手填；住址必填
    // 1.42.0（CR-1702）：这个会话已经有本人 → 第二位要 consentByProxy（G4），没送 422 {byProxy: true}
    const np = (await g("post", "/public/guest/guests", "/public/guest/guests", { residesInJapan: true })).json;
    expect(np.error.code).toBe("CONSENT_REQUIRED");
    expect(np.error.params.byProxy).toBe(true);
    const j = (await g("post", "/public/guest/guests", "/public/guest/guests", { residesInJapan: true, consentByProxy: true })).json;
    const d2 = (await g("post", "/public/guest/guests/{guestId}/documents", `/public/guest/guests/${j.id}/documents`, { docType: "RESIDENCE_CARD", contentType: "image/jpeg" })).json;
    await fetch(d2.upload.url.replace(/^https?:\/\/[^/]+/, base), { method: "PUT", headers: d2.upload.headers, body: new Uint8Array([1]) });
    expect((await g("post", "/public/guest/documents/{documentId}/analyze", `/public/guest/documents/${d2.documentId}/analyze`)).json.error.code).toBe("DOCUMENT_UNREADABLE");
    const missing = await g("put", "/public/guest/guests/{guestId}", `/public/guest/guests/${j.id}`, { fullName: "SAMPLE", nationality: "VNM", birthDate: "1999-09-09", docType: "RESIDENCE_CARD", docNumber: "AB0000000CD" });
    expect(missing.json.error.code).toBe("VALIDATION_FAILED");
    expect((await g("post", "/public/guest/guests", "/public/guest/guests", { consentByProxy: true })).json.error.code).toBe("GUEST_LIMIT_REACHED");
    // 1.41.0（CR-1028）：从头再来——住址点错了也靠它改；登记完的不行
    const rs = await g("post", "/public/guest/guests/{guestId}/restart", `/public/guest/guests/${j.id}/restart`, { residesInJapan: false });
    expect(rs.json.residesInJapan).toBe(false);
    expect(rs.json.canContinue).toBe(true);
    expect((await g("post", "/public/guest/guests/{guestId}/restart", `/public/guest/guests/${p.id}/restart`, { residesInJapan: true })).json.error.code).toBe("INVALID_STATUS_TRANSITION");

    const end = await g("get", "/public/guest/reservation", "/public/guest/reservation");
    expect(end.json.guests).toHaveLength(2);
  });

  it("这个网址属于谁（1.36.0）和房东首页（TenantPortal）", async () => {
    expect((await call("get", "/public/site", "/public/site")).status).toBe(404);
    await fetch(`${base}/__site`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind: "tenant" }) });
    expect((await call("get", "/public/site", "/public/site")).json.kind).toBe("tenant");
    const portal = await call("get", "/public/t/{tenant}/portal", "/public/t/demo/portal");
    expect(portal.json.properties.length).toBeGreaterThan(0);
    expect((await call("get", "/public/t/{tenant}/portal", "/public/t/nobody/portal")).status).toBe(404);
    await fetch(`${base}/__reset`, { method: "POST" });
  });

  it("住客 OTP（1.34.0）：enroll、confirm、passcode 的形状；错码 422、没 enroll 409", async () => {
    await fetch(`${base}/__guest-otp`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ available: true }) });
    const tok = (await call("post", "/public/p/{property}/match", "/public/p/demo/match", { body: { checkInDate: today, phoneLast4: "1234", room: "101" } })).json.token as string;
    const g = (method: string, specPath: string, url: string, body?: unknown) => call(method, specPath, url, { token: tok, body });
    expect((await g("post", "/public/guest/reservation/otp/confirm", "/public/guest/reservation/otp/confirm", { code: "000000" })).json.error.code).toBe("OTP_NOT_STARTED");
    const uri = (await g("post", "/public/guest/reservation/otp/enroll", "/public/guest/reservation/otp/enroll")).json.otpauthUri as string;
    const secret = new URL(uri).searchParams.get("secret")!;
    const code = totp(secret, Date.now());
    const wrong = String((Number(code) + 500_000) % 1_000_000).padStart(6, "0");
    expect((await g("post", "/public/guest/reservation/otp/confirm", "/public/guest/reservation/otp/confirm", { code: wrong })).json.error.code).toBe("OTP_CODE_MISMATCH");
    const ok = await g("post", "/public/guest/reservation/otp/confirm", "/public/guest/reservation/otp/confirm", { code });
    expect(ok.json.doorMethod).toBe("OTP");
    const pc = await g("get", "/public/guest/reservation/passcode", "/public/guest/reservation/passcode");
    expect(pc.json.otp).toMatchObject({ available: true, enrolled: true, needsReenroll: false });
    expect((await g("post", "/public/guest/reservation/otp/enroll", "/public/guest/reservation/otp/enroll")).json.error.code).toBe("OTP_ALREADY_ENROLLED");
    await fetch(`${base}/__reset`, { method: "POST" });
  });

  it("令牌无效 → 401", async () => {
    const r = await call("get", "/public/guest/reservation", "/public/guest/reservation", { token: "nope" });
    expect(r.status).toBe(401);
  });

  it("房东录入链接：取物件、录入（幂等）、列表、取消、录入的预约住客能对上", async () => {
    const t = HOST_ENTRY_TOKEN as string;
    const e = await call("get", "/public/host-entry/{token}", `/public/host-entry/${t}`);
    expect(e.json.properties[0].rooms.length).toBeGreaterThan(0);
    const body = { propertyCode: "01", areaId: e.json.properties[0].rooms[1].areaId, checkInDate: today, checkOutDate: "2099-01-02", phoneLast4: "2468", guestCount: 2 };
    const c1 = await call("post", "/public/host-entry/{token}/reservations", `/public/host-entry/${t}/reservations`, { body, headers: { "Idempotency-Key": "key-0000001" } });
    expect(c1.status).toBe(201);
    const c2 = await call("post", "/public/host-entry/{token}/reservations", `/public/host-entry/${t}/reservations`, { body, headers: { "Idempotency-Key": "key-0000001" } });
    expect(c2.json.id).toBe(c1.json.id);
    const reused = await call("post", "/public/host-entry/{token}/reservations", `/public/host-entry/${t}/reservations`, { body: { ...body, phoneLast4: "1357" }, headers: { "Idempotency-Key": "key-0000001" } });
    expect(reused.json.error.code).toBe("IDEMPOTENCY_KEY_REUSED");
    const bad = await call("post", "/public/host-entry/{token}/reservations", `/public/host-entry/${t}/reservations`, { body: { ...body, checkOutDate: today }, headers: { "Idempotency-Key": "key-0000002" } });
    expect(bad.json.error.code).toBe("VALIDATION_FAILED");
    const list = await call("get", "/public/host-entry/{token}/reservations", `/public/host-entry/${t}/reservations`);
    expect(list.json.items.map((x: { id: string }) => x.id)).toContain(c1.json.id);
    const match = await call("post", "/public/p/{property}/match", "/public/p/demo/match", { body: { checkInDate: today, phoneLast4: "2468", room: "102" } });
    expect(match.status).toBe(200);
    const c3 = await call("post", "/public/host-entry/{token}/reservations", `/public/host-entry/${t}/reservations`, { body: { ...body, phoneLast4: "8642" }, headers: { "Idempotency-Key": "key-0000003" } });
    const cancel = await call("post", "/public/host-entry/{token}/reservations/{reservationId}/cancel", `/public/host-entry/${t}/reservations/${c3.json.id}/cancel`);
    expect(cancel.json.status).toBe("CANCELLED");
    expect((await call("get", "/public/host-entry/{token}", "/public/host-entry/wrong-token-000000000000")).status).toBe(404);
  });
});
