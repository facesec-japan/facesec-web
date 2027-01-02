// 住客页和房东录入页用的模拟服务器（契约 1.8.0 的 /public/p、/public/guest、/public/host-entry）。
// 有状态：对预约 → 人数和同意 → 添加住客 → 证件 → 字段 → 自拍，房东录入的预约住客也能对上。
// 数据全是假的（见 mock/README.md 的场景表）。照片的字节读完就丢，不存。
//   node mock/server.mjs           # http://localhost:4020/v1/...
import { createServer } from "node:http";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const MEDIA_DIR = join(dirname(fileURLToPath(import.meta.url)), "media");
const MEDIA = `http://localhost:${process.env.PORT ?? 4020}/mock-media`;
const MEDIA_PHOTOS = [
  { file: "photo-1.jpg", caption: { ja: "外観", en: "Exterior", zh: "外观" } },
  { file: "photo-2.jpg", caption: { ja: "リビング", en: "Living room", zh: "客厅" } },
  { file: "photo-3.jpg" },
];
import { randomUUID, createHash, createHmac, randomBytes } from "node:crypto";

const TZ = "Asia/Tokyo";
export const HOST_ENTRY_TOKEN = "demo-host-entry-token-0001";
// 刷脸同意书的版本（平台 GUEST_FACE_CONSENT_VERSION）
const FACE_CONSENT_VERSION = "1.0";
const PROPERTY = "demo";
const FIRST_CONSENT_VERSION = "2026-11-30";

function today(offset = 0) {
  const d = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  const [y, m, dd] = d.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, dd) + offset * 86_400_000).toISOString().slice(0, 10);
}

const ROOMS = {
  "101": { areaId: "11111111-1111-4111-8111-111111111101", code: "101", name: "101 号室" },
  "102": { areaId: "11111111-1111-4111-8111-111111111102", code: "102", name: "102 号室" },
};

const TEXT = {
  tenantDescription: { ja: "浅草・上野で一棟貸しの宿を運営しています（見本）。", en: "We run whole-house stays in Asakusa and Ueno (sample).", zh: "我们在浅草、上野经营整栋出租的民宿（示例）。" },
  welcome: { ja: "ようこそ。到着前にオンライン登録をお願いします。", en: "Welcome. Please register online before you arrive.", zh: "欢迎！请在到达前完成线上登记。" },
  intro: {
    ja: "浅草駅から徒歩 8 分の**デモ用**の物件です。\n\n- 2 部屋（101、102）\n- 入口とお部屋のドアに顔認証端末",
    en: "A **demo** property 8 minutes' walk from Asakusa Station.\n\n- 2 rooms (101, 102)\n- Face terminals at the entrance and room doors",
    zh: "距浅草站步行 8 分钟的**演示用**物件。\n\n- 2 个房间（101、102）\n- 入口和房门装有人脸终端",
  },
  rules: { ja: "- 22 時以降はお静かに\n- 室内禁煙", en: "- Quiet hours after 22:00\n- No smoking indoors", zh: "- 22 点以后请保持安静\n- 室内禁烟" },
  guide: {
    ja: "入口は建物の正面です。チェックイン後、お部屋の鍵は開いています。ゴミは玄関横の箱に分けて捨ててください。",
    en: "The entrance is at the front of the building. After check-in, your room is unlocked. Please sort rubbish into the boxes by the door.",
    zh: "入口在楼的正面。入住后房门是开着的。垃圾请分类放进门口旁边的箱子。",
  },
  consentTitle: { ja: "宿泊者登録に関する同意書（見本）", en: "Guest registration consent (sample)", zh: "住客登记同意书（样本）" },
  consentBody: {
    ja: "## 利用目的\n宿泊者名簿の作成と本人確認のために、本人確認書類と顔写真を利用します。\n\n## 保存\n- パスポートの写し: 3 年間\n- 日本の身分証の画像: 照合後に削除\n- 顔写真: 保存しません",
    en: "## Purpose\nWe use your ID document and face photo to create the guest register and verify your identity.\n\n## Retention\n- Passport copy: 3 years\n- Japanese ID images: deleted after the check\n- Face photo: not stored",
    zh: "## 目的\n为制作住宿名簿和确认本人身份，使用您的身份证件和人脸照片。\n\n## 保存\n- 护照复印件：3 年\n- 日本证件图像：比对后删除\n- 人脸照片：不保存",
  },
};

const pick = (o, lang) => o[lang] ?? o.ja;
const langOf = (req) => {
  const h = String(req.headers["accept-language"] ?? "ja").toLowerCase();
  return h.startsWith("zh") ? "zh" : h.startsWith("en") ? "en" : "ja";
};

function brand(lang) {
  return {
    slug: "demo",
    name: "DEMO STAY",
    logoUrl: null,
    template: "minimal",
    primaryColor: "#0f766e",
    textOnPrimaryColor: "#ffffff",
    welcome: pick(TEXT.welcome, lang),
    legalInfo: "DEMO STAY（見本）\n住宅宿泊事業 届出番号 M000000000（見本）",
    footer: "Tech service by FaceSec",
    // 1.41.0（法1）运营者
    operator: {
      name: "DEMO STAY 合同会社（見本）",
      entityType: "CORPORATION",
      representative: "見本 太郎",
      address: "東京都台東区浅草 0-0-0（見本）",
      phone: "03-0000-0000",
      email: "info@example.com",
      privacyPolicyUrl: null,
      complaintContact: null,
    },
  };
}

function newState() {
  const res = (o) => ({
    id: randomUUID(),
    property: PROPERTY,
    propertyCode: "01",
    guestCount: null,
    language: "ja",
    consentVersion: null,
    guests: [],
    status: "CONFIRMED",
    failedAttempts: 0,
    via: null,
    createdAt: new Date().toISOString(),
    leadGuestName: null,
    confirmationCode: null,
    phoneLast4: null,
    doorMethod: "FACE",
    ...o,
  });
  return {
    reservations: [
      // 人数按预约（CR-20261224-1247：住客页不能改）；测试要别的人数用 POST /__guest-count
      res({ room: "101", checkInDate: today(), checkOutDate: today(2), phoneLast4: "1234", leadGuestName: "SAMPLE TARO", confirmationCode: "HMAAA11111", guestCount: 1 }),
      res({ room: "102", checkInDate: today(), checkOutDate: today(1), phoneLast4: "5678", confirmationCode: "HMBBB22222", scenario: "retake", guestCount: 1 }),
      res({ room: "102", checkInDate: today(), checkOutDate: today(3), phoneLast4: "5678", confirmationCode: "HMCCC33333", guestCount: 1 }),
      res({ room: "101", checkInDate: today(), checkOutDate: today(1), phoneLast4: "0000", confirmationCode: "HMDDD44444", locked: true }),
      res({ room: null, propertyCode: "01", checkInDate: today(), checkOutDate: today(1), phoneLast4: "4321", confirmationCode: "HMEEE55555" }),
      // 已过退房：平台照样发令牌（到期时刻已过），页面要说“已过退房日期”
      res({ room: "101", checkInDate: today(-3), checkOutDate: today(-1), phoneLast4: "7777", confirmationCode: "HMFFF66666" }),
    ],
    tokens: new Map(), // token → reservationId
    documents: new Map(), // documentId → { guestId, docType, uploaded }
    sessions: new Map(), // liveness sessionId → guestId
    sessionConsent: new Map(), // 1.42.0（CR-1702）：同意书按会话记——住客令牌 → 同意过的版本
    idem: new Map(), // key → { hash, status, body }
    consentVersion: FIRST_CONSENT_VERSION, // 现行同意书版本（POST /__consent-version 可以改，测“同意书过期”）
    site: null, // GET /public/site：null＝404（平台公开面），"tenant"＝房东域名（POST /__site）
    passcodeDisplay: true, // 部署开关 GUEST_PASSCODE_DISPLAY（POST /__passcode-display 可以改；dev、staging 现在是关的）
    faceConsentRequired: false, // 开关 GUEST_FACE_CONSENT_REQUIRED（1.41.0；POST /__face-consent-required 可以改）：开着时登记完还有人没同意 → 改密码；没全员同意不能改回刷脸
    termsBlocked: false, // 运营者还没同意利用规约（1.41.0 发16）：住客对预约 409 TERMS_VERSION_MISMATCH → E9（POST /__terms-blocked）
    // 相册张数（样例图 3 张轮着用）、有没有视频、哪几张读不出来（POST /__media）；
    // expire：这几张（视频写 "video"）只有第一次取门户时给的地址过期（像预签名过了 1 小时），再取一次门户就好
    media: { photos: 3, video: true, broken: [], expire: [] },
    portalFetches: 0, // GET /public/p/{property} 来了几次（GET /__portal-fetches）
    guestOtp: false, // 住客 OTP（契约 1.34.0，ISSUE-20261213-2135；POST /__guest-otp 可以改）：物件开了、G1/G2 复测过了才 true
  };
}

let state = newState();

/** 相册：样例图 3 张轮着用（第 4 张起不带说明）；broken 里的那几张给一个读不出来的地址 */
function mediaPhotos() {
  return Array.from({ length: state.media.photos }, (_, i) => {
    const x = MEDIA_PHOTOS[i % MEDIA_PHOTOS.length];
    const q = [i >= MEDIA_PHOTOS.length ? `n=${i}` : "", state.media.expire.includes(i) ? `sig=${state.portalFetches}` : ""].filter(Boolean).join("&");
    const url = state.media.broken.includes(i) ? `${MEDIA}/missing-${i}.jpg` : `${MEDIA}/${x.file}${q ? `?${q}` : ""}`;
    return { url, ...(i < MEDIA_PHOTOS.length && x.caption ? { caption: x.caption } : {}) };
  });
}

function send(res, status, body, headers = {}) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...headers });
  res.end(body === undefined ? "" : JSON.stringify(body));
}
const err = (res, status, code, params = {}, fields) =>
  send(res, status, { error: { code, params, ...(fields ? { fields } : {}), requestId: randomUUID() } });

async function readBody(req, max = 1_000_000) {
  const chunks = [];
  let n = 0;
  for await (const c of req) {
    n += c.length;
    if (n > max) throw new Error("too large");
    chunks.push(c);
  }
  return Buffer.concat(chunks);
}
async function readJson(req) {
  const b = await readBody(req);
  if (!b.length) return {};
  return JSON.parse(b.toString("utf8"));
}

const norm = (s) =>
  String(s ?? "")
    .normalize("NFKC")
    .replace(/\s+/g, "")
    .toLowerCase();

const DONE = new Set(["ONLINE_DONE", "ARRIVED", "MANUALLY_VERIFIED"]);

function guestReservation(r, lang, tok) {
  const guests = r.guests.map((g) => publicGuest(g, tok));
  const count = r.guestCount ?? 0;
  const allDone = count > 0 && guests.length >= count && guests.every((g) => DONE.has(g.status));
  return {
    id: r.id,
    kind: "LODGING",
    documentRequired: true,
    areaName: r.room ? ROOMS[r.room].name : null,
    propertyCode: r.propertyCode,
    checkInDate: r.checkInDate,
    checkOutDate: r.checkOutDate,
    checkInTime: "15:00",
    checkOutTime: "10:00",
    // 1.75.0（CR-1550）：门从几点能开＝房东按的「今から入れるようにする」那一刻，没按就是入住时刻；POST /__door-time 改
    startAt: r.startAt ?? `${r.checkInDate}T15:00:00+09:00`,
    endAt: r.endAt ?? `${r.checkOutDate}T10:00:00+09:00`,
    doorOpensAt: r.doorOpensAt ?? r.startAt ?? `${r.checkInDate}T15:00:00+09:00`,
    // 1.83.0（1517 T20 12/28 15:06）：开门时段送到门口机没有。默认：都登记完＝SENT，没登记完＝null；POST /__door-time 改成 SENDING／OFFLINE
    doorDelivery: r.doorDelivery ?? (r.guests.length > 0 && r.guests.every((g) => DONE.has(g.status)) ? { state: "SENT" } : null),
    // 1.98.0 到店チェックイン（0409）：/__door-time 可以设 checkinMode（OFF／ONE／EACH）；faceConsentVersion 照它（OFF＝1.0，别的＝1.1）
    ...(r.checkinMode ? { checkinMode: r.checkinMode, faceConsentVersion: r.checkinMode === "OFF" ? "1.0" : "1.1" } : {}),
    verificationDeadline: `${r.checkInDate}T23:59:00+09:00`,
    guestCount: r.guestCount,
    language: r.language,
    // 1.42.0（CR-1702）：按这个会话（这台手机）算，不按整笔预约
    consentRequired: state.sessionConsent.get(tok) !== state.consentVersion,
    checkInGuide: pick(TEXT.guide, lang),
    wifi: { ssid: "DEMO-STAY-GUEST", password: "demo-password" },
    doorMethod: r.doorMethod,
    areaCode: r.room ?? null, // 公共入口上输的房间号（契约 1.24.0；整栋为 null）
    // G14（T20 民宿_远程开门 v0.3 第 2 节）：运营方远程开了这间房的门（真开了或送了信号），新的在前；退房以后不出。
    // 契约 1.68.0（CR-20261226-2050）；POST /__remote-unlock 加一条
    remoteUnlocks: r.checkOutDate < today() ? [] : [...(r.remoteUnlocks ?? [])].reverse(),
    guests,
    overallStatus: allDone ? "ONLINE_DONE" : guests.length ? "IN_PROGRESS" : "NOT_STARTED",
  };
}

function guestPasscode(r) {
  const otpEnrolled = r.doorMethod === "OTP" && Boolean(r.otp?.enrolled);
  // passcodeIssued: false ＝ 码还没送到终端（POST /__door-time 改）
  const issued = (r.doorMethod === "PASSCODE" && r.guests.some((g) => DONE.has(g.status)) && r.passcodeIssued !== false) || otpEnrolled;
  const show = issued && state.passcodeDisplay;
  return {
    doorMethod: r.doorMethod,
    issued,
    displayEnabled: state.passcodeDisplay,
    code: show && r.doorMethod === "PASSCODE" ? "7KQ2MX" : null,
    validFrom: show || otpEnrolled ? `${r.checkInDate}T15:00:00+09:00` : null,
    validUntil: show || otpEnrolled ? `${r.checkOutDate}T10:00:00+09:00` : null,
    otp: { available: state.guestOtp, enrolled: otpEnrolled, needsReenroll: otpEnrolled && Boolean(r.otp?.needsReenroll) },
  };
}

// ---------- 住客 OTP（RFC 6238：SHA-1、30 秒、6 位；和终端 passcode-core 同款） ----------
const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
function base32(buf) {
  let bits = 0, val = 0, out = "";
  for (const b of buf) {
    val = (val << 8) | b;
    bits += 8;
    while (bits >= 5) {
      out += B32[(val >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += B32[(val << (5 - bits)) & 31];
  return out;
}
function unbase32(s) {
  let bits = 0, val = 0;
  const out = [];
  for (const c of s.replace(/=+$/, "").toUpperCase()) {
    val = (val << 5) | B32.indexOf(c);
    bits += 5;
    if (bits >= 8) {
      out.push((val >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}
export function totp(secret, ms = Date.now()) {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(ms / 30_000)));
  const h = createHmac("sha1", unbase32(secret)).update(counter).digest();
  const o = h[h.length - 1] & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}

// 模拟服务器内部用的字段不出现在响应里
const INTERNAL = new Set(["scenario", "analyzed", "attempts", "docType", "faceTries", "noFaceDone", "createdBy", "otp", "otpEnrolls", "hasDoc", "consentByProxy"]);
/**
 * 和真平台一样（T4 PR #131，T11 G2）：完整 fields、editedFields 只给登记这位住客的令牌；
 * 同预约的其他令牌只看状态。
 */
function publicGuest(g, tok) {
  const mine = g.createdBy === tok;
  const out = Object.fromEntries(Object.entries(g).filter(([k]) => !INTERNAL.has(k) && (mine || k !== "fields")));
  if (!mine) out.editedFields = [];
  // 1.41.0（CR-1028）：这个会话能不能接着做（自己建的、或者还没留下个人信息会被接过来的）；能不能从头再来
  const done = DONE.has(g.status);
  out.canContinue = !done && (mine || !g.hasDoc);
  out.canRestart = !done && g.faceMatch !== "FAILED";
  return out;
}

function hostEntryView(r) {
  return {
    id: r.id,
    propertyCode: r.propertyCode,
    areaId: r.room ? ROOMS[r.room].areaId : null,
    areaName: r.room ? ROOMS[r.room].name : null,
    checkInDate: r.checkInDate,
    checkOutDate: r.checkOutDate,
    phoneLast4: r.phoneLast4,
    leadGuestName: r.leadGuestName,
    guestCount: r.guestCount,
    status: r.status,
    createdAt: r.createdAt,
  };
}

function guestAuth(req, res) {
  const h = String(req.headers.authorization ?? "");
  const tok = h.startsWith("Bearer ") ? h.slice(7) : "";
  const id = state.tokens.get(tok);
  const r = id && state.reservations.find((x) => x.id === id && x.status !== "CANCELLED");
  if (!r) {
    err(res, 401, tok ? "GUEST_TOKEN_EXPIRED" : "AUTH_REQUIRED");
    return null;
  }
  req.guestToken = tok;
  return r;
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;

function analyzeFor(docType, n) {
  // 识别草稿（契约 1.4.0 GuestRegistryFieldsDraft）：证件上没有的字段不给。日本的驾照、个人编号卡上没有国籍
  const base = { birthDate: "1990-01-01", docExpiryDate: "2030-12-31" };
  switch (docType) {
    case "PASSPORT":
      return { fields: { ...base, fullName: `SAMPLE GUEST ${n}`, nationality: "USA", sex: "F", docType, docNumber: "XX0000000" }, agreement: "ALL_MATCH", uncertainFields: [], mrzValid: true };
    case "DRIVERS_LICENSE":
      return {
        fields: { ...base, fullName: "見本 花子", birthDate: "1985-04-01", address: "東京都千代田区千代田1-1（見本）", docType, docNumber: "000000000000" },
        agreement: "PARTIAL",
        uncertainFields: ["address"],
        mrzValid: null,
      };
    case "MY_NUMBER_FRONT":
      return {
        fields: { ...base, fullName: "見本 太郎", birthDate: "1980-01-01", address: "大阪府大阪市北区1-1（見本）", docType, docNumber: null },
        agreement: "ALL_MATCH",
        uncertainFields: [],
        mrzValid: null,
      };
    default:
      return null; // 在留卡：模拟“读不出”，走手填
  }
}

async function handle(req, res) {
  const url = new URL(req.url, "http://localhost");
  const p = url.pathname;
  const m = (re) => re.exec(p);
  const lang = langOf(req);
  let mm;
  // 样例图和视频（只有模拟服务器有）
  if ((mm = m(/^\/mock-media\/([\w.-]+)$/)) && req.method === "GET") {
    const f = join(MEDIA_DIR, mm[1]);
    if (!/^[\w-]+\.(jpg|mp4)$/.test(mm[1]) || !existsSync(f)) return err(res, 404, "NOT_FOUND");
    // 第一次取门户时签的地址算过期（S3 预签名过期回 403）
    if (url.searchParams.get("sig") === "1") return err(res, 403, "FORBIDDEN");
    res.writeHead(200, { "content-type": mm[1].endsWith(".mp4") ? "video/mp4" : "image/jpeg", "cache-control": "no-cache" });
    return res.end(readFileSync(f));
  }

  if (req.method === "OPTIONS") return send(res, 204);
  if (p === "/__reset" && req.method === "POST") {
    state = newState();
    return send(res, 204);
  }
  if (p === "/__portal-fetches" && req.method === "GET") return send(res, 200, { count: state.portalFetches });
  if (p === "/__media" && req.method === "POST") {
    state.media = { ...state.media, ...(await readJson(req)) };
    return send(res, 204);
  }
  if (p === "/__face-consent-required" && req.method === "POST") {
    state.faceConsentRequired = Boolean((await readJson(req)).enabled);
    return send(res, 204);
  }
  if (p === "/__terms-blocked" && req.method === "POST") {
    state.termsBlocked = Boolean((await readJson(req)).enabled);
    return send(res, 204);
  }
  if (p === "/__passcode-display" && req.method === "POST") {
    state.passcodeDisplay = Boolean((await readJson(req)).enabled);
    return send(res, 204);
  }
  // 测试用：改预约人数（房东那边改的；住客页不能改，CR-1247）。count: null＝日历读进来没有人数
  if (p === "/__door-time" && req.method === "POST") {
    // { phoneLast4, startAt?, endAt?, doorOpensAt?, passcodeIssued?, doorMethod?, doorDelivery?, checkinMode?, checkInDate? }：ISO 时刻；doorDelivery＝{ state }；写 null 回到默认
    const b = await readJson(req);
    for (const x of state.reservations)
      if (x.phoneLast4 === b.phoneLast4) for (const k of ["startAt", "endAt", "doorOpensAt", "passcodeIssued", "doorMethod", "doorDelivery", "checkinMode", "checkInDate"]) if (k in b) x[k] = b[k] ?? undefined;
    return send(res, 204);
  }
  if (p === "/__remote-unlock" && req.method === "POST") {
    const b = await readJson(req);
    for (const x of state.reservations)
      if (x.phoneLast4 === b.phoneLast4)
        (x.remoteUnlocks ??= []).push({
          at: b.at ?? new Date().toISOString(),
          result: b.result ?? "OPENED",
          door: b.door ?? (x.room ? "ROOM" : "FRONT_DOOR"),
          reasonCode: b.reasonCode ?? "MAINTENANCE",
          reasonText: b.reasonCode === "OTHER" ? (b.reasonText ?? "") : null,
          areaName: (b.door ?? (x.room ? "ROOM" : "FRONT_DOOR")) === "ROOM" ? (b.areaName ?? x.room ?? null) : null,
        });
    return send(res, 204);
  }
  if (p === "/__guest-count" && req.method === "POST") {
    const b = await readJson(req);
    for (const x of state.reservations) if (x.phoneLast4 === b.phoneLast4) x.guestCount = b.count;
    return send(res, 204);
  }
  if (p === "/__guest-otp" && req.method === "POST") {
    const b = await readJson(req);
    if (b.available !== undefined) state.guestOtp = Boolean(b.available);
    // 换了终端：平台推完已删密钥，没东西可推 → 要住客重新登记（契约 needsReenroll）
    if (b.terminalReplaced) for (const r of state.reservations) if (r.otp?.enrolled) r.otp.needsReenroll = true;
    // 测 10 分钟作废：把待确认密钥的时刻往前拨
    if (b.expirePending) for (const r of state.reservations) if (r.otp?.pending) r.otp.at -= 11 * 60_000;
    return send(res, 204);
  }
  if (p === "/__consent-version" && req.method === "POST") {
    state.consentVersion = (await readJson(req)).version ?? "2026-12-01";
    return send(res, 204);
  }
  if ((mm = m(/^\/mock-upload\/([\w-]+)$/)) && req.method === "PUT") {
    const doc = state.documents.get(mm[1]);
    const bytes = await readBody(req, 15_000_000);
    if (!doc) return send(res, 404, undefined);
    doc.uploaded = bytes.length > 0; // 字节不保存
    return send(res, 200, undefined);
  }

  // ---------- 物件门户、对预约 ----------
  // 这个网址属于谁（契约 1.36.0，域9）：默认 404（服务端 1 月第一周才实现，页面当平台公开面）；POST /__site 可以改成房东域名
  if (p === "/__site" && req.method === "POST") {
    const k = (await readJson(req)).kind;
    state.site = k === "tenant" || k === "platform" ? k : null;
    return send(res, 200, {});
  }
  if (p === "/v1/public/site" && req.method === "GET") {
    if (!state.site) return err(res, 404, "NOT_FOUND");
    if (state.site === "platform") return send(res, 200, { kind: "platform", homePath: "/", managementLoginUrl: "https://admin.example.com/" });
    return send(res, 200, { kind: "tenant", homePath: "/", managementLoginUrl: "https://host.example.com/", tenant: { slug: "demo", name: "DEMO STAY" } });
  }
  // 房东首页（TenantPortal）：服务端还没实现，页面先对着契约和这里做
  if ((mm = m(/^\/v1\/public\/t\/([\w-]+)\/portal$/)) && req.method === "GET") {
    if (mm[1] !== "demo") return err(res, 404, "NOT_FOUND");
    return send(res, 200, {
      tenant: { ...brand(lang), description: pick(TEXT.tenantDescription, lang) },
      properties: [
        { code: "01", name: "デモハウス浅草", url: `https://example.com/p/${PROPERTY}`, photoUrl: null, airbnbListingUrl: "https://www.airbnb.com/rooms/000000" },
        { code: "02", name: "デモハウス上野（見本）", url: "https://example.com/p/demo-ueno", photoUrl: null, airbnbListingUrl: null },
      ],
      stores: [],
      legalEntity: { name: "DEMO STAY 株式会社（見本）", address: "東京都台東区浅草 0-0-0（見本）", phone: "03-0000-0000（見本）" },
      legalNotice: null,
    });
  }
  if ((mm = m(/^\/v1\/public\/p\/([\w-]+)$/)) && req.method === "GET") {
    if (mm[1] !== PROPERTY) return err(res, 404, "NOT_FOUND");
    state.portalFetches += 1;
    return send(res, 200, {
      tenant: brand(lang),
      property: {
        code: "01",
        name: "デモハウス浅草",
        introduction: pick(TEXT.intro, lang),
        houseRules: pick(TEXT.rules, lang),
        checkInTime: "15:00",
        checkOutTime: "10:00",
        timeZone: TZ,
        hasNoiseMonitor: true,
        hasElectricLock: true,
        // 1.41.0（法2）届出番号
        permit: { kind: "MINPAKU_NOTIFICATION", number: "M130000000（見本）", issuedOn: null, holderName: null, manager: null },
        // 相册、介绍视频（契约 1.16.0）：合成的样例图（mock/media，不是真的物件），说明按语言
        photos: mediaPhotos().map((x) => ({ url: x.url, ...(x.caption ? { caption: pick(x.caption, lang) } : {}) })),
        photoUrls: mediaPhotos().map((x) => x.url),
        video: state.media.video
          ? { url: `${MEDIA}/intro.mp4${state.media.expire.includes("video") ? `?sig=${state.portalFetches}` : ""}`, posterUrl: `${MEDIA}/poster.jpg`, durationSec: 2 }
          : null,
        airbnbListingUrl: null,
      },
      consent: { version: state.consentVersion, effectiveDate: state.consentVersion, title: pick(TEXT.consentTitle, lang), bodyMarkdown: pick(TEXT.consentBody, lang) },
      portalUrl: "https://example.com/t/demo/portal",
    });
  }
  if ((mm = m(/^\/v1\/public\/p\/([\w-]+)\/match$/)) && req.method === "POST") {
    if (mm[1] !== PROPERTY) return err(res, 404, "NOT_FOUND");
    const b = await readJson(req);
    // 1.41.0：带 linkToken 时入住日可选（填了要对）
    if (b.checkInDate !== undefined || !b.linkToken) {
      if (!DATE.test(b.checkInDate ?? "")) return err(res, 400, "VALIDATION_FAILED", {}, [{ path: "body.checkInDate", code: "invalid" }]);
    }
    if (!b.phoneLast4 && !b.confirmationCode && !b.leadGuestName) return err(res, 400, "VALIDATION_FAILED", {}, [{ path: "body.phoneLast4", code: "required" }]);
    if (b.phoneLast4 === "9999") return err(res, 429, "GUEST_MATCH_LOCKED", { retryAfterSeconds: 900 });
    if (state.termsBlocked) return err(res, 409, "TERMS_VERSION_MISMATCH", { current: "2026-12-01" });
    let found = state.reservations.filter(
      (r) => r.property === PROPERTY && r.status !== "CANCELLED" && (b.checkInDate === undefined || r.checkInDate === b.checkInDate) && (!b.room || r.room === String(b.room).toUpperCase()),
    );
    if (b.phoneLast4) found = found.filter((r) => r.phoneLast4 === b.phoneLast4);
    else if (b.leadGuestName) found = found.filter((r) => r.leadGuestName && norm(r.leadGuestName) === norm(b.leadGuestName));
    if (b.confirmationCode) found = found.filter((r) => norm(r.confirmationCode) === norm(b.confirmationCode));
    if (found.length > 1 && !b.confirmationCode) return err(res, 422, "GUEST_MATCH_NEEDS_CODE", { need: "confirmationCode" });
    if (found.length !== 1) return err(res, 422, "GUEST_MATCH_NOT_FOUND");
    const r = found[0];
    if (r.locked) return err(res, 422, "GUEST_LINK_LOCKED");
    const token = randomUUID().replaceAll("-", "");
    state.tokens.set(token, r.id);
    return send(res, 200, { token, expiresAt: `${r.checkOutDate}T23:59:59+09:00`, reservationId: r.id });
  }

  // ---------- 住客（要临时令牌） ----------
  if (p.startsWith("/v1/public/guest/")) {
    const r = guestAuth(req, res);
    if (!r) return;
    const tok = req.guestToken;
    if (p === "/v1/public/guest/reservation" && req.method === "GET") return send(res, 200, guestReservation(r, lang, tok));
    // 开门方式和密码（契约 1.19.0）：选密码且有住客网上登记通过 → 马上发码；改回刷脸 → 作废
    if (p === "/v1/public/guest/reservation/door-method" && req.method === "PUT") {
      const b = await readJson(req);
      if (b.method !== "FACE" && b.method !== "PASSCODE") return err(res, 400, "VALIDATION_FAILED", {}, [{ path: "body.method", code: "invalid" }]);
      // 1.41.0：开关开着时，登记完的人没全员同意不能改回刷脸
      if (b.method === "FACE" && state.faceConsentRequired && r.guests.some((x) => DONE.has(x.status) && !(x.faceConsent && !x.faceConsent.withdrawnAt)))
        return err(res, 422, "INVALID_STATUS_TRANSITION", { from: "FACE_CONSENT_MISSING", to: "FACE" });
      if (r.doorMethod === "OTP") r.otp = null; // 平台作废终端上的 OTP（guestOtp/revoke）
      r.doorMethod = b.method;
      return send(res, 200, guestPasscode(r));
    }
    // 住客 OTP（契约 1.34.0）：enroll 每次新密钥、URI 只回这一次；confirm 对了才改成 OTP
    if (p === "/v1/public/guest/reservation/otp/enroll" && req.method === "POST") {
      if (!state.guestOtp) return err(res, 422, "OTP_NOT_AVAILABLE");
      if (r.doorMethod === "OTP" && r.otp?.enrolled && !r.otp.needsReenroll) return err(res, 409, "OTP_ALREADY_ENROLLED");
      // 每笔预约 1 小时最多 10 次（T4 12/14）
      const recent = (r.otpEnrolls ?? []).filter((t) => t > Date.now() - 3_600_000);
      if (recent.length >= 10) return err(res, 429, "RATE_LIMITED");
      r.otpEnrolls = [...recent, Date.now()];
      const secret = base32(randomBytes(20));
      // 重新登记：已登记的那把在终端上还有效，直到新的确认（同一个 id 覆盖）
      r.otp = { ...(r.otp ?? {}), pending: secret, at: Date.now(), tries: 0 };
      const label = encodeURIComponent(`デモハウス浅草:${r.room ?? "-"}`);
      return send(res, 200, { otpauthUri: `otpauth://totp/${label}?secret=${secret}&issuer=${encodeURIComponent("デモハウス浅草")}&algorithm=SHA1&digits=6&period=30` });
    }
    if (p === "/v1/public/guest/reservation/otp/confirm" && req.method === "POST") {
      const b = await readJson(req);
      if (typeof b.code !== "string" || !/^\d{6}$/.test(b.code)) return err(res, 400, "VALIDATION_FAILED", {}, [{ path: "body.code", code: "invalid" }]);
      // 没 enroll，或待确认的过了 10 分钟（T4 12/14）
      if (!r.otp?.pending || Date.now() - r.otp.at > 10 * 60_000) return err(res, 409, "OTP_NOT_STARTED");
      if (r.otp.tries >= 5) return err(res, 429, "RATE_LIMITED");
      const now = Date.now();
      if (![now - 30_000, now, now + 30_000].some((t) => totp(r.otp.pending, t) === b.code)) {
        r.otp.tries += 1;
        return err(res, 422, "OTP_CODE_MISMATCH");
      }
      r.otp = { pending: null, enrolled: true, tries: 0, needsReenroll: false };
      r.doorMethod = "OTP";
      return send(res, 200, guestPasscode(r));
    }
    if (p === "/v1/public/guest/reservation/passcode" && req.method === "GET") return send(res, 200, guestPasscode(r));
    if (p === "/v1/public/guest/reservation" && req.method === "PATCH") {
      const b = await readJson(req);
      // 1.41.0（CR-1247）：guestCount deprecated，服务端忽略（人数按预约）
      if (b.guestCount !== undefined) console.warn("[mock] PATCH reservation guestCount ignored (CR-1247)");
      if (b.language) r.language = b.language;
      if (b.consentVersion !== undefined) {
        if (b.consentVersion !== state.consentVersion) return err(res, 422, "CONSENT_REQUIRED", { version: state.consentVersion });
        r.consentVersion = b.consentVersion;
        state.sessionConsent.set(tok, b.consentVersion);
      }
      return send(res, 200, guestReservation(r, lang, tok));
    }
    if (p === "/v1/public/guest/guests" && req.method === "POST") {
      const b = await readJson(req);
      if (state.sessionConsent.get(tok) !== state.consentVersion) return err(res, 422, "CONSENT_REQUIRED", { version: state.consentVersion });
      // 1.42.0（CR-1702）：这个会话名下现在有没有本人（它加的、不是代勾的、还在的住客）。有 → 这位是替别人登记，要 consentByProxy: true
      const hasPrincipal = r.guests.some((x) => x.createdBy === tok && x.consentByProxy === false);
      if (hasPrincipal && b.consentByProxy !== true) return err(res, 422, "CONSENT_REQUIRED", { version: state.consentVersion, byProxy: true });
      // 没有本人却说代勾：照 T4 #500 回 400（先查本人、后查人数，和 #500 一样）
      if (!hasPrincipal && b.consentByProxy === true) return err(res, 400, "VALIDATION_FAILED", {}, [{ path: "consentByProxy", code: "self_first" }]);
      // 没有人数（日历读进来的）：照样能登记，不设上限（CR-1247 第 4 条）
      if (r.guestCount != null && r.guests.length >= r.guestCount) return err(res, 422, "GUEST_LIMIT_REACHED", { guestCount: r.guestCount });
      const g = {
        id: randomUUID(),
        isPrimary: Boolean(b.isPrimary) && !r.guests.some((x) => x.isPrimary),
        status: "NOT_STARTED",
        editedFields: [],
        documentAccepted: false,
        faceMatch: null,
        faceConsent: null,
        residesInJapan: Boolean(b.residesInJapan),
        terminalLanguage: b.terminalLanguage ?? "en",
        arrivedAt: null,
        scenario: r.scenario && r.guests.length === 0 ? r.scenario : null,
        attempts: 0,
        createdBy: tok,
        consentByProxy: hasPrincipal,
      };
      r.guests.push(g);
      return send(res, 201, publicGuest(g, tok));
    }
    let g;
    // 住客这一行只有创建它的令牌（会话）能写：传证件、识别、确认字段、活体；别的令牌一律 404（和真平台一样，T4 #131、T11 G2）
    // T4 #471：还没留下个人信息（没传过证件）的住客，别的会话一写就接过来
    const guestOf = (id) => {
      const x = r.guests.find((y) => y.id === id);
      if (!x) return undefined;
      if (x.createdBy === tok) return x;
      if (!x.hasDoc && !DONE.has(x.status)) {
        x.createdBy = tok;
        return x;
      }
      return undefined;
    };
    // 刷脸同意（G8b，1.41.0）：这笔预约的人都能操作（不像证件、活体只认创建它的令牌）；撤回幂等
    if ((mm = m(/^\/v1\/public\/guest\/guests\/([\w-]+)\/face-consent$/)) && req.method === "PUT") {
      const fg = r.guests.find((x) => x.id === mm[1]);
      if (!fg) return err(res, 404, "NOT_FOUND");
      const b = await readJson(req);
      if (b.consent === true) {
        // 1.98.0：物件 ONE、EACH 只认 1.1；OFF（没设）1.0、1.1 都收
        const need = r.checkinMode && r.checkinMode !== "OFF" ? "1.1" : FACE_CONSENT_VERSION;
        if (b.version !== need && !(need === FACE_CONSENT_VERSION && b.version === "1.1")) return err(res, 422, "CONSENT_REQUIRED", { version: need });
        fg.faceConsent = { version: b.version, at: new Date().toISOString(), withdrawnAt: null };
      } else if (b.consent === false) {
        if (fg.faceConsent && !fg.faceConsent.withdrawnAt) fg.faceConsent = { ...fg.faceConsent, withdrawnAt: new Date().toISOString() };
        // 开关开着：有人撤回 → 整间改密码（和撤回同一个事务，T4 #464）
        if (state.faceConsentRequired && (r.doorMethod ?? "FACE") === "FACE") r.doorMethod = "PASSCODE";
      } else return err(res, 400, "VALIDATION_FAILED", {}, [{ path: "body.consent", code: "invalid" }]);
      return send(res, 200, publicGuest(fg, tok));
    }
    // 1.41.0（CR-1028）：住客自己从头再来——证件、草稿、名簿清掉，住址换成新的，归这个会话；比对次数、faceMatch 不清
    if ((mm = m(/^\/v1\/public\/guest\/guests\/([\w-]+)\/restart$/)) && req.method === "POST") {
      const x = r.guests.find((y) => y.id === mm[1]);
      if (!x) return err(res, 404, "NOT_FOUND");
      const b = await readJson(req);
      if (typeof b.residesInJapan !== "boolean") return err(res, 400, "VALIDATION_FAILED", {}, [{ path: "body.residesInJapan", code: "required" }]);
      if (DONE.has(x.status) || x.faceMatch === "FAILED") return err(res, 422, "INVALID_STATUS_TRANSITION", { from: x.faceMatch === "FAILED" ? "FACE_MATCH_FAILED" : x.status });
      delete x.fields;
      delete x.analyzed;
      delete x.docType;
      Object.assign(x, { status: "NOT_STARTED", editedFields: [], documentAccepted: false, residesInJapan: b.residesInJapan, createdBy: tok, hasDoc: false });
      return send(res, 200, publicGuest(x, tok));
    }
    if ((mm = m(/^\/v1\/public\/guest\/guests\/([\w-]+)$/)) && req.method === "PUT") {
      if (!(g = guestOf(mm[1]))) return err(res, 404, "NOT_FOUND");
      const b = await readJson(req);
      const bad = [];
      if (!b.fullName || String(b.fullName).length > 100) bad.push({ path: "body.fullName", code: "required" });
      if (!/^[A-Z]{3}$/.test(b.nationality ?? "")) bad.push({ path: "body.nationality", code: "invalid" });
      if (!DATE.test(b.birthDate ?? "")) bad.push({ path: "body.birthDate", code: "invalid" });
      if (!b.docType) bad.push({ path: "body.docType", code: "required" });
      if (!("docNumber" in b)) bad.push({ path: "body.docNumber", code: "required" });
      if (g.residesInJapan && !b.address) bad.push({ path: "body.address", code: "required" });
      if (bad.length) return err(res, 400, "VALIDATION_FAILED", {}, bad);
      const before = g.analyzed ?? {};
      g.editedFields = Object.keys(b).filter((k) => g.analyzed && before[k] !== undefined && before[k] !== b[k]);
      g.fields = b;
      if (b.terminalLanguage) g.terminalLanguage = b.terminalLanguage;
      g.status = "IN_PROGRESS";
      return send(res, 200, publicGuest(g, tok));
    }
    if ((mm = m(/^\/v1\/public\/guest\/guests\/([\w-]+)\/documents$/)) && req.method === "POST") {
      if (!(g = guestOf(mm[1]))) return err(res, 404, "NOT_FOUND");
      const b = await readJson(req);
      const allowed = g.residesInJapan ? ["DRIVERS_LICENSE", "MY_NUMBER_FRONT", "RESIDENCE_CARD"] : ["PASSPORT"];
      if (!allowed.includes(b.docType)) return err(res, 400, "VALIDATION_FAILED", {}, [{ path: "body.docType", code: "invalid" }]);
      if (!["image/jpeg", "image/png"].includes(b.contentType)) return err(res, 400, "VALIDATION_FAILED", {}, [{ path: "body.contentType", code: "invalid" }]);
      const documentId = randomUUID();
      state.documents.set(documentId, { guestId: g.id, docType: b.docType, uploaded: false });
      g.hasDoc = true;
      const origin = req.headers.origin ?? `http://${req.headers.host}`;
      g.status = "IN_PROGRESS";
      return send(res, 201, {
        documentId,
        upload: { url: `${origin}/mock-upload/${documentId}`, method: "PUT", headers: { "Content-Type": b.contentType }, expiresAt: new Date(Date.now() + 300_000).toISOString() },
      });
    }
    if ((mm = m(/^\/v1\/public\/guest\/documents\/([\w-]+)\/analyze$/)) && req.method === "POST") {
      const doc = state.documents.get(mm[1]);
      if (!doc || !(g = guestOf(doc.guestId))) return err(res, 404, "NOT_FOUND");
      if (!doc.uploaded) return err(res, 422, "DOCUMENT_NOT_UPLOADED");
      g.attempts += 1;
      g.docType = doc.docType;
      const a = analyzeFor(doc.docType, r.guests.indexOf(g) + 1);
      // 读不出（在留卡）、或者平台拒收的问题（翻拍屏幕、缺角、没人脸）：和真平台一样回 422，不接受证件
      if (!a) return err(res, 422, "DOCUMENT_UNREADABLE");
      g.documentAccepted = true;
      g.analyzed = a.fields;
      // “retake” 场景第一次：轻微问题（反光、手指挡住）——和真平台一样 200 + issues，证件照样接受，住客可以重拍或就用这张
      const issues = g.scenario === "retake" && g.attempts === 1 ? ["GLARE", "OCCLUDED"] : [];
      return send(res, 200, { documentId: mm[1], docType: doc.docType, issues, ...a });
    }
    if ((mm = m(/^\/v1\/public\/guest\/guests\/([\w-]+)\/liveness$/)) && req.method === "POST") {
      if (!(g = guestOf(mm[1]))) return err(res, 404, "NOT_FOUND");
      if (!g.fields) return err(res, 422, "INVALID_STATUS_TRANSITION");
      if (g.faceMatch === "FAILED") return err(res, 422, "INVALID_STATUS_TRANSITION");
      const sessionId = randomUUID();
      state.sessions.set(sessionId, g.id);
      // 姓名里有 REAL：返回一个假的身份池 id，让页面加载真的活体组件（端到端测试拦掉发往 AWS 的请求，测出错的处理）
      const real = String(g.fields?.fullName ?? "").toUpperCase().includes("REAL");
      return send(res, 201, { sessionId, region: "ap-northeast-1", ...(real ? { credentialsProvider: "ap-northeast-1:00000000-0000-4000-8000-000000000000" } : {}) });
    }
    if ((mm = m(/^\/v1\/public\/guest\/guests\/([\w-]+)\/liveness\/([\w-]+)\/complete$/)) && req.method === "POST") {
      if (!(g = guestOf(mm[1])) || state.sessions.get(mm[2]) !== g.id) return err(res, 404, "NOT_FOUND");
      state.sessions.delete(mm[2]);
      const name = String(g.fields?.fullName ?? "").toUpperCase();
      g.faceTries = (g.faceTries ?? 0) + 1;
      // 姓名里有 NOFACE：第一次比对时说证件上没找到人脸（422 DOCUMENT_UNREADABLE，不扣次数），页面要回到拍证件
      if (name.includes("NOFACE") && !g.noFaceDone && g.faceTries === 1) {
        g.faceTries = 0;
        g.noFaceDone = true;
        return err(res, 422, "DOCUMENT_UNREADABLE");
      }
      let result = "PASS";
      if (name.includes("RETRY") && g.faceTries === 1) result = "RETRY";
      if (name.includes("FAIL")) result = g.faceTries >= 2 ? "FAILED" : "RETRY";
      g.faceMatch = result;
      if (result === "PASS") {
        g.status = "ONLINE_DONE";
        // 开关开着：线上登记完成那一刻还有人没同意刷脸 → 平台把预约改成密码（契约 1.41.0 setGuestFaceConsent 的说明）
        const all = r.guestCount != null && r.guests.length >= r.guestCount && r.guests.every((x) => DONE.has(x.status));
        if (state.faceConsentRequired && all && (r.doorMethod ?? "FACE") === "FACE" && r.guests.some((x) => !(x.faceConsent && !x.faceConsent.withdrawnAt))) r.doorMethod = "PASSCODE";
      }
      if (result === "FAILED") g.status = "FAILED";
      return send(res, 200, { result, attemptsLeft: result === "RETRY" ? 2 - g.faceTries : 0, similarity: result === "PASS" ? 97.5 : 72.1, guest: publicGuest(g, tok) });
    }
    return err(res, 404, "NOT_FOUND");
  }

  // ---------- 房东录入链接 ----------
  if ((mm = m(/^\/v1\/public\/host-entry\/([\w-]+)(\/.*)?$/))) {
    if (mm[1] !== HOST_ENTRY_TOKEN) return err(res, 404, "NOT_FOUND");
    const rest = mm[2] ?? "";
    if (rest === "" && req.method === "GET") {
      return send(res, 200, {
        tenant: brand(lang),
        properties: [
          { code: "01", name: "デモハウス浅草", rooms: Object.values(ROOMS) },
          { code: "02", name: "デモ一棟貸し 鎌倉", rooms: [] },
        ],
      });
    }
    const mine = () => state.reservations.filter((r) => r.via === HOST_ENTRY_TOKEN);
    if (rest === "/reservations" && req.method === "GET") {
      const from = url.searchParams.get("from") ?? today();
      return send(res, 200, { items: mine().filter((r) => r.checkOutDate >= from).map(hostEntryView) });
    }
    if (rest === "/reservations" && req.method === "POST") {
      const key = req.headers["idempotency-key"];
      if (!key || String(key).length < 8) return err(res, 400, "VALIDATION_FAILED", {}, [{ path: "header.Idempotency-Key", code: "required" }]);
      const raw = (await readBody(req)).toString("utf8");
      const hash = createHash("sha256").update(raw).digest("hex");
      const prev = state.idem.get(key);
      if (prev) {
        if (prev.hash !== hash) return err(res, 409, "IDEMPOTENCY_KEY_REUSED");
        return send(res, prev.status, prev.body, { "Idempotent-Replayed": "true" });
      }
      const b = raw ? JSON.parse(raw) : {};
      const bad = [];
      const prop = ["01", "02"].includes(b.propertyCode) ? b.propertyCode : null;
      if (!prop) bad.push({ path: "body.propertyCode", code: "invalid" });
      const room = b.areaId ? Object.values(ROOMS).find((x) => x.areaId === b.areaId) : null;
      if (b.areaId && (!room || prop !== "01")) bad.push({ path: "body.areaId", code: "invalid" });
      if (!DATE.test(b.checkInDate ?? "")) bad.push({ path: "body.checkInDate", code: "invalid" });
      if (!DATE.test(b.checkOutDate ?? "") || b.checkOutDate <= b.checkInDate) bad.push({ path: "body.checkOutDate", code: "invalid" });
      if (!b.phoneLast4 && !b.leadGuestName) bad.push({ path: "body.phoneLast4", code: "required" });
      if (b.phoneLast4 && !/^\d{4}$/.test(b.phoneLast4)) bad.push({ path: "body.phoneLast4", code: "invalid" });
      if (bad.length) return err(res, 400, "VALIDATION_FAILED", {}, bad);
      const r = {
        id: randomUUID(),
        property: PROPERTY,
        propertyCode: prop,
        room: room ? room.code : null,
        checkInDate: b.checkInDate,
        checkOutDate: b.checkOutDate,
        phoneLast4: b.phoneLast4 ?? null,
        leadGuestName: b.leadGuestName ?? null,
        confirmationCode: null,
        guestCount: b.guestCount ?? null,
        language: "ja",
        consentVersion: null,
        guests: [],
        status: "CONFIRMED",
        via: HOST_ENTRY_TOKEN,
        createdAt: new Date().toISOString(),
      };
      state.reservations.push(r);
      const body = hostEntryView(r);
      state.idem.set(key, { hash, status: 201, body });
      return send(res, 201, body);
    }
    if ((mm = /^\/reservations\/([\w-]+)\/cancel$/.exec(rest)) && req.method === "POST") {
      const r = mine().find((x) => x.id === mm[1]);
      if (!r) return err(res, 404, "NOT_FOUND");
      if (r.status !== "CONFIRMED" || r.guests.length > 0) return err(res, 422, "INVALID_STATUS_TRANSITION");
      r.status = "CANCELLED";
      return send(res, 200, hostEntryView(r));
    }
  }
  return err(res, 404, "NOT_FOUND");
}

export function createMockServer() {
  return createServer((req, res) => {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type, Accept-Language, Idempotency-Key");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS");
    handle(req, res).catch(() => {
      if (!res.headersSent) err(res, 400, "VALIDATION_FAILED");
      else res.end();
    });
  });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const port = Number(process.env.PORT ?? 4020);
  createMockServer().listen(port, () => console.log(`mock API on http://localhost:${port}/v1 (host-entry token: ${HOST_ENTRY_TOKEN})`));
}
