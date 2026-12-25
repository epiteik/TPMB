// Worker Aplikasi Bidan TPMB (profil Cloudflare pmb, alamat uji).
// Port setia dari Space aplikasi-bidan-tpmb: logika keamanan dan bridging
// SATUSEHAT memakai berkas security.ts/satusehat.ts yang sama persis;
// yang diganti hanya lapisan transport (POST /actions) dan penyimpanan
// (tabel settings di D1 lewat binding DB). Aset statis dilayani binding
// ASSETS. Tidak ada kredensial SATUSEHAT: bridging tetap siap-kirim saja.

import * as sec from "./security";
import * as satusehat from "./satusehat";
import { EMBEDDED, ASSET_VERSIONS } from "./assets-embedded";

interface Env {
  DB: D1Database;
  // Turnstile booking publik (22 Des 2026): aktif hanya bila
  // TURNSTILE_SECRET terisi; site key publik dikirim ke formulir
  // booking lewat getPublicBooking. Selama secret kosong, booking
  // dilindungi honeypot + batas anti-spam yang sudah berjalan.
  TURNSTILE_SECRET?: string;
  TURNSTILE_SITE_KEY?: string;
  // Kunci enkripsi secret SATUSEHAT (Workers Secret, tahap 2). Belum
  // dipasang: simpan secret SATUSEHAT ditolak sampai kunci ini ada,
  // supaya secret tidak pernah tersimpan plaintext di D1.
  SATUSEHAT_SECRET_KEY?: string;
  // Token opsional penyiapan pertama (Workers Secret): jika diisi, setupFirstPin mewajibkannya.
  SETUP_TOKEN?: string;
}

// Pengerasan keamanan lapisan Cloudflare (20 Des 2026):
// header keamanan di semua jawaban, asal permintaan diperiksa, ukuran
// kiriman dibatasi, dan batas laju per IP untuk login/booking sebagai
// lapisan tambahan di atas kunci PIN 5x dan anti-spam booking yang ada.
function securityHeaders(turnstile = false): Record<string, string> {
  // Domain Turnstile hanya dibuka di CSP bila site key dikonfigurasi;
  // tanpa itu CSP tetap seketat sebelumnya.
  const ts = turnstile ? " https://challenges.cloudflare.com" : "";
  return {
  "content-security-policy":
    `default-src 'self'; script-src 'self'${ts}; style-src 'self' 'unsafe-inline'; ` +
    `img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'${ts}; ` +
    `frame-src${ts || " 'none'"}; ` +
    "object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'",
  "strict-transport-security": "max-age=31536000; includeSubDomains",
  "x-content-type-options": "nosniff",
  "x-frame-options": "DENY",
  "referrer-policy": "no-referrer",
  "permissions-policy": "camera=(), microphone=(), geolocation=(), payment=()",
  "cross-origin-opener-policy": "same-origin",
  "x-robots-tag": "noindex, nofollow",
  };
}
const SECURITY_HEADERS = securityHeaders();

const rateBuckets = new Map<string, number[]>();
export function __rateLimitedForTest(key: string, max: number, windowMs: number) { return rateLimited(key, max, windowMs); }
function rateLimited(key: string, max: number, windowMs: number): boolean {
  const now = Date.now();
  const hits = (rateBuckets.get(key) ?? []).filter((t) => now - t < windowMs);
  // Array dibatasi max+1: banjir satu IP tidak membuat filter makin
  // berat, dan hitungan di atas batas tetap terbaca terbatas.
  if (hits.length <= max) hits.push(now);
  rateBuckets.set(key, hits);
  // Pangkas bertahap, jangan clear() semua (dulu banjir banyak IP
  // mereset hitungan login/booking isolate ini, audit Cloudflare
  // 21 Des 2026 #1): buang kunci kedaluwarsa dan sekali-hit (ciri
  // banjir kunci baru) dulu sampai 4500, kunci berhit banyak seperti
  // korban tebakan PIN dipertahankan; sisa terakhir kunci tertua.
  if (rateBuckets.size > 5000) {
    for (const [k, v] of rateBuckets) {
      if (rateBuckets.size <= 4500) break;
      if (k !== key && (v.length <= 1 || now - (v[v.length - 1] ?? 0) >= windowMs)) {
        rateBuckets.delete(k);
      }
    }
    while (rateBuckets.size > 5000) {
      const oldest = rateBuckets.keys().next().value as string;
      if (oldest === key) break;
      rateBuckets.delete(oldest);
    }
  }
  return hits.length > max;
}


async function ensureSettingsTableOnMissing<T>(env: Env, op: () => Promise<T>): Promise<T> {
  try {
    return await op();
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (/no such table:\s*settings/i.test(msg)) {
      await env.DB.prepare("CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT)").run();
      return await op();
    }
    throw err;
  }
}

function kv(env: Env): sec.Kv {
  return {
    secretKey: env.SATUSEHAT_SECRET_KEY,
    setupToken: env.SETUP_TOKEN,
    async read(key: string): Promise<string> {
      return ensureSettingsTableOnMissing(env, async () => {
        const row = await env.DB.prepare("SELECT value FROM settings WHERE key = ?")
          .bind(key)
          .first<{ value: string }>();
        return row?.value ?? "";
      });
    },
    async write(key: string, value: string): Promise<void> {
      return ensureSettingsTableOnMissing(env, async () => {
        await env.DB.prepare(
          "INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        )
          .bind(key, value)
          .run();
      });
    },
    // Klaim bersyarat atomik di D1: tulis hanya bila nilai lama persis
    // seperti yang dibaca. Inilah yang membuat rebut slot booking
    // bersamaan hanya dimenangkan satu kiriman (audit black-box #3),
    // dan klaim simpan state bersamaan hanya dimenangkan satu
    // kiriman (audit 21 Des 2026 #2). Nilai lama kosong juga mencakup
    // baris yang belum ada sama sekali (simpan pertama): sisipkan
    // hanya bila baris belum ada atau masih kosong.
    async writeIfUnchanged(key: string, expected: string, value: string): Promise<boolean> {
      return ensureSettingsTableOnMissing(env, async () => {
        const res = expected === ""
          ? await env.DB.prepare(
              "INSERT INTO settings (key, value) VALUES (?, ?) " +
                "ON CONFLICT(key) DO UPDATE SET value = excluded.value WHERE settings.value = ''",
            )
              .bind(key, value)
              .run()
          : await env.DB.prepare(
              "UPDATE settings SET value = ? WHERE key = ? AND value = ?",
            )
              .bind(value, key, expected)
              .run();
        return (res.meta?.changes ?? 0) === 1;
      });
    },
    // Tahap 3: banyak kunci satu transaksi D1 batch().
    async writeBatch(pairs: [string, string][]): Promise<void> {
      if (typeof env.DB.batch !== "function") {
        for (const [key, value] of pairs) await this.write(key, value);
        return;
      }
      return ensureSettingsTableOnMissing(env, async () => {
        await env.DB.batch(pairs.map(([key, value]) =>
          env.DB.prepare(
            "INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
          ).bind(key, value),
        ));
      });
    },
    // Klaim bersyarat banyak kunci satu transaksi, semua-atau-
    // tidak-sama-sekali: pernyataan gerbang pertama hanya menulis
    // token acak bila SEMUA nilai lama masih persis expected;
    // pernyataan berikutnya hanya menulis bila token itu ada.
    // Gerbang gagal = tidak ada kunci berubah. Cara lama (tiap
    // pernyataan menjaga semua nilai baru sebelumnya) menggandakan
    // nilai besar di tiap pernyataan dan tetap bisa menulis
    // sebagian bila kunci tengah berubah; gerbang mengikat total
    // kiriman sebesar isi klaim itu sendiri (akar D1 #7).
    async claimBatch(writes: { key: string; expected: string; value: string }[]): Promise<boolean> {
      if (typeof env.DB.batch !== "function") {
        // Tanpa transaksi batch: periksa semua syarat dulu, lalu
        // tulis bersyarat; kegagalan di tengah me-rollback kunci
        // yang sudah tertulis (hanya bila nilainya masih nilai
        // kita) supaya penolakan tidak meninggalkan tulisan sebagian.
        for (const w of writes) {
          if ((await this.read(w.key)) !== w.expected) return false;
        }
        const done: typeof writes = [];
        for (const w of writes) {
          if (w.expected === w.value) continue;
          if (!(await this.writeIfUnchanged(w.key, w.expected, w.value))) {
            for (const d of done.reverse()) {
              await this.writeIfUnchanged(d.key, d.value, d.expected).catch(() => false);
            }
            return false;
          }
          done.push(w);
        }
        // Kunci penjaga (nilai sama) diperiksa ulang terakhir:
        // berubah di tengah = rollback semua tulisan kita.
        for (const w of writes) {
          if (w.expected === w.value && (await this.read(w.key)) !== w.expected) {
            for (const d of done.reverse()) {
              await this.writeIfUnchanged(d.key, d.value, d.expected).catch(() => false);
            }
            return false;
          }
        }
        return true;
      }
      return ensureSettingsTableOnMissing(env, async () => {
      // Baris expected kosong dibuat dulu sebagai baris "" (sisip
      // hanya bila belum ada/kosong) supaya syarat gerbang seragam
      // EXISTS(key, expected) untuk semua kunci, termasuk potongan
      // state dan kunci aset yang belum pernah ada.
      const gateKey = "tpmb_claim_gate";
      const emptyKeys = [gateKey, ...writes.filter((w) => w.expected === "").map((w) => w.key)];
      await env.DB.batch(emptyKeys.map((key) =>
        env.DB.prepare(
          "INSERT INTO settings (key, value) VALUES (?, ?) " +
            "ON CONFLICT(key) DO UPDATE SET value = excluded.value WHERE settings.value = ''",
        ).bind(key, ""),
      ));
      const tokenBytes = new Uint8Array(16);
      crypto.getRandomValues(tokenBytes);
      const token = Array.from(tokenBytes, (b) => b.toString(16).padStart(2, "0")).join("");
      // Batas keras D1: 100 bound parameters per statement. Syarat
      // EXISTS dipecah per 40 writes (maks 84 params) menjadi rantai
      // gerbang dalam batch yang sama: langkah pertama memasang
      // token-0 hanya bila gerbang kosong dan kelompok syaratnya
      // terpenuhi, langkah berikutnya mengubah token-i-1 menjadi
      // token-i hanya bila kelompok syaratnya terpenuhi. Satu
      // kelompok gagal = token akhir tidak pernah ada, tulisan
      // (terikat token akhir) tidak jalan, semantik tetap
      // semua-atau-tidak-sama-sekali.
      const GATE_GROUP = 40;
      const groups: typeof writes[] = [];
      for (let i = 0; i < writes.length; i += GATE_GROUP) {
        groups.push(writes.slice(i, i + GATE_GROUP));
      }
      if (!groups.length) groups.push([]);
      const tokens = groups.map((_, i) => `${token}-${i}`);
      const finalToken = tokens[tokens.length - 1]!;
      const condsOf = (group: typeof writes) => group.map(() =>
        "EXISTS (SELECT 1 FROM settings WHERE key = ? AND value = ?)",
      ).join(" AND ");
      const stmts = [
        env.DB.prepare(
          "INSERT INTO settings (key, value) SELECT ?, ? WHERE " +
            "(NOT EXISTS (SELECT 1 FROM settings WHERE key = ?) OR " +
            "EXISTS (SELECT 1 FROM settings WHERE key = ? AND value = ''))" +
            (groups[0]!.length ? ` AND ${condsOf(groups[0]!)}` : "") +
            " ON CONFLICT(key) DO UPDATE SET value = excluded.value WHERE settings.value = ''",
        ).bind(gateKey, tokens[0], gateKey, gateKey,
          ...groups[0]!.flatMap((w) => [w.key, w.expected])),
        ...groups.slice(1).map((group, i) =>
          env.DB.prepare(
            "UPDATE settings SET value = ? WHERE key = ? AND value = ?" +
              ` AND ${condsOf(group)}`,
          ).bind(tokens[i + 1], gateKey, tokens[i],
            ...group.flatMap((w) => [w.key, w.expected])),
        ),
        ...writes.map((w) =>
          env.DB.prepare(
            "UPDATE settings SET value = ? WHERE key = ? AND value = ? " +
              "AND EXISTS (SELECT 1 FROM settings WHERE key = ? AND value = ?)",
          ).bind(w.value, w.key, w.expected, gateKey, finalToken),
        ),
        // Gerbang dikosongkan lagi dalam transaksi yang sama,
        // token mana pun yang sempat terpasang; token tidak pernah
        // terlihat di luar klaim ini.
        env.DB.prepare(
          `UPDATE settings SET value = ? WHERE key = ? AND value IN (${tokens.map(() => "?").join(", ")})`,
        ).bind("", gateKey, ...tokens),
      ];
      const results = await env.DB.batch(stmts);
      return results.every((r) => (r.meta?.changes ?? 0) === 1);
      });
    },
  };
}

export function __claimBatchForTest(
  env: Env,
  writes: { key: string; expected: string; value: string }[],
) { return kv(env).claimBatch!(writes); }

type Args = Record<string, any>;

// Verifikasi Turnstile (dokumentasi resmi Cloudflare): token sekali
// pakai, berlaku 5 menit, maks 2048 karakter; secret+response wajib,
// remoteip opsional. Secret aktif = fail-closed: token kosong,
// jawaban gagal, hostname/action tidak cocok, jaringan gagal, atau
// timeout semuanya menolak booking sebelum kuota D1 tersentuh.
async function verifyTurnstile(env: Env, token: string, ip: string, hostname: string): Promise<void> {
  const siteKey = (env.TURNSTILE_SITE_KEY ?? "").trim();
  const secret = (env.TURNSTILE_SECRET ?? "").trim();
  if (siteKey && !secret) {
    throw new Error("Verifikasi keamanan belum terkonfigurasi lengkap di layanan.");
  }
  if (!secret) return;
  const reject = () => {
    throw new Error("Verifikasi keamanan belum lolos. Selesaikan verifikasi lalu coba lagi.");
  };
  if (!token || token.length > 2048) reject();
  let result: { success?: unknown; hostname?: unknown; action?: unknown };
  try {
    const res = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        secret,
        response: token,
        ...(ip && ip !== "tanpa-ip" ? { remoteip: ip } : {}),
        idempotency_key: crypto.randomUUID(),
      }),
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) reject();
    result = await res.json() as typeof result;
  } catch (err) {
    if (err instanceof Error && err.message.startsWith("Verifikasi keamanan")) throw err;
    reject();
  }
  if (result!.success !== true) reject();
  if (typeof result!.hostname !== "string" || !result!.hostname ||
      result!.hostname.toLowerCase() !== hostname.toLowerCase()) reject();
  if (result!.action !== "booking") reject();
}

// Allowlist aksi TANPA pewarisan Object.prototype (audit black-box #1):
// objek biasa membuat nama "constructor" lolos lookup dan mengembalikan
// env server. Map hanya mengenal nama yang didaftarkan eksplisit di sini.
const ACTIONS = new Map<string, (env: Env, a: Args, ip: string, hostname: string) => Promise<unknown>>(Object.entries({
  getBootstrap: (env) => sec.getBootstrap(kv(env)),
  login: (env, a, ip) => sec.login(kv(env), a.role, String(a.pin ?? ""), ip),
  setupFirstPin: (env, a, ip) => sec.setupFirstPin(kv(env), String(a.pin ?? ""), String(a.setupToken ?? ""), ip),
  logout: async (env, a) => {
    await sec.logout(kv(env), String(a.token ?? ""));
    return { ok: true };
  },
  setPin: (env, a) => sec.setPin(kv(env), String(a.token ?? ""), a.target, String(a.pin ?? "")),
  createRecoveryCode: (env, a) => sec.createRecoveryCode(kv(env), String(a.token ?? "")),
  // Kode pemulihan hanya menerbitkan sesi terbatas untuk mengatur
  // PIN baru lewat setPin; PIN baru tidak diterima di aksi ini.
  recoverPin: (env, a, ip) => sec.recoverPin(kv(env), String(a.code ?? ""), ip),
  getAppState: (env, a) => sec.getAppState(kv(env), String(a.token ?? "")),
  saveAppState: (env, a) =>
    sec.saveAppState(
      kv(env),
      String(a.token ?? ""),
      String(a.stateJson ?? ""),
      Number(a.baseVersion ?? 0),
      typeof a.baseHash === "string" ? a.baseHash : undefined,
    ),
  resetData: (env, a) => sec.resetData(kv(env), String(a.token ?? "")),
  restoreState: (env, a) => sec.restoreState(kv(env), String(a.token ?? ""), String(a.stateJson ?? "")),
  setSatusehatSecret: (env, a) =>
    sec.setSatusehatSecret(
      kv(env),
      String(a.token ?? ""),
      String(a.secret ?? ""),
      a.environment === "sandbox" || a.environment === "production" ? a.environment : undefined,
    ),
  getSatusehatStatus: (env, a) => satusehat.getSatusehatStatus(kv(env), String(a.token ?? "")),
  saveSatusehatConfig: (env, a) =>
    satusehat.saveSatusehatConfig(kv(env), String(a.token ?? ""), {
      environment: a.environment === "production" ? "production" : "sandbox",
      organizationId: String(a.organizationId ?? ""),
      clientId: String(a.clientId ?? ""),
      practitionerIhs: String(a.practitionerIhs ?? ""),
      locationId: String(a.locationId ?? ""),
    }),
  saveSatusehatPreparation: (env, a) =>
    satusehat.saveSatusehatPreparation(kv(env), String(a.token ?? ""), String(a.key ?? ""), String(a.time ?? ""), a.icd10 ?? []),
  queueSatusehat: (env, a) => satusehat.queueSatusehat(kv(env), String(a.token ?? ""), String(a.key ?? "")),
  unqueueSatusehat: (env, a) => satusehat.unqueueSatusehat(kv(env), String(a.token ?? ""), String(a.key ?? "")),
  previewSatusehat: (env, a) => satusehat.previewSatusehat(kv(env), String(a.token ?? ""), String(a.key ?? "")),
  sendSatusehat: (env, a) => satusehat.sendSatusehat(kv(env), String(a.token ?? ""), String(a.key ?? "")),
  sendSatusehatQueue: (env, a) => satusehat.sendSatusehatQueue(kv(env), String(a.token ?? "")),
  getClinicBookings: (env, a) => sec.getClinicBookings(kv(env), String(a.token ?? "")),
  getPublicBooking: async (env, a) => ({
    ...(await sec.getPublicBooking(kv(env), String(a.date ?? ""))),
    turnstileSiteKey: (env.TURNSTILE_SECRET ?? "").trim() ? (env.TURNSTILE_SITE_KEY ?? "").trim() : "",
  }),
  submitPublicBooking: async (env, a, ip, hostname) => {
    await verifyTurnstile(env, String(a["cf-turnstile-response"] ?? a.turnstileToken ?? ""), ip, hostname);
    return sec.submitPublicBooking(kv(env), {
      name: String(a.name ?? ""),
      phone: String(a.phone ?? ""),
      date: String(a.date ?? ""),
      time: String(a.time ?? ""),
      note: String(a.note ?? ""),
      website: String(a.website ?? ""),
    }, ip);
  },
  getPublicDisplay: (env, a) => sec.getPublicDisplay(kv(env), String(a.date ?? "")),
}));

// Pengalihan http -> https (audit 21 Des 2026 #12): host publik
// (workers.dev sekarang, domain sendiri nanti) yang dibuka lewat http
// dialihkan 308 ke alamat https yang sama persis (path + query utuh;
// 308 mempertahankan metode, jadi POST /actions tidak berubah jadi
// GET). Fragment (#booking) tidak pernah sampai ke sini dan peramban
// menerapkannya lagi pada alamat tujuan.
// Anti-loop: alamat yang sudah https tidak pernah dialihkan. Host
// lokal uji (localhost/127.0.0.1/::1/*.localhost) dibebaskan supaya
// uji lokal lewat http tetap jalan. Di balik proxy lokal yang
// mengakhiri TLS lalu meneruskan http, skema asal dibaca dari
// cf-visitor (dipasang Cloudflare, tidak bisa dipalsukan pengunjung
// yang lewat Cloudflare) atau, hanya bila tidak ada cf-connecting-ip
// (artinya bukan lalu lintas Cloudflare asli), dari x-forwarded-proto
// proxy lokal itu. Pengunjung Cloudflare yang memalsukan
// x-forwarded-proto tetap dialihkan karena cf-connecting-ip hadir
// dan cf-visitor tidak menyatakan https.
function isLocalHost(hostname: string): boolean {
  const h = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  return h === "localhost" || h.endsWith(".localhost") ||
    h === "127.0.0.1" || h === "::1" || h === "0.0.0.0";
}

function httpsRedirect(request: Request, url: URL): Response | null {
  if (url.protocol !== "http:" || isLocalHost(url.hostname)) return null;
  const cfVisitor = request.headers.get("cf-visitor");
  if (cfVisitor) {
    try {
      if (JSON.parse(cfVisitor)?.scheme === "https") return null;
    } catch { /* cf-visitor rusak: abaikan, pakai skema alamat */ }
  } else if (!request.headers.get("cf-connecting-ip")) {
    const forwarded = (request.headers.get("x-forwarded-proto") ?? "")
      .split(",")[0].trim().toLowerCase();
    if (forwarded === "https") return null;
  }
  const target = new URL(url.href);
  target.protocol = "https:";
  if (target.port === "80") target.port = "";
  return new Response(null, {
    status: 308,
    headers: {
      location: target.href,
      "cache-control": "no-store",
      ...SECURITY_HEADERS,
    },
  });
}

// Batas kiriman berbasis aliran (audit 21 Des 2026 #13, temuan lama
// black-box #4): badan dibaca potong demi potong dan pembacaan
// BERHENTI (aliran dibatalkan) begitu total melewati batas, walau
// tanpa Content-Length / chunked / Content-Length berbohong kecil.
// Yang ditampung tidak pernah lebih dari batas itu sendiri, jadi
// kiriman raksasa tidak menumpuk di memori. Kiriman sah di bawah
// atau tepat pada batas (termasuk cadangan besar yang wajar) dibaca
// utuh seperti sebelumnya.
const SMALL_BODY_BYTES = 65_536;
const MAX_BODY_BYTES = 22_000_000;
const MAX_CONCURRENT_LARGE_BODIES = 3;
let activeLargeBodies = 0;

const LARGE_BODY_PREFIX_RE =
  /^\s*\{\s*"action"\s*:\s*"(saveAppState|restoreState)"\s*,\s*"args"\s*:\s*\{\s*"token"\s*:\s*"([0-9a-f]{64})"/;

type BodyResult =
  | { ok: true; text: string }
  | { ok: false; status: 400 | 413 | 429; error?: string };

function readPrefixText(chunks: Uint8Array[], extra: Uint8Array, limit = 512): string {
  const out = new Uint8Array(limit);
  let pos = 0;
  for (const ch of chunks) {
    if (pos >= limit) break;
    const take = Math.min(ch.byteLength, limit - pos);
    out.set(ch.subarray(0, take), pos);
    pos += take;
  }
  if (pos < limit) {
    const take = Math.min(extra.byteLength, limit - pos);
    out.set(extra.subarray(0, take), pos);
    pos += take;
  }
  return new TextDecoder().decode(out.subarray(0, pos));
}

async function readBodyLimited(request: Request, env: Env, ipKey: string): Promise<BodyResult> {
  // Jalan pintas: Content-Length jujur yang sudah melewati batas
  // ditolak tanpa membaca badan sama sekali.
  const declared = Number(request.headers.get("content-length") ?? 0);
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES)
    return { ok: false, status: 413 };
  if (!request.body) return { ok: false, status: 400 };
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  let largeChecked = false;
  let heldSlot = false;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value || value.byteLength === 0) continue;
      total += value.byteLength;
      if (total > SMALL_BODY_BYTES && !largeChecked) {
        const prefix = readPrefixText(chunks, value, 512);
        const match = prefix.match(LARGE_BODY_PREFIX_RE);
        if (!match) {
          try { await reader.cancel(); } catch { /* aliran sudah putus */ }
          return { ok: false, status: 413 };
        }
        if (rateLimited(`besar:${ipKey}`, 60, 10 * 60_000)) {
          try { await reader.cancel(); } catch { /* aliran sudah putus */ }
          return { ok: false, status: 429, error: "Terlalu banyak kiriman besar. Tunggu beberapa menit." };
        }
        if (activeLargeBodies >= MAX_CONCURRENT_LARGE_BODIES) {
          try { await reader.cancel(); } catch { /* aliran sudah putus */ }
          return { ok: false, status: 429, error: "Layanan sedang memproses kiriman besar lain. Coba sebentar lagi." };
        }
        const role = await sec.roleForToken(kv(env), match[2]!);
        if (!role || (match[1] === "restoreState" && role !== "bidan")) {
          try { await reader.cancel(); } catch { /* aliran sudah putus */ }
          return { ok: false, status: 400, error: "Sesi tidak berlaku atau tidak berhak untuk kiriman besar." };
        }
        activeLargeBodies += 1;
        heldSlot = true;
        largeChecked = true;
      }
      if (total > MAX_BODY_BYTES) {
        // Potongan yang melewati batas tidak ditampung dan aliran
        // dibatalkan: pengirim berhenti dibaca di titik ini.
        try { await reader.cancel(); } catch { /* aliran sudah putus */ }
        return { ok: false, status: 413 };
      }
      chunks.push(value);
    }
  } catch {
    return { ok: false, status: 400 };
  } finally {
    if (heldSlot) activeLargeBodies = Math.max(0, activeLargeBodies - 1);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return { ok: true, text: new TextDecoder().decode(bytes) };
}

function json(body: unknown, status = 200, turnstile = false): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      ...securityHeaders(turnstile),
    },
  });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const tsCsp = Boolean((env.TURNSTILE_SITE_KEY ?? "").trim() && (env.TURNSTILE_SECRET ?? "").trim());
    const redirect = httpsRedirect(request, url);
    if (redirect) return redirect;
    if (url.pathname === "/actions") {
      if (request.method !== "POST") return json({ ok: false, error: "Metode tidak diizinkan." }, 405, tsCsp);
      const origin = request.headers.get("origin");
      if (origin && origin !== url.origin) return json({ ok: false, error: "Asal permintaan tidak diizinkan." }, 403, tsCsp);
      if (!(request.headers.get("content-type") ?? "").includes("application/json"))
        return json({ ok: false, error: "Kiriman tidak valid." }, 415, tsCsp);
      const ip = request.headers.get("cf-connecting-ip") ?? "tanpa-ip";
      const ipKey = sec.normalizeIpBucket(ip);
      if (rateLimited(`semua:${ipKey}`, 3000, 10 * 60_000))
        return json({ ok: false, error: "Terlalu banyak permintaan. Tunggu beberapa menit." }, 429, tsCsp);
      const body = await readBodyLimited(request, env, ipKey);
      if (!body.ok)
        return json(
          { ok: false, error: body.error ?? (body.status === 413 ? "Kiriman terlalu besar." : "Kiriman tidak valid.") },
          body.status, tsCsp,
        );
      let rawPayload: unknown;
      try {
        rawPayload = JSON.parse(body.text);
      } catch {
        return json({ ok: false, error: "Kiriman tidak valid." }, 400, tsCsp);
      }
      // Badan wajib objek JSON biasa (audit black-box #2): null, array,
      // string, dan angka ditolak 400 generik, bukan error 500.
      if (!rawPayload || typeof rawPayload !== "object" || Array.isArray(rawPayload))
        return json({ ok: false, error: "Kiriman tidak valid." }, 400, tsCsp);
      const payload = rawPayload as { action?: unknown; args?: unknown };
      if (payload.args !== undefined &&
          (!payload.args || typeof payload.args !== "object" || Array.isArray(payload.args)))
        return json({ ok: false, error: "Kiriman tidak valid." }, 400, tsCsp);
      const handler = typeof payload.action === "string" ? ACTIONS.get(payload.action) : undefined;
      if (!handler) return json({ ok: false, error: "Aksi tidak dikenal." }, 404, tsCsp);
      const action = String(payload.action);
      // Batas laju login per IP+peran, sejalan ember kunci PIN di
      // security.ts: tebakan peran satu tidak mengunci peran lain
      // dari jaringan yang sama.
      const loginRole = (payload.args as Args | undefined)?.role;
      const loginBucket = loginRole === "bidan" || loginRole === "asisten" ? loginRole : "lain";
      if (action === "login" && rateLimited(`login:${ipKey}:${loginBucket}`, 20, 10 * 60_000))
        return json({ ok: false, error: "Terlalu banyak percobaan masuk. Tunggu beberapa menit." }, 429, tsCsp);
      if (action === "submitPublicBooking" && rateLimited(`booking:${ipKey}`, 5, 10 * 60_000))
        return json({ ok: false, error: "Terlalu banyak booking dari jaringan ini. Tunggu beberapa menit." }, 429, tsCsp);
      // Batas laju aksi berat/publik lain (audit pra-deploy #6),
      // per IP per 10 menit, longgar untuk pemakaian klinik sah
      // (polling booking/display beberapa detik sekali tetap jauh
      // di bawahnya) tetapi menutup banjir kripto/penyiapan PIN
      // dan pembacaan publik berulang tanpa henti.
      const RATE_LIMITS = new Map<string, number>([
        ["setupFirstPin", 10], ["recoverPin", 20], ["setPin", 60],
        ["createRecoveryCode", 60], ["resetData", 30], ["restoreState", 30],
        ["setSatusehatSecret", 60], ["sendSatusehat", 120],
        ["sendSatusehatQueue", 60], ["saveAppState", 600],
        ["getAppState", 600], ["getClinicBookings", 900],
        ["getBootstrap", 300], ["getPublicBooking", 600],
        ["getPublicDisplay", 900],
      ]);
      const limit = RATE_LIMITS.get(action);
      if (limit !== undefined && rateLimited(`${action}:${ipKey}`, limit, 10 * 60_000))
        return json({ ok: false, error: "Terlalu banyak permintaan. Tunggu beberapa menit." }, 429, tsCsp);
      try {
        const result = await handler(env, (payload.args ?? {}) as Args, ip, url.hostname);
        return json({ ok: true, result }, 200, tsCsp);
      } catch (err) {
        // Error bisnis sengaja dilempar sebagai Error polos berbahasa
        // Indonesia (ditrace di security/satusehat/worker) atau
        // SendAborted; sisanya (TypeError/RangeError/D1/jaringan)
        // internal: catat server, jawab generik 500 tanpa detail.
        // workerd melempar error D1/SQLite sebagai Error polos:
        // pola internal itu bukan bisnis, jangan bocor ke klien.
        const internalPlain = err instanceof Error && err.constructor === Error
          && /^(?:D1_|SQLITE_|Error:\s*D1_)|SQLITE_|Network connection lost|Too many subrequests/i.test(err.message);
        const business = err instanceof Error && !internalPlain
          && (err.constructor === Error || err.name === "SendAborted");
        if (!business && !(err instanceof sec.ConflictError)) {
          console.error("actions internal error", action, err);
          return json({ ok: false, error: "Terjadi kesalahan di layanan. Coba lagi sebentar." }, 500, tsCsp);
        }
        const message = (err as Error).message;
        if (err instanceof sec.ConflictError) {
          return json({ ok: false, error: message, code: err.code }, 409, tsCsp);
        }
        return json({ ok: false, error: message }, 400, tsCsp);
      }
    }
    // Selain /actions: aset statis aplikasi tertanam di Worker.
    if (request.method !== "GET" && request.method !== "HEAD")
      return json({ ok: false, error: "Metode tidak diizinkan." }, 405, tsCsp);
    const path = url.pathname === "/" ? "/index.html" : url.pathname;
    const asset = Object.hasOwn(EMBEDDED, path) ? EMBEDDED[path] : undefined;
    if (!asset) return json({ ok: false, error: "Tidak ditemukan." }, 404, tsCsp);
    const bin = atob(asset.b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    // Cache aset berversi hash (bank-poles-web #1 bagian 4): app.js/app.css
    // yang diminta dengan ?v= cocok hash build ini boleh di-cache setahun
    // immutable; HTML dan aset tanpa penanda cocok tetap no-cache agar
    // selalu menunjuk versi terbaru. API tetap no-store di json().
    const versioned = Object.hasOwn(ASSET_VERSIONS, path) && url.searchParams.get("v") === ASSET_VERSIONS[path];
    return new Response(request.method === "HEAD" ? null : bytes, {
      headers: {
        "content-type": asset.type,
        "cache-control": versioned ? "public, max-age=31536000, immutable" : "no-cache",
        ...securityHeaders(tsCsp),
      },
    });
  },
};
