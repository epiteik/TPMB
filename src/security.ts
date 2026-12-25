// Inti keamanan server Aplikasi Bidan TPMB (20 Des 2026, perbaikan PIN
// tahap 1 sesudah audit bug hunt).
//
// Berkas ini sengaja tidak mengimpor SDK Space: ia hanya menerima antarmuka
// kunci-nilai kecil (Kv), sehingga seluruh aturan keamanan bisa diuji
// langsung dengan data samaran di luar server (server/test/security.test.ts).
// actions.ts adalah satu-satunya yang menyambungkannya ke database Space.
//
// Yang berubah dari versi sebelumnya, yang PIN-nya hanya diperiksa di
// tampilan dan state kliniknya terkirim ke siapa pun yang membuka halaman:
//
//   1. PIN Bidan/Asisten diverifikasi di SERVER. PIN yang sudah diatur
//      pemilik tetap berlaku: hash lama SHA-256 yang telanjur ada di state
//      dibungkus ulang dengan PBKDF2 (KDF lambat) + garam unik per PIN pada
//      sentuhan server pertama, lalu dihapus dari state. Pemilik tidak
//      perlu mengirim PIN-nya ke mana pun, dan hash PIN tidak pernah
//      dikirim ke klien dalam bentuk apa pun.
//   2. Sesi diterbitkan server (token acak 256 bit, server hanya menyimpan
//      hash tokennya, kedaluwarsa 12 jam). Peran selalu diturunkan dari
//      sesi itu, bukan dari kiriman klien atau sessionStorage.
//   3. Percobaan PIN salah dibatasi: 5 kali gagal mengunci peran itu
//      5 menit, kegagalan berikutnya sesudahnya mengunci lagi.
//   4. Data klinik penuh hanya untuk sesi login. Asisten ditolak server
//      untuk Pengaturan/data induk (settings selalu dipertahankan dari
//      server), PIN, secret SATUSEHAT, reset, pulihkan cadangan,
//      penghapusan data, dan tutup kasir.
//   5. #booking dan #display punya jalur publik sempit sendiri dan tidak
//      pernah menerima state klinik. Harga/kategori booking diambil dari
//      daftar tarif server, dobel slot diperiksa server, kiriman dibatasi
//      anti-spam, dan display hanya menampilkan inisial.
//   6. Catatan audit dan booking dipisah dari state yang bisa ditimpa
//      klien: audit hanya boleh bertambah, aktornya dicatat dari sesi
//      server; booking publik yang baru masuk tidak bisa terhapus oleh
//      simpan klinik yang basi.
//   7. State punya nomor versi. Simpan dari versi basi ditolak dengan
//      pesan jujur, bukan menimpa diam-diam.
//   8. Audit 21 Des 2026 #1-2: peran login dan target PIN hanya
//      bidan/asisten (nama karangan seperti "recovery"/"constructor"
//      ditolak generik, kode pemulihan tidak bisa jadi sesi klinik);
//      kode pemulihan hangus atomik sekali pakai dan sesi hasilnya
//      hanya boleh mengatur PIN Bidan baru, lalu wajib masuk normal.
//      Simpan state diklaim atomik (tulis bersyarat atas isi+versi
//      yang dibaca), yang kalah menerima penolakan konflik 409 dan
//      tidak menimbulkan efek samping apa pun.
//   9. Audit 21 Des 2026 #3-5: aturan klinis menilai keadaan akhir
//      catatan yang berubah (bukan hanya catatan baru) — MEC/No. RM,
//      total tagihan dihitung ulang dari item, dan mutasi stok
//      direkonsiliasi terhadap batch nyata termasuk urutan FEFO
//      penyerahan. Catatan lama yang tidak berubah tidak dinilai
//      ulang, jadi data lama yang belum rapi tidak mengunci kerja.
//  10. Audit 21 Des 2026 #6-11: nominal BPJS dan total tutup kasir
//      disaring dari state Asisten (nilai aslinya dipertahankan
//      server saat Asisten menyimpan, nominal klaim lama tidak bisa
//      diubah Asisten); entri audit klien hanya diterima sebagai
//      klaim modul/aksi yang dikenal lalu ditulis ulang server
//      (waktu/aktor dari sesi, tanggal mundur tidak bisa), booking
//      hanya lahir dari jalur publik dan hanya statusnya yang bisa
//      berubah dari klinik, penghitung nomor diturunkan server dari
//      data nyata, dan display publik diturunkan dari antrean nyata.
//      Penyiapan PIN pertama, pemakaian kode pemulihan, dan sesi
//      pemulihan diklaim atomik tepat satu pemenang; tebakan PIN
//      diklaim atomik per IP+peran sebelum dinilai (maksimal 5 yang
//      dinilai, kunci hanya untuk IP+peran itu); kuota sesi per
//      peran; reset mencabut semua sesi dan pengaturan awal sesudah
//      reset hanya bisa diisi Bidan.
//  11. Akar INTI 21 Des 2026 malam (#1,2,3,4,8,9,15): simpan/reset/
//      pulihkan satu klaim atomik atas semua kunci yang disentuh
//      (state, versi, bookings, audit, sesi, auth) — ditolak berarti
//      tidak ada yang tertulis; generasi sesi diperiksa di potret
//      auth yang diklaim; pulihkan lewat validasi klinis yang sama
//      dan mempertahankan booking publik yang masuk di tengah;
//      display publik hanya hari ini, inisial+nomor+status+ruangan
//      pilihan layar; PIN dua peran tidak bisa sama lewat race;
//      audit simpan ditulis server dari perubahan nyata semua menu
//      (entri klien maksimal 5 dan terikat diff); settings
//      allowlist dan nomor STR tidak diterima Asisten.
//  12. Akar D1 21 Des 2026 malam (#7 plafon 2 MB/baris): state kecil
//      tetap satu baris seperti semula; state yang melewati ambang
//      aman dipecah — logo/TTD/stempel ke kunci aset masing-masing,
//      sisa state ke potongan (chunk) berkunci sendiri dengan
//      manifest berisi jumlah potongan + sidik isi di baris state.
//      Semua potongan+aset+versi+booking+audit tetap satu klaim
//      atomik bersyarat, jadi simpan tetap semua-atau-tidak-sama-
//      sekali dan tiap baris jauh di bawah plafon D1.

export interface Kv {
  // Kunci enkripsi secret SATUSEHAT dari Workers Secret (tahap 2).
  // Kosong = simpan secret baru ditolak, tidak plaintext di D1.
  secretKey?: string;
  // Token opsional penyiapan pertama (SETUP_TOKEN) agar setupFirstPin tertutup saat deploy baru.
  setupToken?: string;
  read(key: string): Promise<string>;
  write(key: string, value: string): Promise<void>;
  // Tulis hanya bila nilai tersimpan masih persis `expected`; false bila
  // sudah berubah di tengah jalan. Dipakai klaim slot booking atomik.
  writeIfUnchanged?(key: string, expected: string, value: string): Promise<boolean>;
  // Tahap 3 audit Cloudflare: tulis banyak kunci satu transaksi D1
  // batch() — berhasil semua atau gagal semua, tidak setengah.
  writeBatch?(pairs: [string, string][]): Promise<void>;
  // Klaim bersyarat banyak kunci satu transaksi: true hanya bila
  // semua nilai lama masih persis expected dan semua tertulis.
  claimBatch?(writes: { key: string; expected: string; value: string }[]): Promise<boolean>;
}

/** Tulis banyak kunci atomik bila Kv mendukung, urut bila tidak. */
async function writeMany(kv: Kv, pairs: [string, string][]): Promise<void> {
  if (kv.writeBatch) return kv.writeBatch(pairs);
  for (const [k, v] of pairs) await kv.write(k, v);
}

/**
 * Satu pintu klaim banyak kunci (akar INTI #1): true hanya bila
 * SEMUA nilai lama masih persis expected dan semua tertulis.
 * Ditolak = tidak ada kunci berubah. Jalur utama claimBatch
 * (transaksi D1). Tanpa claimBatch, tulis bersyarat berurutan
 * dengan rollback bersyarat kunci yang sudah terlanjur tertulis
 * (rollback hanya bila nilainya masih nilai kita, jadi tulisan
 * pihak lain yang menang di tengah tidak ditimpa balik).
 */
async function claimAll(
  kv: Kv,
  writesIn: { key: string; expected: string; value: string }[],
): Promise<boolean> {
  // Kunci dobel dalam satu klaim membuat syaratnya ambigu; samakan
  // yang identik, tolak yang bertentangan tanpa menulis apa pun.
  const byKey = new Map<string, { key: string; expected: string; value: string }>();
  for (const w of writesIn) {
    const prev = byKey.get(w.key);
    if (prev && (prev.expected !== w.expected || prev.value !== w.value)) return false;
    byKey.set(w.key, w);
  }
  const writes = [...byKey.values()];
  if (kv.claimBatch) return kv.claimBatch(writes);
  if (!kv.writeIfUnchanged) {
    await writeMany(kv, writes.map((w) => [w.key, w.value] as [string, string]));
    return true;
  }
  const done: typeof writes = [];
  for (const w of writes) {
    if (w.expected === w.value) {
      // Kunci penjaga (mis. auth/generasi): cukup buktikan belum berubah.
      if ((await kv.read(w.key)) !== w.expected) {
        for (const d of done.reverse()) {
          await kv.writeIfUnchanged(d.key, d.value, d.expected).catch(() => false);
        }
        return false;
      }
      continue;
    }
    if (!(await kv.writeIfUnchanged(w.key, w.expected, w.value))) {
      for (const d of done.reverse()) {
        await kv.writeIfUnchanged(d.key, d.value, d.expected).catch(() => false);
      }
      return false;
    }
    done.push(w);
  }
  return true;
}

function parseJsonArray(raw: string): AnyRecord[] {
  try {
    return asArray(JSON.parse(raw || "[]"));
  } catch {
    return [];
  }
}

export type Role = "bidan" | "asisten";
type AnyRecord = Record<string, unknown>;

/** Satu-satunya peran sah. Nama lain dari klien tidak pernah dipercaya. */
export function isRole(v: unknown): v is Role {
  return v === "bidan" || v === "asisten";
}

/** Penolakan simpan karena data sudah berubah di tempat lain (409). */
export class ConflictError extends Error {
  readonly status = 409;
  readonly code = "KONFLIK_VERSI";
  constructor() {
    super(
      "KONFLIK_VERSI: Data sudah berubah di tab atau perangkat lain sesudah layar ini dibuka. Simpan ini ditolak supaya tidak menimpa perubahan itu. Catat perubahan terakhir Anda, muat ulang halaman, lalu masukkan lagi.",
    );
    this.name = "ConflictError";
  }
}

export const KEYS = {
  state: "tpmb_pribadi_state_v1",
  stateUpdated: "tpmb_pribadi_state_v1_updated_at",
  stateVersion: "tpmb_state_version",
  bookings: "tpmb_bookings",
  audit: "tpmb_audit_logs",
  auth: "tpmb_auth_pins",
  sessions: "tpmb_auth_sessions",
  attempts: "tpmb_auth_attempts",
  bookingLog: "tpmb_booking_submit_log",
  secret: "satusehat_client_secret",
  secretSandbox: "satusehat_client_secret_sandbox",
  secretProduction: "satusehat_client_secret_production",
  satusehatQueue: "tpmb_satusehat_queue",
  satusehatConfig: "tpmb_satusehat_config",
  // Aset gambar settings terpisah per gambar (akar D1 #7); hanya
  // terisi saat state terpecah, kosong saat state satu baris.
  assetLogo: "tpmb_asset_logo",
  assetTtd: "tpmb_asset_ttd",
  assetStamp: "tpmb_asset_stamp",
  // Proyeksi profil publik (tanpa data pasien/PHI) agar jalur publik
  // (getBootstrap, getPublicBooking, submitPublicBooking) tidak
  // membaca dan mem-parsing potongan state klinis yang besar.
  publicMeta: "tpmb_public_meta",
  // Proyeksi display publik hari ini (inisial saja), pola publicMeta.
  publicDisplay: "tpmb_public_display",
  // Penanda migrasi legacy+oversize tuntas ("base" belum bisa
  // enkripsi secret, "enc" sudah). Di D1, bukan memori, agar jalur
  // publik lintas isolate cukup 1 bacaan kecil ini.
  migrated: "tpmb_migrated_v1",
} as const;

/** Kunci potongan ke-i state terpecah (akar D1 #7). */
export function stateChunkKey(i: number): string {
  return `tpmb_state_chunk_${i}`;
}

const SESSION_TTL_MS = 12 * 60 * 60 * 1000;
// Sesi pemulihan hanya jembatan singkat untuk memasang PIN baru.
const RECOVERY_SESSION_TTL_MS = 10 * 60 * 1000;
const MAX_PIN_FAILURES = 5;
const PIN_LOCK_MS = 5 * 60 * 1000;
const PBKDF2_ITERATIONS = 100_000; // batas maksimum WebCrypto Workers
export const MAX_STATE_CHARS = 12_000_000;
// Plafon nyata D1: satu baris maksimal 2 MB. Semua baris yang kita
// tulis dijaga <= 1,5 MB supaya tidak pernah menyentuh plafon itu:
// state satu baris hanya bila <= ambang ini (byte UTF-8), potongan
// state 500 ribu karakter (karakter terlebar 3 byte = 1,5 MB),
// gambar per aset <= 1,5 juta karakter base64 ASCII, dan daftar
// audit/booking dipangkas menurut byte, bukan hanya jumlah entri.
export const MAX_ROW_BYTES = 1_500_000;
const STATE_CHUNK_CHARS = 500_000;
const MAX_STATE_CHUNKS = 40;
export const MAX_IMAGE_CHARS = 1_500_000;

// Daftar larik data klinik yang dikenal. Kunci di luar daftar ini (dan di
// luar settings/queueDisplay) dibuang saat validasi, jadi kiriman berbentuk
// aneh tidak bisa menyelundupkan apa pun ke dalam state.
const ARRAY_KEYS = [
  "patients", "queues", "bpjsClaims", "visits", "ancRecords", "deliveries",
  "nifasRecords", "kbRecords", "immunizations", "coldChainLogs",
  "kipiRecords", "stuntingRecords", "kpspRecords", "labRecords", "usgRecords",
  "ivaRecords", "sadanisRecords", "wellnessRecords", "pharmacyBatches",
  "ePrescriptions", "stockMovements", "stockOpnameLogs", "invoices",
  "shiftClosings", "letters",
] as const;

const IMAGE_KEYS = ["logoDataUrl", "ttdDataUrl", "stampDataUrl"] as const;
// Hanya gambar raster base64. SVG sengaja ditolak karena bisa membawa skrip,
// dan dataURL dari cadangan lama yang tidak memenuhi pola ini dikosongkan.
const SAFE_IMAGE_DATA_URL =
  /^data:image\/(?:png|jpeg|gif|webp);base64,[A-Za-z0-9+/]+={0,2}$/;

function asRecord(v: unknown): AnyRecord {
  return v && typeof v === "object" && !Array.isArray(v)
    ? (v as AnyRecord)
    : {};
}
function asArray(v: unknown): AnyRecord[] {
  return Array.isArray(v) ? v.filter((x) => x && typeof x === "object" && !Array.isArray(x)) as AnyRecord[] : [];
}
function str(v: unknown): string {
  return typeof v === "string" ? v : "";
}

// ---------------------------------------------------------------- kripto

const enc = new TextEncoder();

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes).map((b) => b.toString(16).padStart(2, "0")).join("");
}
function randomHex(byteCount: number): string {
  const bytes = new Uint8Array(byteCount);
  crypto.getRandomValues(bytes);
  return toHex(bytes);
}
async function sha256Hex(text: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", enc.encode(text));
  return toHex(new Uint8Array(buf));
}
async function pbkdf2Hex(secret: string, saltHex: string, iterations: number): Promise<string> {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), "PBKDF2", false, ["deriveBits"]);
  const salt = new Uint8Array(saltHex.match(/../g)?.map((h) => parseInt(h, 16)) ?? []);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt, iterations },
    key,
    256,
  );
  return toHex(new Uint8Array(bits));
}
function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

// Catatan PIN tersimpan. `scheme: "legacy"` berarti bahan PBKDF2-nya adalah
// hash SHA-256 lama dari PIN (hasil migrasi otomatis, PIN tidak berubah);
// `scheme: "pin"` berarti bahannya PIN itu sendiri (PIN yang diatur atau
// diganti sesudah perbaikan ini). Kode pemulihan memakai bentuk yang sama.
interface PinRecord {
  scheme: "pin" | "legacy";
  salt: string;
  iterations: number;
  hash: string;
}
interface AuthStore {
  bidan?: PinRecord;
  asisten?: PinRecord;
  recovery?: PinRecord;
  // Generasi PIN per peran (audit pra-deploy #4): naik tiap PIN
  // diganti/dihapus. Sesi membawa generasi saat diterbitkan; sesi
  // generasi lama tidak berlaku lagi, termasuk login PIN lama yang
  // baru selesai diverifikasi sesudah PIN berganti.
  gen?: Partial<Record<Role, number>>;
}

/**
 * Salinan auth hanya dengan kunci yang dikenal. Kunci karangan yang
 * telanjur tersimpan dari celah lama (mis. peran buatan lewat target
 * PIN bebas) ikut terbuang pada penulisan auth berikutnya.
 */
function pickAuth(auth: AuthStore): AuthStore {
  const out: AuthStore = {};
  if (auth.bidan) out.bidan = auth.bidan;
  if (auth.asisten) out.asisten = auth.asisten;
  if (auth.recovery) out.recovery = auth.recovery;
  if (auth.gen) {
    out.gen = {};
    for (const r of ["bidan", "asisten"] as Role[]) {
      const g = Number(auth.gen[r]) || 0;
      if (g > 0) out.gen[r] = Math.floor(g);
    }
  }
  return out;
}

async function makePinRecord(secret: string, scheme: "pin" | "legacy"): Promise<PinRecord> {
  const salt = randomHex(16);
  return {
    scheme,
    salt,
    iterations: PBKDF2_ITERATIONS,
    hash: await pbkdf2Hex(secret, salt, PBKDF2_ITERATIONS),
  };
}
async function verifyPinRecord(rec: PinRecord | undefined, pin: string): Promise<boolean> {
  if (!rec || !pin || typeof rec.salt !== "string" || typeof rec.hash !== "string") return false;
  // Hash lama klien: SHA-256("tpmb_pin_v1:" + PIN), persis store.ts sumber.
  const material = rec.scheme === "legacy" ? await sha256Hex(`tpmb_pin_v1:${pin}`) : pin;
  const derived = await pbkdf2Hex(material, rec.salt, rec.iterations || PBKDF2_ITERATIONS);
  return constantTimeEqual(derived, rec.hash);
}

// ------------------------------------------------- state, migrasi, skema

async function readJson<T>(kv: Kv, key: string, fallback: T): Promise<T> {
  const raw = await kv.read(key);
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

/**
 * Pindahkan data sensitif keluar dari state lama, sekali, di server.
 * Hash PIN lama dibungkus PBKDF2, secret SATUSEHAT yang telanjur di state
 * pindah ke kunci servernya, booking dan audit pindah ke kunci tersendiri.
 * Aman dijalankan berulang: kunci yang sudah ada tidak pernah ditimpa.
 */
/** true bila migrasi legacy benar-benar tuntas (boleh ditandai). */
async function ensureLegacyMigrated(kv: Kv): Promise<boolean> {
  const [authRaw, bookingsRaw, auditRaw, stateRaw] = await Promise.all([
    kv.read(KEYS.auth), kv.read(KEYS.bookings), kv.read(KEYS.audit), kv.read(KEYS.state),
  ]);

  let state: AnyRecord = {};
  if (stateRaw && parseManifest(stateRaw)) {
    // State terpecah: isi settings ada di potongan. Rakit hanya
    // bila ada yang mungkin dibersihkan (secret legacy sesudah
    // kunci enkripsi dipasang, atau kunci lama belum ada), supaya
    // jalur publik tidak membaca potongan dua kali tanpa perlu.
    const storedSecretPeek = await kv.read(KEYS.secret);
    const canEncryptPeek = (kv.secretKey ?? "").trim().length >= 32;
    if (canEncryptPeek || storedSecretPeek || !authRaw || !bookingsRaw || !auditRaw) {
      state = (await readStateSnapshot(kv)).state;
    }
  } else if (stateRaw) {
    try {
      state = asRecord(JSON.parse(stateRaw));
    } catch {
      state = {};
    }
  }
  const settings = asRecord(state["settings"]);
  let stateDirty = false;

  // Secret legacy plaintext (akar klinis #18): dimigrasi terenkripsi
  // begitu kunci enkripsi tersedia, walau migrasi auth/booking/audit
  // sudah selesai. Tanpa kunci tidak pernah dibuat salinan plaintext
  // baru; secret lama dibiarkan di tempatnya sampai kunci dipasang.
  const satusehatLegacy = asRecord(settings["satusehat"]);
  const legacySecret = str(satusehatLegacy["clientSecret"]);
  const storedSecret = await kv.read(KEYS.secret);
  const canEncrypt = (kv.secretKey ?? "").trim().length >= 32;
  if (canEncrypt && storedSecret && !storedSecret.startsWith(SECRET_ENC_PREFIX)) {
    await kv.write(KEYS.secret, await encryptSatusehatSecret(kv, storedSecret));
  } else if (canEncrypt && !storedSecret && legacySecret) {
    await kv.write(KEYS.secret, await encryptSatusehatSecret(kv, legacySecret));
  }
  if ((canEncrypt || storedSecret)
    && (legacySecret || satusehatLegacy["clientSecretSet"] !== undefined
      || satusehatLegacy["clientSecretMasked"] !== undefined)) {
    for (const k of ["clientSecret", "clientSecretSet", "clientSecretMasked"]) {
      delete satusehatLegacy[k];
    }
    settings["satusehat"] = satusehatLegacy;
    stateDirty = true;
  }
  if (authRaw && bookingsRaw && auditRaw) {
    if (stateDirty && stateRaw) {
      state["settings"] = settings;
      // Jangan menimpa simpan klinik bersamaan; sisa legacy di state
      // dibersihkan lagi pada panggilan berikutnya. Lewat rencana
      // terpecah supaya baris hasil tidak pernah melewati plafon.
      // Kalah balapan = belum tuntas, jangan ditandai selesai.
      return writeStateConditional(kv, stateRaw, state);
    }
    return true;
  }

  if (!authRaw) {
    const legacy = asRecord(settings["auth"]);
    const auth: AuthStore = {};
    const bidanHash = str(legacy["bidanPinHash"]);
    const asistenHash = str(legacy["asistenPinHash"]);
    if (/^[0-9a-f]{64}$/i.test(bidanHash)) {
      auth.bidan = await makePinRecord(bidanHash.toLowerCase(), "legacy");
    }
    if (/^[0-9a-f]{64}$/i.test(asistenHash)) {
      auth.asisten = await makePinRecord(asistenHash.toLowerCase(), "legacy");
    }
    await kv.write(KEYS.auth, JSON.stringify(auth));
  }
  if (settings["auth"] !== undefined) {
    delete settings["auth"];
    stateDirty = true;
  }

  if (Object.keys(settings).length && settings["satusehat"] !== undefined) {
    settings["satusehat"] = satusehatLegacy;
  }

  if (!bookingsRaw) {
    await kv.write(KEYS.bookings, bookingsJson(asArray(state["bookings"])));
  }
  if (!auditRaw) {
    await kv.write(KEYS.audit, auditJson(asArray(state["auditLogs"])));
  }
  if (state["bookings"] !== undefined || state["auditLogs"] !== undefined) {
    delete state["bookings"];
    delete state["auditLogs"];
    stateDirty = true;
  }

  if (stateDirty && stateRaw) {
    state["settings"] = settings;
    return writeStateConditional(kv, stateRaw, state);
  }
  return true;
}

/**
 * Migrasi bentuk simpan (akar D1 #7): baris state lama satu baris
 * yang melewati ambang aman dipecah jadi manifest+potongan+aset
 * dalam satu klaim bersyarat atas isi persis yang dibaca. Yang
 * kalah balapan membaca ulang; bentuk yang sudah terpecah/kecil
 * tidak disentuh. Isi tidak berubah, hanya tempatnya.
 */
/** true bila bentuk state sudah aman (kecil/terpecah), boleh ditandai. */
async function migrateOversizeState(kv: Kv): Promise<boolean> {
  for (let attempt = 0; attempt < 10; attempt++) {
    const raw = await kv.read(KEYS.state);
    if (!raw || parseManifest(raw) || fitsRow(raw)) return true;
    const state = parseStateRaw(raw);
    if (Object.keys(state).length === 0) return false;
    if (await writeStateConditional(kv, raw, state)) return true;
    await new Promise((r) => setTimeout(r, Math.random() * 4));
  }
  return false;
}

export async function ensureMigrated(kv: Kv): Promise<void> {
  const marker = await kv.read(KEYS.migrated);
  const canEncrypt = (kv.secretKey ?? "").trim().length >= 32;
  if (marker === "enc") return;
  if (marker === "base" && !canEncrypt) return;
  // Belum ditandai, atau "base" dan kunci enkripsi baru dipasang:
  // migrasi penuh (termasuk secret legacy plaintext) tetap jalan.
  const legacyDone = await ensureLegacyMigrated(kv);
  const oversizeDone = await migrateOversizeState(kv);
  if (legacyDone && oversizeDone) {
    await kv.write(KEYS.migrated, canEncrypt ? "enc" : "base");
  }
}

function sanitizeValue(v: unknown, depth: number): unknown {
  if (v === null || typeof v === "boolean") return v;
  if (typeof v === "number") return Number.isFinite(v) ? v : 0;
  if (typeof v === "string") return v.length > 1_000_000 ? v.slice(0, 1_000_000) : v;
  if (depth > 12) throw new Error("Data terlalu dalam bersarang, kiriman ditolak.");
  if (Array.isArray(v)) {
    if (v.length > 20_000) throw new Error("Daftar data terlalu besar, kiriman ditolak.");
    return v.map((x) => sanitizeValue(x, depth + 1));
  }
  if (typeof v === "object") {
    const out: AnyRecord = {};
    for (const [k, val] of Object.entries(v as AnyRecord)) {
      if (k === "__proto__" || k === "constructor" || k === "prototype") continue;
      out[k] = sanitizeValue(val, depth + 1);
    }
    return out;
  }
  return undefined;
}

/**
 * Validasi skema state kiriman. Bukan sekadar "JSON objek": settings harus
 * objek, tiap larik klinik yang dikenal harus berisi objek, gambar logo/
 * TTD/stempel harus dataURL raster yang aman, dan auth/secret selalu
 * dibuang karena keduanya bukan urusan klien lagi.
 */
export function validateState(raw: unknown): {
  state: AnyRecord;
  bookings: AnyRecord[];
  auditLogs: AnyRecord[];
} {
  const root = asRecord(raw);
  if (!root || Object.keys(root).length === 0 || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error("State aplikasi tidak valid (bukan objek data TPMB).");
  }
  if (root["settings"] !== undefined && (typeof root["settings"] !== "object" || Array.isArray(root["settings"]) || root["settings"] === null)) {
    throw new Error("State aplikasi tidak valid (pengaturan bukan objek).");
  }
  const state: AnyRecord = {};
  // Allowlist settings (akar INTI #15): kunci karangan di luar
  // daftar layar Pengaturan dibuang, bukan disimpan. Daftar ini
  // persis kolom defaultState tampilan + konfigurasi SATUSEHAT.
  const rawSettingsIn = asRecord(root["settings"]);
  const rawSettings = asRecord(sanitizeValue(rawSettingsIn, 0));
  const SETTINGS_KEYS = [
    "practiceName", "bidanName", "sipb", "str", "assistantName", "phone",
    "address", "city", "schedule", "letterNumberFormat", "bookingSlots",
    "qrisStatic", "logoDataUrl", "ttdDataUrl", "stampDataUrl",
    "tariffs", "drugCatalog", "vaccines",
  ];
  const settings: AnyRecord = {};
  for (const k of SETTINGS_KEYS) {
    if (rawSettings[k] !== undefined) settings[k] = rawSettings[k];
  }
  const rawSatusehat = asRecord(rawSettings["satusehat"]);
  const satusehat: AnyRecord = {};
  for (const k of ["environment", "organizationId", "clientId", "practitionerIhs", "locationId"]) {
    if (rawSatusehat[k] !== undefined) satusehat[k] = rawSatusehat[k];
  }
  settings["satusehat"] = satusehat;
  // Gambar dibaca dari kiriman mentah (sanitizeValue memotong string
  // >1 juta karakter dan akan merusak gambar sah), lalu dinilai
  // tegas: terlalu besar/tidak valid ditolak ramah sebelum simpan,
  // bukan dikosongkan diam-diam (akar D1 #7).
  const IMAGE_LABELS: Record<string, string> = {
    logoDataUrl: "Logo praktik", ttdDataUrl: "Tanda tangan bidan",
    stampDataUrl: "Stempel praktik",
  };
  for (const k of IMAGE_KEYS) {
    const v = str(rawSettingsIn[k]);
    if (v && (v.length > MAX_IMAGE_CHARS || !SAFE_IMAGE_DATA_URL.test(v))) {
      throw new Error(
        `Gambar ${IMAGE_LABELS[k]} terlalu besar atau tidak valid. Unggah gambar PNG/JPG yang lebih kecil (maksimal sekitar 1 MB), lalu simpan lagi.`,
      );
    }
    settings[k] = v;
  }
  for (const k of ["tariffs", "drugCatalog", "vaccines", "bookingSlots"]) {
    if (settings[k] !== undefined && !Array.isArray(settings[k])) {
      throw new Error(`State aplikasi tidak valid (${k} bukan daftar).`);
    }
  }
  state["settings"] = settings;
  state["queueDisplay"] = asRecord(sanitizeValue(asRecord(root["queueDisplay"]), 0));
  // Penghitung nomor urut: hanya angka tak-negatif yang diterima, dan
  // nilainya diturunkan ulang server dari data nyata (deriveCounters).
  const rawCounters = asRecord(root["counters"]);
  const queueByDate: Record<string, number> = {};
  for (const [k, v] of Object.entries(asRecord(rawCounters["queueByDate"]))) {
    if (/^\d{4}-\d{2}-\d{2}$/.test(k)) queueByDate[k] = Math.max(0, Math.floor(Number(v) || 0));
  }
  state["counters"] = {
    noRM: Math.max(0, Math.floor(Number(rawCounters["noRM"]) || 0)),
    invoice: Math.max(0, Math.floor(Number(rawCounters["invoice"]) || 0)),
    queueByDate,
  };

  for (const k of ARRAY_KEYS) {
    const v = root[k];
    if (v === undefined) {
      state[k] = [];
      continue;
    }
    if (!Array.isArray(v) || v.some((x) => !x || typeof x !== "object" || Array.isArray(x))) {
      throw new Error(`State aplikasi tidak valid (${k} harus daftar catatan).`);
    }
    state[k] = sanitizeValue(v, 0);
  }
  const extra = (k: string): AnyRecord[] => {
    const v = root[k];
    if (v === undefined) return [];
    if (!Array.isArray(v) || v.some((x) => !x || typeof x !== "object" || Array.isArray(x))) {
      throw new Error(`State aplikasi tidak valid (${k} harus daftar catatan).`);
    }
    return sanitizeValue(v, 0) as AnyRecord[];
  };
  return { state, bookings: extra("bookings"), auditLogs: extra("auditLogs") };
}

function parseStateRaw(raw: string): AnyRecord {
  if (!raw) return {};
  try {
    return asRecord(JSON.parse(raw));
  } catch {
    return {};
  }
}

// ------------------------------------------------- penyimpanan terpecah
// Akar D1 #7. Dua bentuk baris KEYS.state:
//  - satu baris: JSON state utuh (gambar di dalam settings), hanya
//    bila <= MAX_ROW_BYTES. Bentuk lama, tetap dipakai state kecil.
//  - manifest: {"__tpmbChunks":2,"count":N,"len":L,"hash":H} dan
//    sisa state (gambar dikosongkan) terpotong STATE_CHUNK_CHARS
//    karakter per kunci tpmb_state_chunk_i; gambar hidup di kunci
//    asetnya masing-masing. Baca = gabung potongan, periksa panjang
//    + sidik isi, suntik gambar kembali ke settings, jadi seluruh
//    aturan di atas lapisan ini melihat state yang sama persis.
const ASSET_KEY_OF: Record<(typeof IMAGE_KEYS)[number], string> = {
  logoDataUrl: KEYS.assetLogo,
  ttdDataUrl: KEYS.assetTtd,
  stampDataUrl: KEYS.assetStamp,
};

function byteLen(text: string): number {
  return enc.encode(text).length;
}
/** true bila byte UTF-8 teks <= MAX_ROW_BYTES, tanpa encode sia-sia. */
function fitsRow(text: string): boolean {
  if (text.length > MAX_ROW_BYTES) return false;
  if (text.length * 3 <= MAX_ROW_BYTES) return true;
  return byteLen(text) <= MAX_ROW_BYTES;
}

interface StateManifest { count: number; len: number; hash: string }
function parseManifest(raw: string): StateManifest | null {
  if (!raw.startsWith('{"__tpmbChunks":')) return null;
  try {
    const m = asRecord(JSON.parse(raw));
    const count = Number(m["count"]) || 0;
    if (m["__tpmbChunks"] !== 2 || count < 1 || count > MAX_STATE_CHUNKS
      || typeof m["hash"] !== "string") return null;
    return { count, len: Number(m["len"]) || 0, hash: m["hash"] };
  } catch {
    return null;
  }
}

export interface StateSnapshot {
  /** Nilai persis baris KEYS.state (JSON utuh atau manifest). */
  raw: string;
  /** State utuh hasil gabungan, gambar sudah di settings. */
  state: AnyRecord;
  chunked: boolean;
  /** Nilai kunci potongan yang terbaca (untuk syarat klaim tulis). */
  chunkValues: string[];
  /** Nilai persis kunci aset (untuk syarat klaim tulis). */
  assetValues: Record<string, string>;
}

/**
 * Baca state utuh dari bentuk mana pun. Potongan hilang/rusak =
 * galat jelas, bukan state kosong diam-diam yang lalu menimpa data.
 * assets membatasi kunci gambar yang dibaca (jalur publik/
 * SATUSEHAT tidak butuh gambar; Asisten hanya logo, tidak pernah
 * TTD/stempel).
 */
async function readStateSnapshot(
  kv: Kv,
  opts: { assets?: readonly (typeof IMAGE_KEYS)[number][]; forWrite?: boolean } = {},
): Promise<StateSnapshot> {
  const raw = await kv.read(KEYS.state);
  const manifest = parseManifest(raw);
  const assetKeys = IMAGE_KEYS.map((k) => ASSET_KEY_OF[k]);
  // Hanya potongan yang disebut manifest yang dibaca: invarian
  // bentuk terpecah adalah potongan di luar count selalu kosong
  // (rencana tulis/reset membersihkannya dalam klaim yang sama),
  // dan membaca 40 kunci tiap simpan membuang jatah permintaan
  // D1. Kunci aset selalu dibaca jalur tulis untuk syarat klaim.
  const chunkCount = manifest?.count ?? 0;
  const [chunkValues, assetRaw] = await Promise.all([
    Promise.all(Array.from({ length: chunkCount }, (_, i) => kv.read(stateChunkKey(i)))),
    opts.forWrite
      ? Promise.all(assetKeys.map((k) => kv.read(k)))
      : Promise.all(IMAGE_KEYS.map((k) =>
          opts.assets && !opts.assets.includes(k) ? Promise.resolve("") : kv.read(ASSET_KEY_OF[k]))),
  ]);
  const assetValues: Record<string, string> = {};
  IMAGE_KEYS.forEach((k, i) => { assetValues[k] = assetRaw[i] ?? ""; });
  if (!manifest) {
    return { raw, state: parseStateRaw(raw), chunked: false, chunkValues, assetValues };
  }
  const joined = chunkValues.slice(0, manifest.count).join("");
  if (joined.length !== manifest.len || (await sha256Hex(joined)) !== manifest.hash) {
    throw new Error("Data tersimpan tidak utuh dan tidak bisa dibaca. Jangan simpan apa pun; hubungi pengelola untuk memulihkan dari cadangan.");
  }
  const state = parseStateRaw(joined);
  const settings = asRecord(state["settings"]);
  for (const k of IMAGE_KEYS) {
    if (!opts.assets || opts.assets.includes(k)) settings[k] = assetValues[k] ?? "";
  }
  state["settings"] = settings;
  return { raw, state, chunked: true, chunkValues, assetValues };
}

async function loadState(kv: Kv, opts: { assets?: readonly (typeof IMAGE_KEYS)[number][] } = {}): Promise<AnyRecord> {
  return (await readStateSnapshot(kv, opts)).state;
}
async function loadVersion(kv: Kv): Promise<number> {
  return Number((await kv.read(KEYS.stateVersion)) || 0) || 0;
}

type ClaimWrite = { key: string; expected: string; value: string };

/**
 * Rencana tulis state berikutnya sebagai daftar klaim bersyarat
 * atas potret yang dibaca. Hanya kunci yang berubah yang ditulis;
 * potongan/aset sisa bentuk lama dikosongkan dalam klaim yang sama,
 * jadi tidak ada sisa yang bisa bangkit lagi. nextRaw adalah nilai
 * baris state sesudahnya (dasar sidik simpan berikutnya).
 */
async function planStateWrites(
  kv: Kv,
  snap: StateSnapshot,
  nextState: AnyRecord,
): Promise<{ writes: ClaimWrite[]; nextRaw: string }> {
  const fullRaw = JSON.stringify(nextState);
  const writes: ClaimWrite[] = [];
  if (fitsRow(fullRaw)) {
    writes.push({ key: KEYS.state, expected: snap.raw, value: fullRaw });
    snap.chunkValues.forEach((v, i) => {
      if (v) writes.push({ key: stateChunkKey(i), expected: v, value: "" });
    });
    for (const k of IMAGE_KEYS) {
      if (snap.assetValues[k]) {
        writes.push({ key: ASSET_KEY_OF[k], expected: snap.assetValues[k]!, value: "" });
      }
    }
    return { writes, nextRaw: fullRaw };
  }
  const settings = asRecord(nextState["settings"]);
  const stored: AnyRecord = {
    ...nextState,
    settings: { ...settings, logoDataUrl: "", ttdDataUrl: "", stampDataUrl: "" },
  };
  const restRaw = JSON.stringify(stored);
  const chunks: string[] = [];
  // Batas potongan tidak boleh membelah pasangan surrogate emoji:
  // separuh pasangan yang tersimpan sendiri rusak jadi karakter
  // pengganti di D1 dan gabungannya tidak identik lagi. Geser
  // batas mundur satu karakter; gabungan tetap persis restRaw.
  for (let start = 0; start < restRaw.length;) {
    let end = Math.min(start + STATE_CHUNK_CHARS, restRaw.length);
    if (end < restRaw.length) {
      const last = restRaw.charCodeAt(end - 1);
      if (last >= 0xd800 && last <= 0xdbff) end -= 1;
    }
    chunks.push(restRaw.slice(start, end));
    start = end;
  }
  if (chunks.length > MAX_STATE_CHUNKS) {
    throw new Error("Data terlalu besar untuk disimpan sekaligus. Hubungi pengelola sebelum melanjutkan.");
  }
  const manifest = JSON.stringify({
    __tpmbChunks: 2, count: chunks.length, len: restRaw.length,
    hash: await sha256Hex(restRaw),
  });
  writes.push({ key: KEYS.state, expected: snap.raw, value: manifest });
  for (let i = 0; i < chunks.length; i++) {
    const chunk = chunks[i]!;
    // Potongan di luar manifest lama tidak terbaca di snap; sisa
    // lama di kunci itu (mis. sesudah reset/penyusutan) dibaca di
    // sini sebagai syarat klaim, jadi simpan yang membesar
    // menimpa sisa itu, bukan gagal klaim selamanya.
    const expected = i < snap.chunkValues.length
      ? snap.chunkValues[i]!
      : await kv.read(stateChunkKey(i));
    if (expected !== chunk) writes.push({ key: stateChunkKey(i), expected, value: chunk });
  }
  snap.chunkValues.forEach((v, i) => {
    if (i >= chunks.length && v) writes.push({ key: stateChunkKey(i), expected: v, value: "" });
  });
  for (const k of IMAGE_KEYS) {
    const value = str(settings[k]);
    const expected = snap.assetValues[k] ?? "";
    if (expected !== value) writes.push({ key: ASSET_KEY_OF[k], expected, value });
  }
  return { writes, nextRaw: manifest };
}

/** Tulis state hanya bila barisnya masih persis expectedRaw. */
async function writeStateConditional(
  kv: Kv,
  expectedRaw: string,
  state: AnyRecord,
): Promise<boolean> {
  const snap = await readStateSnapshot(kv, { forWrite: true });
  if (snap.raw !== expectedRaw) return false;
  const plan = await planStateWrites(kv, snap, state);
  return claimAll(kv, plan.writes);
}

/**
 * Daftar audit/booking satu baris: retensi jumlah entri saja tidak
 * cukup (10.000 entri audit bisa melewati 2 MB), jadi pangkas juga
 * menurut byte, entri terbaru dipertahankan. Booking yang menunggu
 * tidak pernah dipangkas; yang dipangkas riwayatnya.
 */
function fitListJson(list: AnyRecord[], maxEntries: number): string {
  let kept = list.slice(0, maxEntries);
  let raw = JSON.stringify(kept);
  while (kept.length > 1 && byteLen(raw) > MAX_ROW_BYTES) {
    kept = kept.slice(0, Math.max(1, Math.floor(kept.length * (MAX_ROW_BYTES / byteLen(raw)) * 0.95)));
    raw = JSON.stringify(kept);
  }
  return raw;
}
const MAX_PUBLIC_AUDIT = 500;
function auditJson(list: AnyRecord[]): string {
  // Batasi entri publik (paling baru dipertahankan) agar banjir booking tidak mengusir audit staf.
  let publikCount = 0;
  const kept: AnyRecord[] = [];
  for (const e of list) {
    if (kept.length >= 10_000) break;
    if (e["actorRole"] === "publik") {
      if (publikCount >= MAX_PUBLIC_AUDIT) continue;
      publikCount++;
    }
    kept.push(e);
  }
  let raw = JSON.stringify(kept);
  while (publikCount > 0 && byteLen(raw) > MAX_ROW_BYTES) {
    let drop = Math.max(1, Math.min(publikCount, Math.ceil(publikCount * 0.25)));
    publikCount -= drop;
    for (let i = kept.length - 1; i >= 0 && drop > 0; i--) {
      if (kept[i]!["actorRole"] === "publik") {
        kept.splice(i, 1);
        drop--;
      }
    }
    raw = JSON.stringify(kept);
  }
  if (byteLen(raw) > MAX_ROW_BYTES) {
    return fitListJson(kept, 10_000);
  }
  return raw;
}
// Booking menunggu tidak pernah dipangkas diam-diam, jadi pintu
// masuknya yang dibatasi: jumlah menunggu dan ukuran baris hasil
// diperiksa sebelum menulis, penolakan ramah sebelum plafon D1.
export const MAX_PENDING_BOOKINGS = 2_000;
function bookingsJson(list: AnyRecord[]): string {
  // Urutan daftar dipertahankan; yang dibuang riwayat tertua
  // (dari belakang), booking menunggu tidak pernah dibuang.
  let kept = list;
  let history = kept.filter((b) => b["status"] !== "menunggu").length;
  if (history > 5_000) {
    let drop = history - 5_000;
    kept = [...kept].reverse().filter((b) => {
      if (drop > 0 && b["status"] !== "menunggu") { drop--; return false; }
      return true;
    }).reverse();
    history = 5_000;
  }
  let raw = JSON.stringify(kept);
  while (history > 0 && byteLen(raw) > MAX_ROW_BYTES) {
    let drop = Math.max(1, Math.floor(history * 0.2));
    history -= drop;
    kept = [...kept].reverse().filter((b) => {
      if (drop > 0 && b["status"] !== "menunggu") { drop--; return false; }
      return true;
    }).reverse();
    raw = JSON.stringify(kept);
  }
  return raw;
}

// -------------------------------------------------------- sesi & batas

interface SessionRecord {
  tokenHash: string;
  role: Role;
  // "recovery": sesi jembatan dari kode pemulihan, hanya boleh
  // mengatur PIN Bidan baru. Tanpa scope = sesi klinik biasa.
  scope?: "clinic" | "recovery";
  gen?: number;
  createdAt: number;
  expiresAt: number;
}
interface AttemptRecord {
  // Percobaan yang sudah diklaim dalam jendela ini (termasuk yang
  // sedang dinilai), bukan hanya yang sudah terbukti salah.
  attempts: number;
  windowStart: number;
  lockedUntil: number;
}

// Kuota sesi per peran (audit #10): login Asisten berulang hanya
// mengusir sesi Asisten tertua, tidak pernah sesi Bidan, begitu
// pula sebaliknya. Sesi pemulihan selalu tunggal.
const MAX_SESSIONS_PER_ROLE = 20;

/**
 * Baca-ubah-tulis bersyarat atas satu kunci: perubahan dihitung dari
 * isi persis yang dibaca, dan hanya ditulis bila isi itu belum
 * berubah; yang kalah membaca ulang dan menghitung lagi. Inilah
 * klaim atomik untuk sesi, penghitung tebakan PIN, dan catatan PIN
 * (audit #8-10). `fn` boleh melempar untuk menolak tanpa menulis,
 * atau mengembalikan next=null untuk tidak menulis apa pun.
 */
async function mutateKey<T>(
  kv: Kv,
  key: string,
  fn: (raw: string) => { next: string | null; result: T },
): Promise<T> {
  for (let attempt = 0; attempt < 60; attempt++) {
    const raw = await kv.read(key);
    const { next, result } = fn(raw);
    if (next === null || next === raw) return result;
    const claimed = kv.writeIfUnchanged
      ? await kv.writeIfUnchanged(key, raw, next)
      : (await kv.write(key, next), true);
    if (claimed) return result;
    // Jeda acak kecil supaya yang berebut tidak bertabrakan beruntun.
    await new Promise((r) => setTimeout(r, Math.random() * 4));
  }
  throw new Error("Permintaan sedang ramai. Coba lagi sebentar.");
}

function parseSessions(raw: string): SessionRecord[] {
  let list: unknown = [];
  try {
    list = JSON.parse(raw || "[]");
  } catch {
    list = [];
  }
  const now = Date.now();
  return (Array.isArray(list) ? list : []).filter(
    (s): s is SessionRecord =>
      Boolean(s) && typeof s === "object" && !Array.isArray(s)
      && typeof (s as SessionRecord).tokenHash === "string"
      && (s as SessionRecord).expiresAt > now,
  );
}

/** Terapkan kuota per peran+ruang lingkup, buang yang tertua. */
function capSessions(sessions: SessionRecord[]): SessionRecord[] {
  const groups = new Map<string, SessionRecord[]>();
  for (const s of sessions) {
    const key = `${s.role}:${s.scope ?? "clinic"}`;
    groups.set(key, [...(groups.get(key) ?? []), s]);
  }
  const kept = new Set<SessionRecord>();
  for (const [key, list] of groups) {
    const max = key.endsWith(":recovery") ? 1 : MAX_SESSIONS_PER_ROLE;
    for (const s of [...list].sort((a, b) => a.createdAt - b.createdAt).slice(-max)) {
      kept.add(s);
    }
  }
  return sessions.filter((s) => kept.has(s));
}

async function loadSessions(kv: Kv): Promise<SessionRecord[]> {
  return parseSessions(await kv.read(KEYS.sessions));
}

async function mutateSessions<T>(
  kv: Kv,
  fn: (sessions: SessionRecord[]) => { next: SessionRecord[] | null; result: T },
): Promise<T> {
  return mutateKey(kv, KEYS.sessions, (raw) => {
    const { next, result } = fn(parseSessions(raw));
    return { next: next === null ? null : JSON.stringify(capSessions(next)), result };
  });
}

async function issueSession(
  kv: Kv,
  role: Role,
  opts: { scope?: "clinic" | "recovery"; ttlMs?: number; replaceAll?: boolean; gen?: number } = {},
): Promise<{ token: string; expiresAt: number }> {
  const token = randomHex(32);
  const now = Date.now();
  const ttlMs = opts.ttlMs ?? SESSION_TTL_MS;
  const record: SessionRecord = {
    tokenHash: await sha256Hex(token),
    role,
    ...(opts.scope ? { scope: opts.scope } : {}),
    ...(opts.gen ? { gen: opts.gen } : {}),
    createdAt: now,
    expiresAt: now + ttlMs,
  };
  await mutateSessions(kv, (sessions) => ({
    next: [...(opts.replaceAll ? [] : sessions), record],
    result: null,
  }));
  return { token, expiresAt: now + ttlMs };
}

/** Catatan sesi dari token, apa pun ruang lingkupnya; null bila tak dikenal. */
async function sessionForToken(kv: Kv, token: string): Promise<SessionRecord | null> {
  if (!token || !/^[0-9a-f]{64}$/.test(token)) return null;
  const hash = await sha256Hex(token);
  const found = (await loadSessions(kv)).find(
    (s) => typeof s.tokenHash === "string" && constantTimeEqual(s.tokenHash, hash),
  );
  return found ?? null;
}

/**
 * Peran klinik dari token sesi; null bila token tidak dikenal,
 * kedaluwarsa, sesi pemulihan, atau peran tersimpan bukan
 * bidan/asisten (sesi karangan dari celah lama ikut tidak berlaku).
 */
export async function roleForToken(kv: Kv, token: string): Promise<Role | null> {
  const found = await sessionForToken(kv, token);
  if (!found || !isRole(found.role)) return null;
  if (found.scope !== undefined && found.scope !== "clinic") return null;
  const auth = await readJson<AuthStore>(kv, KEYS.auth, {});
  if ((found.gen ?? 0) !== (Number(auth.gen?.[found.role]) || 0)) return null;
  return found.role;
}
async function requireRole(kv: Kv, token: string): Promise<Role> {
  const role = await roleForToken(kv, token);
  if (!role) {
    throw new Error("Sesi tidak berlaku atau sudah kedaluwarsa. Masuk lagi dengan PIN Anda.");
  }
  return role;
}
async function requireBidan(kv: Kv, token: string, what: string): Promise<Role> {
  const role = await requireRole(kv, token);
  if (role !== "bidan") {
    throw new Error(`Akses ditolak: ${what} hanya untuk Bidan Pemilik.`);
  }
  return role;
}

/**
 * Sesi klinik + generasi PIN-nya (akar INTI #2). Aksi sensitif
 * membawa generasi ini ke titik tulis: klaim atomiknya menyertakan
 * kunci auth sebagai penjaga, dan generasi diperiksa ulang pada
 * potret auth yang benar-benar diklaim, jadi sesi lama sesudah PIN
 * berganti tidak bisa menerbitkan apa pun di tengah jalan.
 */
async function requireSessionGen(
  kv: Kv,
  token: string,
): Promise<{ role: Role; gen: number }> {
  const found = await sessionForToken(kv, token);
  if (!found || !isRole(found.role)
    || (found.scope !== undefined && found.scope !== "clinic")) {
    throw new Error("Sesi tidak berlaku atau sudah kedaluwarsa. Masuk lagi dengan PIN Anda.");
  }
  const auth = await readJson<AuthStore>(kv, KEYS.auth, {});
  const gen = Number(auth.gen?.[found.role]) || 0;
  if ((found.gen ?? 0) !== gen) {
    throw new Error("Sesi tidak berlaku atau sudah kedaluwarsa. Masuk lagi dengan PIN Anda.");
  }
  return { role: found.role, gen };
}

function parseAuthRaw(raw: string): AuthStore {
  try {
    return pickAuth(asRecord(JSON.parse(raw || "{}")) as AuthStore);
  } catch {
    return {};
  }
}

function assertGen(auth: AuthStore, role: Role, gen: number): void {
  if ((Number(auth.gen?.[role]) || 0) !== gen) {
    throw new Error("Sesi tidak berlaku atau sudah kedaluwarsa. Masuk lagi dengan PIN Anda.");
  }
}

// ------------------------------------------- kunci tebakan PIN (audit #9)
//
// Desain: ember kunci per IP+peran (bukan global per peran), jadi
// orang lain yang menebak-nebak dari jaringannya sendiri hanya
// mengunci IP-nya sendiri untuk peran itu; Bidan dari jaringan lain
// tetap bisa masuk. Tiap percobaan DIKLAIM atomik sebelum PIN/kode
// dinilai: maksimal 5 percobaan yang dinilai dalam jendela 5 menit,
// percobaan bersamaan berikutnya ditolak tanpa dinilai sama sekali
// (tidak ada tebakan ekstra yang lolos sebelum kunci). Sesudah 5
// kegagalan ember itu terkunci 5 menit. Keberhasilan membersihkan
// ember. Batasnya jujur: penyerang yang berganti-ganti IP mendapat
// ember baru tiap IP; lapisan batas laju per IP di worker dan PIN
// yang lebih panjang adalah penahan tambahannya, bukan kunci global
// yang bisa dipakai mengunci Bidan berulang-ulang.

/** Normalisasi IP untuk ember laju/kunci: IPv4 utuh, IPv4-mapped ke IPv4, IPv6 ke prefiks /64. */
export function normalizeIpBucket(ip: string): string {
  let s = (ip || "").trim().toLowerCase();
  if (!s || s === "tanpa-ip") return "tanpa-ip";
  if (s.startsWith("[") && s.endsWith("]")) s = s.slice(1, -1);
  const zone = s.indexOf("%");
  if (zone >= 0) s = s.slice(0, zone);
  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(s)) return s;
  const mappedDotted = s.match(/^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/);
  if (mappedDotted) return mappedDotted[1]!;
  if (!s.includes(":")) return s;
  const halves = s.split("::");
  if (halves.length > 2) return s;
  const left = halves[0] ? halves[0].split(":").filter(Boolean) : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(":").filter(Boolean) : [];
  const fill = halves.length === 2 ? 8 - left.length - right.length : 0;
  if (fill < 0 || (halves.length === 1 && left.length !== 8)) return s;
  const parts = [...left, ...Array<string>(fill).fill("0"), ...right];
  if (parts.length !== 8 || parts.some((p) => !/^[0-9a-f]{1,4}$/.test(p))) return s;
  const h = parts.map((p) => p.padStart(4, "0"));
  if (
    h[0] === "0000" && h[1] === "0000" && h[2] === "0000" && h[3] === "0000" &&
    h[4] === "0000" && h[5] === "ffff"
  ) {
    const a = parseInt(h[6]!, 16);
    const b = parseInt(h[7]!, 16);
    return `${a >> 8}.${a & 255}.${b >> 8}.${b & 255}`;
  }
  return `${h[0]}:${h[1]}:${h[2]}:${h[3]}::/64`;
}

async function attemptBucket(kind: Role | "recovery" | "setup", ip: string): Promise<string> {
  const ipHash = (await sha256Hex(normalizeIpBucket(ip || "tanpa-ip"))).slice(0, 16);
  return `${kind}:${ipHash}`;
}

function parseAttempts(raw: string): Record<string, AttemptRecord> {
  let parsed: unknown = {};
  try {
    parsed = JSON.parse(raw || "{}");
  } catch {
    parsed = {};
  }
  const out: Record<string, AttemptRecord> = {};
  const now = Date.now();
  for (const [k, v] of Object.entries(asRecord(parsed))) {
    const rec = asRecord(v);
    const attempts = Number(rec["attempts"]) || 0;
    const windowStart = Number(rec["windowStart"]) || 0;
    const lockedUntil = Number(rec["lockedUntil"]) || 0;
    // Ember lama bentuk lama (failures per peran) dan ember yang
    // jendelanya sudah lewat dibuang, jadi daftarnya tidak membengkak.
    if (!k.includes(":") || (lockedUntil <= now && windowStart < now - PIN_LOCK_MS)) continue;
    out[k] = { attempts, windowStart, lockedUntil };
  }
  return out;
}

function lockError(lockedUntil: number): Error {
  const minutes = Math.max(1, Math.ceil((lockedUntil - Date.now()) / 60_000));
  return new Error(`Terlalu banyak percobaan salah. Coba lagi dalam ${minutes} menit.`);
}

const MAX_ATTEMPT_BUCKETS = 2500;

/** Klaim satu jatah penilaian; melempar bila ember terkunci/penuh. */
async function claimAttempt(kv: Kv, bucket: string): Promise<void> {
  await mutateKey(kv, KEYS.attempts, (raw) => {
    const now = Date.now();
    const attempts = parseAttempts(raw);
    let rec = attempts[bucket];
    if (rec && rec.lockedUntil > now) throw lockError(rec.lockedUntil);
    if (!rec || rec.windowStart < now - PIN_LOCK_MS) {
      rec = { attempts: 0, windowStart: now, lockedUntil: 0 };
    }
    if (rec.attempts >= MAX_PIN_FAILURES) {
      // Jatah jendela ini sudah habis oleh percobaan yang sedang
      // dinilai/baru gagal: yang ini tidak dinilai sama sekali.
      throw lockError(rec.windowStart + PIN_LOCK_MS);
    }
    rec.attempts += 1;
    attempts[bucket] = rec;
    // Pagar ukuran: buang hanya ember yang belum terkunci (percobaan paling sedikit, lalu paling lama).
    // Jika masih penuh oleh ember terkunci aktif, tolak fail-closed tanpa menghapus kunci aktif.
    let keys = Object.keys(attempts);
    if (keys.length > MAX_ATTEMPT_BUCKETS) {
      const evictable = keys
        .filter((k) => k !== bucket && attempts[k]!.lockedUntil <= now)
        .sort((a, b) =>
          (attempts[a]!.attempts - attempts[b]!.attempts) ||
          (attempts[a]!.windowStart - attempts[b]!.windowStart));
      const excess = keys.length - MAX_ATTEMPT_BUCKETS;
      for (const k of evictable.slice(0, excess)) {
        delete attempts[k];
      }
      keys = Object.keys(attempts);
      if (keys.length > MAX_ATTEMPT_BUCKETS) {
        throw new Error("Layanan autentikasi sedang sibuk. Coba lagi beberapa menit.");
      }
    }
    return { next: JSON.stringify(attempts), result: null };
  });
}

/**
 * Selesaikan klaim: benar membersihkan ember, salah mengunci ember
 * bila jatahnya habis. Mengembalikan lockedUntil (0 bila tidak).
 */
async function settleAttempt(kv: Kv, bucket: string, ok: boolean): Promise<number> {
  return mutateKey(kv, KEYS.attempts, (raw) => {
    const attempts = parseAttempts(raw);
    const rec = attempts[bucket];
    if (!rec) return { next: null, result: 0 };
    if (ok) {
      delete attempts[bucket];
      return { next: JSON.stringify(attempts), result: 0 };
    }
    if (rec.attempts >= MAX_PIN_FAILURES && rec.lockedUntil <= Date.now()) {
      rec.lockedUntil = Date.now() + PIN_LOCK_MS;
      attempts[bucket] = rec;
      return { next: JSON.stringify(attempts), result: rec.lockedUntil };
    }
    return { next: null, result: rec.lockedUntil };
  });
}

/** Lepaskan klaim tanpa menilai salah (mis. kode hangus oleh kiriman bersamaan). */
async function releaseAttempt(kv: Kv, bucket: string): Promise<void> {
  await mutateKey(kv, KEYS.attempts, (raw) => {
    const attempts = parseAttempts(raw);
    const rec = attempts[bucket];
    if (!rec || rec.attempts <= 0) return { next: null, result: null };
    rec.attempts -= 1;
    if (rec.attempts === 0 && rec.lockedUntil <= Date.now()) delete attempts[bucket];
    else attempts[bucket] = rec;
    return { next: JSON.stringify(attempts), result: null };
  });
}

// ----------------------------------------------------------------- audit

// Pasangan modul/aksi yang benar-benar ditulis tampilan klinik
// (addAuditLog di client-src/legacy). Entri klien di luar daftar ini
// adalah karangan dan dibuang, bukan disimpan.
const CLIENT_AUDIT_PAIRS = new Set([
  "Antrean|Kirim ke Kasir", "Antrean|Panggil", "Antrean|Tambah",
  "Baby Spa & Home Care|Tambah Sesi",
  "Booking Online|Konfirmasi", "Booking Online|Tolak",
  "Bridging BPJS|Catat Klaim", "Bridging BPJS|Hapus Klaim",
  "Bridging BPJS|Ubah Status",
  "Data Induk|Hapus Obat", "Data Induk|Hapus Vaksin",
  "Data Induk|Tambah Obat", "Data Induk|Tambah Obat (Cepat)",
  "Data Induk|Tambah Tarif", "Data Induk|Tambah Vaksin",
  "Data Induk|Ubah Obat", "Data Induk|Ubah Tarif", "Data Induk|Ubah Vaksin",
  "Farmasi|Hapus Batch", "Farmasi|Serahkan E-Resep (FEFO)",
  "Farmasi|Stock Opname", "Farmasi|Tambah Batch", "Farmasi|Ubah Stok",
  "IVA & SADANIS|Tambah IVA", "IVA & SADANIS|Tambah SADANIS",
  "Imunisasi|Pencatatan Imunisasi", "Imunisasi|Skrining KPSP",
  "KB|Pelayanan KB", "KB|WHO MEC Kategori 3 Dilayani",
  "Kasir|Bayar", "Kasir|Buat Tagihan", "Kasir|Edit Tagihan",
  "Kasir|Koreksi Tagihan Lunas", "Kasir|Tutup Shift",
  "Lab PMB|Tambah", "Lab PMB|Tambah Cepat",
  "Pasien|Aktifkan Lagi", "Pasien|Arsipkan", "Pasien|Impor CSV",
  "Pasien|Tambah", "Pasien|Ubah",
  "Pengaturan|Ekspor Cadangan", "Pengaturan|Hapus Gambar",
  "Pengaturan|Hapus Tarif", "Pengaturan|Pulihkan Cadangan",
  "Pengaturan|Ubah Identitas", "Pengaturan|Unggah Gambar",
  "USG Kebidanan|Tambah",
  "Workstation SOAP|Tambah Kunjungan",
]);
// Pasangan yang hanya ditulis server sendiri. Klien tidak pernah
// boleh mengaku menulisnya lewat simpan state; hanya pulihkan
// cadangan Bidan yang boleh membawa kembali entri lama bentuk ini.
const SERVER_AUDIT_PAIRS = new Set([
  "Keamanan|Masuk", "Keamanan|Penyiapan Awal", "Keamanan|Kunci / Keluar",
  "Keamanan|Atur PIN", "Keamanan|Hapus PIN", "Keamanan|Pemulihan PIN",
  "Keamanan|Kode Pemulihan", "Keamanan|Kode Pemulihan Dipakai",
  "Pengaturan|Reset Data", "Pengaturan|Pulihkan Cadangan",
  "Bridging|Simpan Secret SATUSEHAT", "Bridging|Hapus Secret SATUSEHAT",
  "Bridging|Lengkapi Persiapan SATUSEHAT", "Bridging|Antre SATUSEHAT",
  "Bridging|Kirim SATUSEHAT Berhasil", "Bridging|Kirim SATUSEHAT Gagal",
  "Booking Online|Permintaan Baru",
]);

/**
 * Audit hanya ditulis server (audit #7). Entri dari klien tidak
 * pernah disimpan apa adanya: modul/aksinya wajib pasangan yang
 * dikenal tampilan, ringkasannya dipotong dan dibersihkan, dan
 * id/waktu/tanggal/jam/aktor semuanya diganti nilai server dari
 * sesi, jadi entri tanggal mundur atau mengaku-ngaku jadi orang
 * lain tidak bisa masuk. Isi ringkasan tetap klaim pelaku yang
 * sedang masuk; yang dijamin server adalah siapa dan kapan.
 * Pengecualian satu-satunya pulihkan cadangan Bidan: entri lama
 * dari berkas cadangan mempertahankan waktunya (sejarah memang
 * dari masa lalu) tetapi aktornya tetap dicatat ulang dan
 * pasangan modul/aksi karangan tetap dibuang.
 */
// Pasangan audit yang aksinya khusus Bidan: Asisten tidak bisa
// menyuntik entri seolah melakukannya (audit pra-deploy #3).
const BIDAN_ONLY_AUDIT_PAIRS = new Set([
  "Kasir|Tutup Shift", "Kasir|Koreksi Tagihan Lunas",
  "Farmasi|Hapus Batch", "Farmasi|Stock Opname", "Farmasi|Ubah Stok",
  "Pasien|Arsipkan", "Pasien|Aktifkan Lagi", "Pasien|Impor CSV",
  "Bridging BPJS|Hapus Klaim",
  "Data Induk|Hapus Obat", "Data Induk|Hapus Vaksin",
  "Data Induk|Tambah Obat", "Data Induk|Tambah Obat (Cepat)",
  "Data Induk|Tambah Tarif", "Data Induk|Tambah Vaksin",
  "Data Induk|Ubah Obat", "Data Induk|Ubah Tarif", "Data Induk|Ubah Vaksin",
]);
function sanitizeClientAuditEntry(
  e: AnyRecord,
  actorRole: Role | "publik",
  preserveTimes: boolean,
): AnyRecord | null {
  const pair = `${str(e["module"])}|${str(e["action"])}`;
  const known = CLIENT_AUDIT_PAIRS.has(pair)
    || (preserveTimes && SERVER_AUDIT_PAIRS.has(pair));
  if (!known) return null;
  if (actorRole === "asisten" && (BIDAN_ONLY_AUDIT_PAIRS.has(pair) || pair.startsWith("Pengaturan|"))) return null;
  const summary = str(e["summary"]).replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 500);
  if (!summary) return null;
  const fresh = serverAuditEntry(str(e["module"]), str(e["action"]), summary);
  // Id klien berpola uid tampilan dipertahankan hanya sebagai kunci
  // anti-ganda: layar mengirim ulang seluruh daftar audit tiap
  // simpan, dan entri yang id-nya sudah dikenal tidak ditulis lagi.
  if (/^aud_[A-Za-z0-9_-]{1,70}$/.test(str(e["id"]))) fresh["id"] = str(e["id"]);
  if (preserveTimes) {
    const ts = str(e["timestamp"]);
    const date = str(e["date"]);
    const time = str(e["time"]);
    if (/^\d{4}-\d{2}-\d{2}T/.test(ts) && !Number.isNaN(Date.parse(ts))) fresh["timestamp"] = ts;
    if (/^\d{4}-\d{2}-\d{2}$/.test(date)) fresh["date"] = date;
    if (/^\d{2}:\d{2}$/.test(time)) fresh["time"] = time;
    // Id lama dipertahankan supaya pulih berulang tidak menggandakan.
    if (/^[A-Za-z0-9_-]{1,80}$/.test(str(e["id"]))) fresh["id"] = str(e["id"]);
    fresh["restored"] = true;
  }
  fresh["actorRole"] = actorRole;
  fresh["actor"] = actorRole === "bidan" ? "Bidan" : actorRole === "asisten" ? "Asisten" : "Publik (booking)";
  fresh["receivedAt"] = new Date().toISOString();
  return fresh;
}

async function appendAudit(
  kv: Kv,
  entries: AnyRecord[],
  actorRole: Role | "publik",
  opts: { client?: boolean; preserveTimes?: boolean } = {},
): Promise<void> {
  if (!entries.length) return;
  const prepared = opts.client
    ? entries
        .map((e) => sanitizeClientAuditEntry(e, actorRole, Boolean(opts.preserveTimes)))
        .filter((e): e is AnyRecord => e !== null)
        .slice(0, opts.preserveTimes ? 5000 : 20)
    : entries.map((e) => ({
        ...e,
        actorRole,
        actor: actorRole === "bidan" ? "Bidan" : actorRole === "asisten" ? "Asisten" : "Publik (booking)",
        receivedAt: new Date().toISOString(),
      }));
  if (!prepared.length) return;
  // Tulis bersyarat seperti booking: tambahan audit yang bersamaan
  // tidak saling menimpa; yang kalah membaca ulang lalu menambah lagi.
  for (let attempt = 0; attempt < 20; attempt++) {
    const raw = await kv.read(KEYS.audit);
    let existing: AnyRecord[] = [];
    try {
      existing = asArray(JSON.parse(raw || "[]"));
    } catch {
      existing = [];
    }
    const known = new Set(existing.map((e) => str(e["id"])).filter(Boolean));
    const fresh = prepared.filter((e) => str(e["id"]) && !known.has(str(e["id"])));
    if (!fresh.length) return;
    // Retensi audit: 10.000 entri terbaru. Jejak lama di luar itu
    // memang dibuang supaya muatan tiap muat tidak tumbuh tanpa
    // batas; ekspor cadangan Bidan adalah arsip jangka panjangnya.
    const next = auditJson([...fresh, ...existing]);
    const claimed = kv.writeIfUnchanged
      ? await kv.writeIfUnchanged(KEYS.audit, raw, next)
      : (await kv.write(KEYS.audit, next), true);
    if (claimed) return;
  }
  throw new Error("Data sedang ramai. Coba lagi sebentar.");
}
function serverAuditEntry(moduleName: string, action: string, summary: string): AnyRecord {
  const now = new Date();
  // Tanggal dan jam tampil mengikuti WITA seperti catatan dari klien;
  // timestamp-nya tetap ISO UTC.
  const local = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Makassar",
    year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hour12: false,
  }).format(now);
  return {
    id: `aud_srv_${randomHex(8)}`,
    timestamp: now.toISOString(),
    date: local.slice(0, 10),
    time: local.slice(12, 17),
    module: moduleName,
    action,
    summary,
  };
}

// ------------------------------------------------------------ auth publik

export interface Bootstrap {
  authConfigured: boolean;
  hasBidan: boolean;
  hasAsisten: boolean;
  hasRecovery: boolean;
  setupTokenRequired: boolean;
  practiceName: string;
  bidanName: string;
}

export function cleanPracticeAddress(raw: unknown): string {
  const v = String(raw ?? "").trim();
  if (!v || v === "-" || /^alamat$/i.test(v)) return "";
  return v;
}

interface PublicMeta {
  practiceName: string;
  bidanName: string;
  sipb: string;
  address: string;
  schedule: string;
  phone: string;
}

function pickPublicMeta(state: AnyRecord): PublicMeta {
  const settings = asRecord(state["settings"]);
  return {
    practiceName: str(settings["practiceName"]),
    bidanName: str(settings["bidanName"]),
    sipb: str(settings["sipb"]),
    address: str(settings["address"]),
    schedule: str(settings["schedule"]),
    phone: str(settings["phone"]),
  };
}

async function loadPublicMeta(kv: Kv): Promise<PublicMeta> {
  const raw = await kv.read(KEYS.publicMeta);
  if (raw) {
    try {
      const m = asRecord(JSON.parse(raw));
      return {
        practiceName: str(m["practiceName"]),
        bidanName: str(m["bidanName"]),
        sipb: str(m["sipb"]),
        address: str(m["address"]),
        schedule: str(m["schedule"]),
        phone: str(m["phone"]),
      };
    } catch { /* jatuh ke baca state */ }
  }
  // Kompatibilitas mundur data lama sebelum KEYS.publicMeta ada:
  // baca sekali dari state lalu simpan proyeksi secara bersyarat.
  const state = await loadState(kv, { assets: [] });
  const meta = pickPublicMeta(state);
  const serialized = JSON.stringify(meta);
  if (kv.writeIfUnchanged) {
    await kv.writeIfUnchanged(KEYS.publicMeta, raw, serialized).catch(() => false);
  } else {
    await kv.write(KEYS.publicMeta, serialized).catch(() => undefined);
  }
  return meta;
}

/** Keterangan layar kunci saja. Tidak ada data klinik, tidak ada hash. */
export async function getBootstrap(kv: Kv): Promise<Bootstrap> {
  await ensureMigrated(kv);
  const [auth, meta] = await Promise.all([
    readJson<AuthStore>(kv, KEYS.auth, {}),
    loadPublicMeta(kv),
  ]);
  return {
    authConfigured: Boolean(auth.bidan || auth.asisten),
    hasBidan: Boolean(auth.bidan),
    hasAsisten: Boolean(auth.asisten),
    hasRecovery: Boolean(auth.recovery),
    setupTokenRequired: Boolean((kv.setupToken ?? "").trim()),
    practiceName: meta.practiceName || "TPMB Pribadi",
    bidanName: meta.bidanName,
  };
}

function checkPinShape(pin: string): void {
  if (pin.length < 6 || pin.length > 64) {
    throw new Error("PIN minimal 6 karakter dan maksimal 64 karakter.");
  }
  const digits = /^\d+$/.test(pin);
  const run = digits && [...pin].every((c, i, a) =>
    i === 0 || Number(c) - Number(a[i - 1]) === Number(a[1]) - Number(a[0]));
  if (
    /^(.)\1+$/.test(pin) ||
    /^(.{2})\1+$/.test(pin) ||
    (run && Math.abs(Number(pin[1]) - Number(pin[0])) === 1)
  ) {
    throw new Error("PIN terlalu mudah ditebak (angka sama, berulang, atau berurutan). Pilih PIN lain.");
  }
}

/** Ubah catatan PIN secara atomik; fn melempar untuk menolak. */
async function mutateAuth(
  kv: Kv,
  fn: (auth: AuthStore) => AuthStore,
): Promise<AuthStore> {
  return mutateKey(kv, KEYS.auth, (raw) => {
    let auth: AuthStore = {};
    try {
      auth = asRecord(JSON.parse(raw || "{}")) as AuthStore;
    } catch {
      auth = {};
    }
    const next = pickAuth(fn(pickAuth(auth)));
    return { next: JSON.stringify(next), result: next };
  });
}

export async function login(
  kv: Kv,
  role: unknown,
  pin: string,
  ip = "",
): Promise<{ token: string; role: Role; expiresAt: number }> {
  await ensureMigrated(kv);
  // Hanya bidan/asisten yang sah. Nama karangan ("recovery",
  // "constructor", dan sejenisnya) ditolak persis seperti PIN salah,
  // sebelum menyentuh catatan PIN/kode pemulihan dan sebelum
  // mencatat kegagalan ke ember peran mana pun.
  if (!isRole(role)) {
    throw new Error("PIN salah. Periksa kembali peran dan PIN Anda.");
  }
  // Klaim jatah penilaian dulu (atomik, per IP+peran): tebakan
  // bersamaan sesudah jatah habis ditolak tanpa dinilai.
  const bucket = await attemptBucket(role, ip);
  await claimAttempt(kv, bucket);
  const auth = await readJson<AuthStore>(kv, KEYS.auth, {});
  const ok = await verifyPinRecord(auth[role], pin.trim());
  if (!ok) {
    const lockedUntil = await settleAttempt(kv, bucket, false);
    if (lockedUntil > Date.now()) {
      throw new Error("PIN salah, dan percobaan dari jaringan ini untuk peran ini dikunci 5 menit.");
    }
    throw new Error("PIN salah. Periksa kembali peran dan PIN Anda.");
  }
  await settleAttempt(kv, bucket, true);
  // Generasi dari catatan PIN yang baru diverifikasi: bila PIN
  // berganti di tengah verifikasi, sesi ini lahir dengan generasi
  // lama dan langsung tidak berlaku (audit pra-deploy #4).
  const session = await issueSession(kv, role, { gen: Number(auth.gen?.[role]) || 0 });
  await appendAudit(kv, [serverAuditEntry("Keamanan", "Masuk", `Login sebagai ${role === "bidan" ? "Bidan" : "Asisten"} `)], role);
  return { ...session, role };
}

/**
 * Penyiapan pertama: hanya berjalan bila belum ada PIN sama sekali,
 * diklaim atomik (audit #8) sehingga kiriman bersamaan tepat satu
 * yang memasang PIN dan menerima sesi; yang lain ditolak seperti
 * penyiapan yang memang sudah selesai. Sesudah ada satu PIN jalur
 * ini tertutup permanen.
 */
export async function setupFirstPin(
  kv: Kv,
  pin: string,
  setupToken = "",
  ip = "",
): Promise<{ token: string; role: Role; expiresAt: number }> {
  await ensureMigrated(kv);
  // Cek murah dulu sebelum kerja kripto berat (audit pra-deploy
  // #6); klaim atomik di mutateAuth tetap penentu pemenangnya.
  const existing = await readJson<AuthStore>(kv, KEYS.auth, {});
  if (existing.bidan || existing.asisten) {
    throw new Error("PIN sudah diatur. Masuk dengan PIN Anda.");
  }
  const requiredSetup = (kv.setupToken ?? "").trim();
  if (requiredSetup) {
    const bucket = await attemptBucket("setup", ip);
    await claimAttempt(kv, bucket);
    const [givenHash, expectedHash] = await Promise.all([
      sha256Hex(setupToken.trim()),
      sha256Hex(requiredSetup),
    ]);
    if (!constantTimeEqual(givenHash, expectedHash)) {
      const lockedUntil = await settleAttempt(kv, bucket, false);
      if (lockedUntil > Date.now()) {
        throw new Error("Token penyiapan salah, dan percobaan dari jaringan ini dikunci 5 menit.");
      }
      throw new Error("Token penyiapan awal tidak cocok.");
    }
    await settleAttempt(kv, bucket, true);
  }
  checkPinShape(pin.trim());
  const record = await makePinRecord(pin.trim(), "pin");
  // Klaim atomik auth + sesi + audit dalam satu transaksi sehingga
  // penyiapan pertama tidak pernah berhenti setengah jalan.
  const token = randomHex(32);
  const tokenHash = await sha256Hex(token);
  for (let attempt = 0; attempt < 30; attempt++) {
    const [authRaw, sessionsRaw, auditRaw] = await Promise.all([
      kv.read(KEYS.auth), kv.read(KEYS.sessions), kv.read(KEYS.audit),
    ]);
    const current = parseAuthRaw(authRaw);
    if (current.bidan || current.asisten) {
      throw new Error("PIN sudah diatur. Masuk dengan PIN Anda.");
    }
    const nextAuth = pickAuth(current);
    const nextGen = (Number(nextAuth.gen?.bidan) || 0) + 1;
    nextAuth.bidan = record;
    nextAuth.gen = { ...nextAuth.gen, bidan: nextGen };
    const now = Date.now();
    const expiresAt = now + SESSION_TTL_MS;
    const sessionRecord: SessionRecord = {
      tokenHash,
      role: "bidan",
      gen: nextGen,
      createdAt: now,
      expiresAt,
    };
    const nextSessions = capSessions([...parseSessions(sessionsRaw), sessionRecord]);
    const entry = {
      ...serverAuditEntry("Keamanan", "Penyiapan Awal", "PIN Bidan pertama diatur"),
      actorRole: "bidan", actor: "Bidan", receivedAt: new Date(now).toISOString(),
    };
    const claimed = await claimAll(kv, [
      { key: KEYS.auth, expected: authRaw, value: JSON.stringify(nextAuth) },
      { key: KEYS.sessions, expected: sessionsRaw, value: JSON.stringify(nextSessions) },
      { key: KEYS.audit, expected: auditRaw, value: auditJson([entry, ...parseJsonArray(auditRaw)]) },
    ]);
    if (claimed) return { token, expiresAt, role: "bidan" };
    await new Promise((r) => setTimeout(r, Math.random() * 4));
  }
  throw new Error("Permintaan sedang ramai. Coba lagi sebentar.");
}

export async function logout(kv: Kv, token: string): Promise<void> {
  if (!token) return;
  const hash = await sha256Hex(token);
  const found = await mutateSessions(kv, (sessions) => {
    const hit = sessions.find((s) => constantTimeEqual(s.tokenHash, hash)) ?? null;
    return {
      next: hit ? sessions.filter((s) => !constantTimeEqual(s.tokenHash, hash)) : null,
      result: hit,
    };
  });
  if (found && isRole(found.role)) {
    await appendAudit(
      kv,
      [serverAuditEntry("Keamanan", "Kunci / Keluar", `Sesi ${found.role === "bidan" ? "Bidan" : "Asisten"} dikunci`)],
      found.role,
    );
  }
}

/**
 * Ganti/hapus PIN. Jalur biasa: hanya sesi Bidan, target hanya
 * bidan/asisten, PIN kosong menghapus PIN Asisten. Jalur pemulihan:
 * sesi hasil kode pemulihan hanya boleh memasang PIN Bidan baru
 * (tidak bisa target lain, tidak bisa mengosongkan), diklaim atomik
 * tepat satu pemenang bila dikirim bersamaan (audit #8), dan
 * sesudahnya semua sesi dicabut sehingga wajib masuk normal.
 */
export async function setPin(
  kv: Kv,
  token: string,
  target: unknown,
  pin: string,
): Promise<{ hasBidan: boolean; hasAsisten: boolean }> {
  await ensureMigrated(kv);
  const session = await sessionForToken(kv, token);
  const recoverySession = session?.scope === "recovery" && session.role === "bidan";
  const clean = pin.trim();
  if (recoverySession) {
    if (target !== "bidan" || !clean) {
      throw new Error("Akses ditolak: sesi pemulihan hanya bisa mengatur PIN Bidan baru.");
    }
  } else {
    await requireBidan(kv, token, "mengatur PIN");
    if (!isRole(target)) {
      throw new Error("Permintaan tidak bisa diproses.");
    }
  }
  const validTarget: Role = recoverySession ? "bidan" : (target as Role);
  const sessionGen = recoverySession
    ? (session?.gen ?? 0)
    : (await requireSessionGen(kv, token)).gen;
  if (!clean) {
    if (validTarget === "bidan") {
      throw new Error("PIN Bidan tidak bisa dihapus, hanya bisa diganti. Aplikasi tanpa PIN Bidan akan terbuka untuk siapa pun.");
    }
  } else {
    checkPinShape(clean);
  }
  const record = clean ? await makePinRecord(clean, "pin") : null;
  if (recoverySession) {
    // Satu klaim atomik auth+sesi+audit: PIN-sama-Asisten dan
    // generasi diperiksa pada potret yang benar-benar diklaim,
    // SEBELUM sesi pemulihan hangus. PIN sama = ditolak tanpa
    // menulis apa pun, sesi tetap hidup untuk memilih PIN lain.
    // Kiriman bersamaan tepat satu menang; yang kalah membaca
    // ulang, sesinya sudah tidak ada, ditolak seperti sesi mati.
    const hash = await sha256Hex(token);
    for (let attempt = 0; attempt < 30; attempt++) {
      const [authRaw, sessionsRaw, auditRaw] = await Promise.all([
        kv.read(KEYS.auth), kv.read(KEYS.sessions), kv.read(KEYS.audit),
      ]);
      const current = parseAuthRaw(authRaw);
      assertGen(current, "bidan", sessionGen);
      const alive = parseSessions(sessionsRaw).some(
        (s) => s.scope === "recovery" && constantTimeEqual(s.tokenHash, hash),
      );
      if (!alive) {
        throw new Error("Sesi tidak berlaku atau sudah kedaluwarsa. Masuk lagi dengan PIN Anda.");
      }
      if (current.asisten && await verifyPinRecord(current.asisten, clean)) {
        throw new Error("PIN tidak boleh sama dengan PIN peran lain. Pilih PIN yang berbeda.");
      }
      const next = parseAuthRaw(authRaw);
      next.bidan = record!;
      delete next.recovery;
      next.gen = { ...next.gen, bidan: (Number(next.gen?.bidan) || 0) + 1 };
      const entry = {
        ...serverAuditEntry("Keamanan", "Pemulihan PIN", "PIN Bidan dipasang ulang dengan kode pemulihan"),
        actorRole: "bidan", actor: "Bidan", receivedAt: new Date().toISOString(),
      };
      const claimed = await claimAll(kv, [
        { key: KEYS.auth, expected: authRaw, value: JSON.stringify(pickAuth(next)) },
        { key: KEYS.sessions, expected: sessionsRaw, value: "[]" },
        { key: KEYS.audit, expected: auditRaw, value: auditJson([entry, ...parseJsonArray(auditRaw)]) },
      ]);
      if (claimed) {
        const done = pickAuth(next);
        return { hasBidan: Boolean(done.bidan), hasAsisten: Boolean(done.asisten) };
      }
      await new Promise((r) => setTimeout(r, Math.random() * 4));
    }
    throw new Error("Permintaan sedang ramai. Coba lagi sebentar.");
  }
  // Satu klaim atomik auth+sesi+audit seperti jalur pemulihan,
  // dengan pemeriksaan di potret yang diklaim (akar INTI #2 + #8):
  // generasi sesi wajib masih berlaku dan PIN baru wajib beda dari
  // PIN peran lain PADA potret itu. Dua ganti PIN bersamaan ke
  // nilai yang sama: yang kalah klaim membaca ulang, melihat PIN
  // peran lain sudah sama, lalu ditolak. Auth dan sesi berubah
  // dalam transaksi yang sama, jadi request paralel tab yang sama
  // tidak pernah melihat gen auth baru dengan gen sesi lama.
  const currentHash = await sha256Hex(token);
  for (let attempt = 0; attempt < 30; attempt++) {
    const [authRaw, sessionsRaw, auditRaw] = await Promise.all([
      kv.read(KEYS.auth), kv.read(KEYS.sessions), kv.read(KEYS.audit),
    ]);
    const current = parseAuthRaw(authRaw);
    assertGen(current, "bidan", sessionGen);
    const sessions = parseSessions(sessionsRaw);
    const alive = sessions.some(
      (s) => s.role === "bidan" && (s.scope === undefined || s.scope === "clinic")
        && constantTimeEqual(s.tokenHash, currentHash),
    );
    if (!alive) {
      throw new Error("Sesi tidak berlaku atau sudah kedaluwarsa. Masuk lagi dengan PIN Anda.");
    }
    if (clean) {
      const other: Role = validTarget === "bidan" ? "asisten" : "bidan";
      if (current[other] && await verifyPinRecord(current[other], clean)) {
        throw new Error("PIN tidak boleh sama dengan PIN peran lain. Pilih PIN yang berbeda.");
      }
    }
    const next = parseAuthRaw(authRaw);
    if (!record) delete next.asisten;
    else next[validTarget] = record;
    next.gen = {
      ...next.gen,
      [validTarget]: (Number(next.gen?.[validTarget]) || 0) + 1,
    };
    if (validTarget === "bidan" && clean) delete next.recovery;
    const nextAuth = pickAuth(next);
    // Sesi lama peran yang PIN-nya berganti dicabut, kecuali sesi
    // yang sedang dipakai Bidan untuk menggantinya; sesi itu
    // dipertahankan dengan gen barunya.
    const nextSessions = capSessions(sessions
      .filter((s) => s.role !== validTarget || constantTimeEqual(s.tokenHash, currentHash))
      .map((s) => constantTimeEqual(s.tokenHash, currentHash)
        ? { ...s, gen: Number(nextAuth.gen?.[s.role]) || 0 }
        : s));
    const entry = {
      ...serverAuditEntry(
        "Keamanan",
        clean ? "Atur PIN" : "Hapus PIN",
        `PIN ${validTarget === "bidan" ? "Bidan" : "Asisten"} ${clean ? "diperbarui" : "dihapus"}`,
      ),
      actorRole: "bidan", actor: "Bidan", receivedAt: new Date().toISOString(),
    };
    const claimed = await claimAll(kv, [
      { key: KEYS.auth, expected: authRaw, value: JSON.stringify(nextAuth) },
      { key: KEYS.sessions, expected: sessionsRaw, value: JSON.stringify(nextSessions) },
      { key: KEYS.audit, expected: auditRaw, value: auditJson([entry, ...parseJsonArray(auditRaw)]) },
    ]);
    if (claimed) {
      return { hasBidan: Boolean(nextAuth.bidan), hasAsisten: Boolean(nextAuth.asisten) };
    }
    await new Promise((r) => setTimeout(r, Math.random() * 4));
  }
  throw new Error("Permintaan sedang ramai. Coba lagi sebentar.");
}

/**
 * Kode pemulihan pemilik: dibuat Bidan yang sedang masuk, ditampilkan
 * sekali, server hanya menyimpan PBKDF2-nya. Membuat kode baru membatalkan
 * kode lama.
 */
export async function createRecoveryCode(kv: Kv, token: string): Promise<{ code: string }> {
  await ensureMigrated(kv);
  await requireBidan(kv, token, "membuat kode pemulihan");
  const { gen } = await requireSessionGen(kv, token);
  const alphabet = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  const raw = Array.from(bytes).map((b) => alphabet[b % alphabet.length]).join("");
  const code = [raw.slice(0, 4), raw.slice(4, 8), raw.slice(8, 12), raw.slice(12, 16)].join("-");
  const record = await makePinRecord(raw, "pin");
  // Klaim auth+audit satu pintu dengan generasi sesi diperiksa di
  // potret yang diklaim (akar INTI #2): sesi Bidan lama sesudah PIN
  // berganti tidak bisa menerbitkan kode pemulihan yang bisa dipakai.
  for (let attempt = 0; attempt < 30; attempt++) {
    const [authRaw, auditRaw] = await Promise.all([kv.read(KEYS.auth), kv.read(KEYS.audit)]);
    const auth = parseAuthRaw(authRaw);
    assertGen(auth, "bidan", gen);
    auth.recovery = record;
    const entry = {
      ...serverAuditEntry("Keamanan", "Kode Pemulihan", "Kode pemulihan PIN baru dibuat Bidan"),
      actorRole: "bidan", actor: "Bidan", receivedAt: new Date().toISOString(),
    };
    const claimed = await claimAll(kv, [
      { key: KEYS.auth, expected: authRaw, value: JSON.stringify(pickAuth(auth)) },
      { key: KEYS.audit, expected: auditRaw, value: auditJson([entry, ...parseJsonArray(auditRaw)]) },
    ]);
    if (claimed) return { code };
  }
  throw new Error("Permintaan sedang ramai. Coba lagi sebentar.");
}

/**
 * Lupa PIN: kode pemulihan yang benar hangus sekali pakai secara
 * atomik (kiriman bersamaan tepat satu menang, audit #8) dan hanya
 * menerbitkan sesi pemulihan terbatas (10 menit) yang satu-satunya
 * kemampuan adalah mengatur PIN Bidan baru lewat setPin. Sesi itu
 * tidak bisa membuka data klinik, pengaturan, atau aksi lain; PIN
 * lama tetap berlaku sampai PIN baru benar-benar terpasang, dan
 * sesudah terpasang wajib masuk normal. Semua sesi lama dicabut
 * begitu kode terpakai. Tebakan kode diklaim per IP seperti PIN.
 */
export async function recoverPin(
  kv: Kv,
  code: string,
  ip = "",
): Promise<{ token: string; role: Role; expiresAt: number; recovery: true }> {
  await ensureMigrated(kv);
  const bucket = await attemptBucket("recovery", ip);
  await claimAttempt(kv, bucket);
  const cleanCode = code.toUpperCase().replace(/[^A-Z0-9]/g, "");
  // Klaim atomik auth + sesi + audit dalam satu transaksi:
  // kode pemulihan hanya hangus bila sesi pemulihan ikut terbit,
  // seluruh sesi lama ikut dicabut, dan jejak audit ikut tercatat.
  const recoveryToken = randomHex(32);
  const recoveryTokenHash = await sha256Hex(recoveryToken);
  for (let attempt = 0; attempt < 5; attempt++) {
    const [authRaw, sessionsRaw, auditRaw] = await Promise.all([
      kv.read(KEYS.auth), kv.read(KEYS.sessions), kv.read(KEYS.audit),
    ]);
    let auth: AuthStore = {};
    try {
      auth = asRecord(JSON.parse(authRaw || "{}")) as AuthStore;
    } catch {
      auth = {};
    }
    const ok = await verifyPinRecord(auth.recovery, cleanCode);
    if (!ok) {
      // Kode yang baru saja hangus dipakai kiriman bersamaan bukan
      // percobaan salah: lepaskan klaim, tolak generik.
      if (attempt > 0 && !auth.recovery) {
        await releaseAttempt(kv, bucket);
        throw new Error("Kode pemulihan tidak cocok.");
      }
      const lockedUntil = await settleAttempt(kv, bucket, false);
      if (lockedUntil > Date.now()) {
        throw new Error("Kode pemulihan salah, dan percobaan dari jaringan ini dikunci 5 menit.");
      }
      throw new Error("Kode pemulihan tidak cocok.");
    }
    const nextAuth = pickAuth(auth);
    delete nextAuth.recovery; // sekali pakai, hangus atomik bersama sesi
    const now = Date.now();
    const gen = Number(nextAuth.gen?.bidan) || 0;
    const expiresAt = now + RECOVERY_SESSION_TTL_MS;
    const recoverySession: SessionRecord = {
      tokenHash: recoveryTokenHash,
      role: "bidan",
      scope: "recovery",
      ...(gen ? { gen } : {}),
      createdAt: now,
      expiresAt,
    };
    const entry = {
      ...serverAuditEntry("Keamanan", "Kode Pemulihan Dipakai", "Kode pemulihan terpakai; menunggu PIN Bidan baru dipasang"),
      actorRole: "bidan", actor: "Bidan", receivedAt: new Date(now).toISOString(),
    };
    const claimed = await claimAll(kv, [
      { key: KEYS.auth, expected: authRaw, value: JSON.stringify(nextAuth) },
      { key: KEYS.sessions, expected: sessionsRaw, value: JSON.stringify(capSessions([recoverySession])) },
      { key: KEYS.audit, expected: auditRaw, value: auditJson([entry, ...parseJsonArray(auditRaw)]) },
    ]);
    if (claimed) {
      await settleAttempt(kv, bucket, true);
      return { token: recoveryToken, expiresAt, role: "bidan", recovery: true };
    }
    await new Promise((r) => setTimeout(r, Math.random() * 4));
  }
  await releaseAttempt(kv, bucket);
  throw new Error("Permintaan sedang ramai. Coba lagi sebentar.");
}

// ---------------------------------------------------------- state klinik

export interface StatePayload {
  stateJson: string;
  version: number;
  // Sidik isi state tersimpan saat dimuat. Simpan berikutnya wajib
  // menyebut sidik ini; bila isi sudah berubah, simpan ditolak 409.
  stateHash: string;
  role: Role;
  updatedAt: number;
}

/**
 * Saringan per peran (audit #6): Asisten tidak menerima nominal
 * klaim BPJS, total tutup kasir (pendapatan shift), harga booking
 * lama, maupun angka rupiah di ringkasan audit. Nilai diganti null
 * (tampilan menampilkannya sebagai Terbatas); nilai aslinya tetap
 * di server dan dipertahankan saat Asisten menyimpan, jadi
 * saringan ini tidak pernah menimpa data Bidan. Tagihan kasir per
 * transaksi tetap diterima Asisten karena kasir memang pekerjaannya
 * (membuat tagihan dan menerima pembayaran); yang disaring adalah
 * nominal BPJS dan pendapatan terkumpulnya.
 */
function redactLockedInvoice(inv: AnyRecord): AnyRecord {
  const copy: AnyRecord = { ...inv, total: null, paidAmount: null };
  if (Array.isArray(inv["items"])) {
    copy["items"] = inv["items"].map((it) => {
      const item = asRecord(it);
      return { ...item, price: null };
    });
  }
  if (Array.isArray(inv["corrections"])) {
    copy["corrections"] = inv["corrections"].map((c) => {
      const corr = asRecord(c);
      const out: AnyRecord = { ...corr };
      if ("before" in corr) out["before"] = {};
      if ("after" in corr) out["after"] = {};
      return out;
    });
  }
  return copy;
}

function redactForAsisten(state: AnyRecord, bookings: AnyRecord[], auditLogs: AnyRecord[]): void {
  // Tanda tangan + stempel praktik dan konfigurasi SATUSEHAT tidak
  // diterima Asisten (bahan memalsukan surat di luar aplikasi).
  // Simpan Asisten mempertahankan settings server, jadi kosong di
  // sini tidak pernah menimpa aslinya. Logo kop tetap tampil.
  const settings = asRecord(state["settings"]);
  settings["ttdDataUrl"] = "";
  settings["stampDataUrl"] = "";
  // Nomor STR Bidan tidak diterima Asisten (akar INTI #15).
  settings["str"] = "";
  const ss = asRecord(settings["satusehat"]);
  for (const k of ["organizationId", "clientId", "practitionerIhs", "locationId"]) ss[k] = "";
  settings["satusehat"] = ss;
  state["settings"] = settings;
  for (const c of asArray(state["bpjsClaims"])) c["amount"] = null;
  for (const sh of asArray(state["shiftClosings"])) {
    sh["total"] = null;
    const byMethod = asRecord(sh["byMethod"]);
    for (const k of Object.keys(byMethod)) byMethod[k] = null;
    sh["byMethod"] = byMethod;
  }
  if (Array.isArray(state["invoices"])) {
    state["invoices"] = state["invoices"].map((raw) => {
      const inv = asRecord(raw);
      return (inv["locked"] || str(inv["shiftId"])) ? redactLockedInvoice(inv) : inv;
    });
  }
  for (const b of bookings) b["servicePrice"] = null;
  for (const e of auditLogs) {
    if (typeof e["summary"] === "string") {
      e["summary"] = e["summary"].replace(/Rp\s?[\d.,]+/g, "Rp Terbatas");
    }
  }
}

export async function getAppState(kv: Kv, token: string): Promise<StatePayload> {
  await ensureMigrated(kv);
  const role = await requireRole(kv, token);
  // Asisten hanya membaca kunci logo; TTD/stempel tidak pernah
  // dibaca untuknya, apalagi dikirim (akar D1 #7 + saringan #6).
  const snap = await readStateSnapshot(kv, {
    assets: role === "asisten" ? ["logoDataUrl"] : undefined,
  });
  const state = snap.state;
  const stateHash = await sha256Hex(snap.raw);
  const bookings = await readJson<AnyRecord[]>(kv, KEYS.bookings, []);
  const auditLogs = await readJson<AnyRecord[]>(kv, KEYS.audit, []);
  const version = await loadVersion(kv);
  const updatedAt = Number((await kv.read(KEYS.stateUpdated)) || 0) || 0;
  if (Object.keys(state).length === 0 && bookings.length === 0 && auditLogs.length === 0) {
    return { stateJson: "", version, stateHash, role, updatedAt };
  }
  const auth = await readJson<AuthStore>(kv, KEYS.auth, {});
  const [secretLegacy, secretSandbox, secretProduction] = await Promise.all([
    kv.read(KEYS.secret),
    kv.read(KEYS.secretSandbox),
    kv.read(KEYS.secretProduction),
  ]);
  const secret = Boolean(secretLegacy || secretSandbox || secretProduction);
  const settings = asRecord(state["settings"]);
  const satusehat = asRecord(settings["satusehat"]);
  if (role === "asisten") redactForAsisten(state, bookings, auditLogs);
  const composed: AnyRecord = {
    ...state,
    settings: {
      ...settings,
      // Penanda saja, bukan hash: tampilan perlu tahu PIN mana yang ada.
      auth: {
        bidanPinSet: Boolean(auth.bidan),
        asistenPinSet: Boolean(auth.asisten),
        recoverySet: Boolean(auth.recovery),
      },
      satusehat: {
        ...satusehat,
        clientSecret: "",
        clientSecretSet: role === "bidan" ? secret : false,
        // Mask penuh tanpa potongan secret; Asisten tidak menerima
        // penanda secret dalam bentuk apa pun.
        clientSecretMasked: secret && role === "bidan" ? "••••••••••••" : "",
      },
    },
    bookings,
    auditLogs,
  };
  return { stateJson: JSON.stringify(composed), version, stateHash, role, updatedAt };
}

function idsOf(list: AnyRecord[]): Set<string> {
  return new Set(list.map((x) => str(x["id"])).filter(Boolean));
}

/**
 * Aturan Asisten diperiksa dari selisih terhadap state server, jadi ia
 * berlaku walau kliennya diubah. Settings tidak ditolak mentah-mentah
 * (klien mengisi daftar induk bawaan saat state lama belum punya), tetapi
 * selalu dipertahankan dari server dan klien diberi tahu.
 */
function enforceAssistantRules(
  current: AnyRecord,
  next: AnyRecord,
): { settingsRejected: boolean } {
  let settingsRejected = false;
  // Pengaturan selalu dipertahankan dari server, termasuk saat
  // masih kosong sesudah reset/penyiapan awal (audit #11):
  // pengaturan praktik awal hanya bisa diisi Bidan, Asisten tidak
  // bisa mengisinya lewat simpan state.
  const currentSettings = asRecord(current["settings"]);
  if (JSON.stringify(asRecord(next["settings"])) !== JSON.stringify(currentSettings)) {
    settingsRejected = true;
  }
  next["settings"] = currentSettings;

  // Nilai yang disaring dari Asisten (audit #6) dipertahankan dari
  // server: null hasil saringan berarti "tidak diubah", sedangkan
  // nominal klaim BPJS lama yang coba diganti angka lain ditolak.
  // Tutup Kasir hanya untuk Bidan: payload Asisten yang mengubah
  // shiftClosings ditolak, kecuali payload kosong (kunci tidak
  // dibawa klien) atau hasil redaksi persis seperti yang diterima
  // Asisten (total/byMethod null) / nilai server utuh tak diubah.
  const incomingShifts = asArray(next["shiftClosings"]);
  if (incomingShifts.length) {
    const currentShifts = asArray(current["shiftClosings"]);
    const redactedShifts = currentShifts.map((sh) => {
      const copy: AnyRecord = { ...sh, total: null };
      const byMethod = asRecord(sh["byMethod"]);
      copy["byMethod"] = Object.fromEntries(
        Object.keys(byMethod).map((k) => [k, null]),
      );
      return copy;
    });
    const incomingJson = JSON.stringify(incomingShifts);
    if (incomingJson !== JSON.stringify(redactedShifts)
      && incomingJson !== JSON.stringify(currentShifts)) {
      throw new Error("Akses ditolak: Tutup Kasir hanya untuk Bidan Pemilik.");
    }
  }
  next["shiftClosings"] = asArray(current["shiftClosings"]);
  const currentClaims = new Map(asArray(current["bpjsClaims"]).map((c) => [str(c["id"]), c]));
  for (const claim of asArray(next["bpjsClaims"])) {
    const before = currentClaims.get(str(claim["id"]));
    if (!before) continue;
    if (claim["amount"] === null || claim["amount"] === undefined) {
      claim["amount"] = before["amount"];
    } else {
      throw new Error("Akses ditolak: mengubah nominal klaim BPJS hanya untuk Bidan Pemilik.");
    }
  }

  const currentInvoices = new Map(asArray(current["invoices"]).map((i) => [str(i["id"]), i]));
  const nextInvoices = asArray(next["invoices"]);
  for (let idx = 0; idx < nextInvoices.length; idx++) {
    const inv = nextInvoices[idx]!;
    const before = currentInvoices.get(str(inv["id"]));
    if (before && (Boolean(inv["locked"]) !== Boolean(before["locked"]) || str(inv["shiftId"]) !== str(before["shiftId"]))) {
      throw new Error("Akses ditolak: mengunci transaksi kasir hanya untuk Bidan Pemilik.");
    }
    if (!before && (inv["locked"] || inv["shiftId"])) {
      throw new Error("Akses ditolak: mengunci transaksi kasir hanya untuk Bidan Pemilik.");
    }
    if (before && (Boolean(before["locked"]) || str(before["shiftId"]))) {
      if (JSON.stringify(inv) === JSON.stringify(redactLockedInvoice(before))) {
        nextInvoices[idx] = before;
      } else {
        throw new Error("Akses ditolak: transaksi kasir yang sudah terkunci hanya untuk Bidan Pemilik.");
      }
    }
  }
  if (Array.isArray(next["invoices"])) next["invoices"] = nextInvoices;

  // Hapus dihitung per jumlah salinan id (audit pra-deploy #1):
  // kloning se-id lalu membuang aslinya tetap penghapusan, dan
  // catatan tanpa id pun tidak bisa dikurangi Asisten.
  for (const k of ARRAY_KEYS) {
    const count = (list: AnyRecord[]) => {
      const m = new Map<string, number>();
      for (const r of list) m.set(str(r["id"]), (m.get(str(r["id"])) ?? 0) + 1);
      return m;
    };
    const before = count(asArray(current[k]));
    const after = count(asArray(next[k]));
    for (const [id, n] of before) {
      if ((after.get(id) ?? 0) < n) {
        throw new Error(
          "Akses ditolak: menghapus data hanya untuk Bidan Pemilik. Perubahan lain di layar ini belum tersimpan; muat ulang halaman lalu ulangi tanpa penghapusan.",
        );
      }
    }
  }
  return { settingsRejected };
}

// ------------------------------------------------- aturan klinis server
//
// Perbaikan bug klinis 20 Des 2026 ditegakkan juga di sini, bukan hanya
// di tampilan, dengan cara yang sama seperti aturan Asisten: dari
// selisih terhadap state server. Audit 21 Des 2026 #3-5 menutup celah
// edit catatan lama: yang dinilai adalah KEADAAN AKHIR catatan baru
// dan catatan lama yang kolom terkaitnya berubah, bukan hanya catatan
// baru. Catatan lama yang tidak berubah (atau berubah hanya di kolom
// tak terkait, mis. catatan bebas) tidak pernah ikut dinilai ulang,
// jadi data lama yang belum rapi (NIK pendek, tagihan lunas tanpa
// metode, KB kategori 4 dari masa sebelum perbaikan, nomor kembar
// lama) tidak membuat aplikasi menolak menyimpan kerja hari ini, dan
// jalan koreksinya tetap terbuka: ubah ke keadaan akhir yang sah
// (untuk tagihan lunas lewat Koreksi Bidan beralasan yang sudah ada).

const PAYMENT_METHODS = ["Tunai", "QRIS", "Transfer"];
const KB_GIVING = ["Pasang Baru", "Suntik Ulang", "Ganti Cara"];
const KB_ACTIONS = [...KB_GIVING, "Cabut", "Penanganan Komplikasi"];
const MANUAL_STOCK_NOTE = "Penyesuaian manual +/-";

function byId(list: AnyRecord[]): Map<string, AnyRecord> {
  return new Map(list.map((x) => [str(x["id"]), x]).filter(([k]) => k) as [string, AnyRecord][]);
}
function changed(before: AnyRecord | undefined, after: AnyRecord, key: string): boolean {
  return !before || JSON.stringify(before[key]) !== JSON.stringify(after[key]);
}
function anyChanged(before: AnyRecord | undefined, after: AnyRecord, keys: string[]): boolean {
  return keys.some((k) => changed(before, after, k));
}
/** Angka JSON sungguhan; string angka dan nilai lain jadi NaN. */
function num(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? v : NaN;
}
// Plafon qty/harga/tarif: angka raksasa yang lolos perbandingan
// >=0 bisa membuat total Infinity lalu tersimpan null. Batas ini
// jauh di atas praktik nyata, di bawah overflow.
const MAX_QTY = 100_000;
const MAX_PRICE = 1_000_000_000_000;
const MAX_TOTAL = 1_000_000_000_000_000;
function normText(v: unknown): string {
  return str(v).trim().toLowerCase();
}
function isValidDate(v: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}
const EPS = 1e-9;
function near(a: number, b: number): boolean {
  return Math.abs(a - b) <= EPS;
}

/**
 * Id kembar baru di daftar yang dijaga #3-5 ditolak: dua catatan
 * se-id membuat selisih terhadap state lama ambigu (satu salinan
 * lama, satu salinan hasil manipulasi). Kembar lama yang jumlahnya
 * tidak bertambah dibiarkan, menghapus salah satunya tetap jalan.
 */
function rejectNewDuplicateIds(current: AnyRecord, next: AnyRecord, keys: string[]): void {
  for (const key of keys) {
    const count = (list: AnyRecord[]) => {
      const m = new Map<string, number>();
      for (const r of list) {
        const id = str(r["id"]);
        if (id) m.set(id, (m.get(id) ?? 0) + 1);
      }
      return m;
    };
    const before = count(asArray(current[key]));
    const after = count(asArray(next[key]));
    for (const [id, n] of after) {
      if (n > 1 && n > (before.get(id) ?? 0)) {
        throw new Error("Simpan ditolak: ada catatan dengan penanda yang sama. Muat ulang halaman lalu masukkan lagi.");
      }
    }
    // Catatan baru tanpa id tidak bisa dilacak selisihnya.
    const noId = (list: AnyRecord[]) => list.filter((r) => !str(r["id"])).length;
    if (noId(asArray(next[key])) > noId(asArray(current[key]))) {
      throw new Error("Simpan ditolak: ada catatan tanpa penanda. Muat ulang halaman lalu masukkan lagi.");
    }
  }
}

function seqOf(value: unknown, pattern: RegExp): number {
  const m = pattern.exec(str(value).trim());
  return m ? Number(m[1]) || 0 : 0;
}
const NO_RM_SEQ = /^RM-\d{4}-(\d+)$/i;
const INVOICE_SEQ = /^INV-\d{8}-(\d+)$/i;

/**
 * Penghitung nomor diturunkan server dari data nyata (audit #7),
 * bukan dipercaya dari kiriman: nilainya adalah yang terbesar
 * antara penghitung tersimpan (tidak pernah mundur) dan nomor
 * terbesar yang benar-benar ada di catatan. Kiriman counter
 * 999999 tanpa catatan pendukung tidak berpengaruh apa pun.
 * Pulihkan cadangan boleh membawa counter cadangannya, tetapi
 * dipagari jumlah catatan di cadangan itu sendiri.
 */
function deriveCounters(
  current: AnyRecord,
  next: AnyRecord,
  opts: { cappedNextCounter?: boolean } = {},
): void {
  const a = asRecord(current["counters"]);
  const b = asRecord(next["counters"]);
  const derive = (
    currentCounter: number,
    nextCounter: number,
    maxSeqNext: number,
    recordCount: number,
  ): number => {
    let value = Math.max(currentCounter, maxSeqNext);
    if (opts.cappedNextCounter) {
      value = Math.max(value, Math.min(nextCounter, maxSeqNext + recordCount + 2));
    }
    return value;
  };
  const patients = asArray(next["patients"]);
  const invoices = asArray(next["invoices"]);
  const queues = asArray(next["queues"]);
  const queueByDate: Record<string, number> = {};
  const currentQueue = asRecord(a["queueByDate"]);
  const nextQueue = asRecord(b["queueByDate"]);
  const dates = new Set([
    ...Object.keys(currentQueue),
    ...queues.map((q) => str(q["date"])).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)),
    ...(opts.cappedNextCounter ? Object.keys(nextQueue) : []),
  ]);
  for (const date of dates) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    const thatDay = queues.filter((q) => str(q["date"]) === date);
    const maxNumber = thatDay.reduce((m, q) => Math.max(m, Number(q["number"]) || 0), 0);
    const value = derive(
      Number(currentQueue[date]) || 0,
      Number(nextQueue[date]) || 0,
      maxNumber,
      thatDay.length,
    );
    if (value > 0) queueByDate[date] = value;
  }
  next["counters"] = {
    noRM: derive(
      Number(a["noRM"]) || 0,
      Number(b["noRM"]) || 0,
      patients.reduce((m, r) => Math.max(m, seqOf(r["noRM"], NO_RM_SEQ)), 0),
      patients.length,
    ),
    invoice: derive(
      Number(a["invoice"]) || 0,
      Number(b["invoice"]) || 0,
      invoices.reduce((m, r) => Math.max(m, seqOf(r["invoiceNo"], INVOICE_SEQ)), 0),
      invoices.length,
    ),
    queueByDate,
  };
}

/**
 * Display publik tidak bisa dipalsukan dari simpan state (audit
 * #7): panggilan saat ini dan riwayatnya dibangun ulang server
 * dari antrean nyata yang dirujuk queueId-nya (nomor, tanggal,
 * ruangan, dan nama pasien diambil dari catatan antrean/pasien,
 * bukan kiriman). Rujukan ke antrean yang tidak ada dibuang.
 */
// Ruangan antrean hanya pilihan layar (akar INTI #4): teks bebas
// di kolom ini pernah tampil ke display publik tanpa login, jadi
// nilai di luar daftar tidak pernah diteruskan ke display dan
// antrean baru/berubah dengan ruangan karangan ditolak simpan.
// "Ruang Bidan" adalah nilai lama sebelum pilihan layar dirinci.
const QUEUE_ROOMS = [
  "Ruang Bidan Poli KIA", "Ruang Persalinan / PONED",
  "Ruang Imunisasi & Tumbuh Kembang", "Ruang Baby Spa & Home Care",
  "Ruang USG Kebidanan", "Ruang Bidan",
];
function safeRoom(v: unknown): string {
  return QUEUE_ROOMS.includes(str(v)) ? str(v) : "";
}

function sanitizeQueueDisplay(next: AnyRecord): void {
  const disp = asRecord(next["queueDisplay"]);
  const queues = byId(asArray(next["queues"]));
  const patients = byId(asArray(next["patients"]));
  const buildCall = (c: AnyRecord): AnyRecord | null => {
    const q = queues.get(str(c["queueId"]));
    if (!q) return null;
    const patient = patients.get(str(q["patientId"]));
    const ts = Number(c["calledTimestamp"]) || 0;
    return {
      queueId: str(q["id"]),
      date: str(q["date"]),
      number: Number(q["number"]) || 0,
      patientName: str(patient?.["name"]) || "Pasien",
      room: safeRoom(q["room"]),
      serviceName: str(q["serviceName"]),
      calledAt: /^\d{2}:\d{2}$/.test(str(c["calledAt"])) ? str(c["calledAt"]) : "",
      calledTimestamp: Math.min(Math.max(0, ts), Date.now()),
    };
  };
  const seen = new Set<string>();
  const history: AnyRecord[] = [];
  for (const h of asArray(disp["history"])) {
    const call = buildCall(h);
    if (call && !seen.has(str(call["queueId"]))) {
      seen.add(str(call["queueId"]));
      history.push(call);
      if (history.length >= 20) break;
    }
  }
  next["queueDisplay"] = {
    ...disp,
    currentCall: buildCall(asRecord(disp["currentCall"])),
    history,
    speechEnabled: disp["speechEnabled"] !== false,
  };
}

/**
 * Klaim BPJS pada keadaan akhir (audit #6): klaim baru atau yang
 * nominal/status/jenisnya berubah wajib nominal angka tak-negatif,
 * status dan jenis pelayanan yang dikenal. Nominal klaim lama
 * khusus Asisten sudah dijaga di enforceAssistantRules. Akar
 * klinis #12: Asisten hanya mencatat klaim baru berstatus awal
 * (Dicatat) dengan nominal terbatas, dan hanya memajukannya ke
 * Diajukan; keputusan Disetujui/Ditolak dan nominal besar khusus
 * Bidan, karena nominal memang disembunyikan dari Asisten.
 */
const BPJS_ASISTEN_MAX = 2_000_000;
function enforceBpjsRules(current: AnyRecord, next: AnyRecord, today: string, role: Role): void {
  const before = byId(asArray(current["bpjsClaims"]));
  const patientIds = idsOf(asArray(next["patients"]));
  const claimCounts = new Map<string, number>();
  for (const c of asArray(next["bpjsClaims"])) {
    const k = `${str(c["patientId"])}|${str(c["date"])}|${str(c["serviceType"])}`;
    claimCounts.set(k, (claimCounts.get(k) ?? 0) + 1);
  }
  for (const c of asArray(next["bpjsClaims"])) {
    const old = before.get(str(c["id"]));
    const key = `${str(c["patientId"])}|${str(c["date"])}|${str(c["serviceType"])}`;
    if (anyChanged(old, c, ["patientId", "date", "serviceType"]) && (claimCounts.get(key) ?? 0) > 1) {
      throw new Error("Simpan ditolak: klaim BPJS pasien, tanggal, dan jenis pelayanan yang sama sudah tercatat.");
    }
    if (!anyChanged(old, c, ["patientId", "date", "amount", "status", "serviceType"])) continue;
    if (!patientIds.has(str(c["patientId"]))) {
      throw new Error("Simpan ditolak: klaim BPJS wajib menunjuk pasien yang ada.");
    }
    if (!isValidDate(str(c["date"])) || str(c["date"]) > today) {
      throw new Error("Simpan ditolak: tanggal pelayanan klaim BPJS wajib tanggal yang sah dan tidak di masa depan.");
    }
    if (!(num(c["amount"]) > 0) || num(c["amount"]) > 100_000_000) {
      throw new Error("Simpan ditolak: nominal klaim BPJS wajib angka positif yang wajar.");
    }
    if (!["ANC", "KB", "Persalinan", "IVA"].includes(str(c["serviceType"]))) {
      throw new Error("Simpan ditolak: jenis pelayanan klaim BPJS tidak dikenal.");
    }
    if (!["Dicatat", "Diajukan", "Disetujui", "Ditolak"].includes(str(c["status"]))) {
      throw new Error("Simpan ditolak: status klaim BPJS tidak dikenal.");
    }
    // Transisi status hanya maju; Disetujui adalah akhir. Klaim baru
    // boleh mulai di status layar mana pun (catatan susulan).
    const from = old ? str(old["status"]) : "";
    const to = str(c["status"]);
    const allowed: Record<string, string[]> = {
      Dicatat: ["Dicatat", "Diajukan", "Disetujui", "Ditolak"],
      Diajukan: ["Diajukan", "Disetujui", "Ditolak"],
      Ditolak: ["Ditolak", "Diajukan"],
      Disetujui: ["Disetujui"],
    };
    if (from && Object.hasOwn(allowed, from) && !allowed[from]!.includes(to)) {
      throw new Error(`Simpan ditolak: status klaim BPJS tidak bisa berubah dari ${from} ke ${to}.`);
    }
    if (role === "asisten") {
      if (!old) {
        if (to !== "Dicatat") {
          throw new Error("Akses ditolak: klaim BPJS baru dari Asisten wajib berstatus awal Dicatat. Status Disetujui khusus Bidan Pemilik.");
        }
        if (num(c["amount"]) > BPJS_ASISTEN_MAX) {
          throw new Error("Akses ditolak: nominal klaim BPJS sebesar itu khusus Bidan Pemilik. Asisten mencatat nominal wajar sampai Rp2.000.000.");
        }
      } else {
        if (anyChanged(old, c, ["patientId", "date", "serviceType"])) {
          throw new Error("Akses ditolak: mengubah pasien, tanggal, atau jenis klaim BPJS yang sudah tercatat hanya untuk Bidan Pemilik.");
        }
        if (to !== from && !(from === "Dicatat" && to === "Diajukan")) {
          throw new Error("Akses ditolak: Asisten hanya bisa memajukan klaim BPJS dari Dicatat ke Diajukan. Keputusan Disetujui atau Ditolak khusus Bidan Pemilik.");
        }
      }
    }
  }
}

/**
 * Register Suite Surat Cetak pada keadaan akhir (100x 21 Des 2026).
 * Dulu surat hanya dicetak dari layar tanpa catatan, nomor selalu
 * mulai 001, jadi nomor yang sama bisa terbit berkali-kali tanpa
 * jejak. Sekarang cetak mencatat register letters dan server
 * menjaga catatan baru/berubah: jenis 7 layar, pasien nyata,
 * tanggal sah tidak masa depan, nomor wajib unik, prasyarat isi
 * jenisnya ada di catatan (hamil/cuti wajib ANC, sertifikat wajib
 * imunisasi, resume/rujukan wajib kunjungan, rujukan wajib tujuan
 * dan diagnosis ICD sah di kunjungan terakhir). SKL tanpa catatan
 * persalinan tetap boleh (lahir di tempat lain); bila ada, layar
 * mengambil data bayi dari catatan itu.
 */
const LETTER_TYPES = ["skl", "hamil", "cuti", "imunisasi", "consent", "resume", "rujukan"];
function enforceLetterRules(current: AnyRecord, next: AnyRecord, today: string): void {
  const before = byId(asArray(current["letters"]));
  const patientIds = idsOf(asArray(next["patients"]));
  const has = (key: string, patientId: string) =>
    asArray(next[key]).some((r) => str(r["patientId"]) === patientId);
  const numberCounts = new Map<string, number>();
  for (const r of asArray(next["letters"])) {
    const n = normText(r["number"]);
    if (n) numberCounts.set(n, (numberCounts.get(n) ?? 0) + 1);
  }
  for (const r of asArray(next["letters"])) {
    const old = before.get(str(r["id"]));
    const number = normText(r["number"]);
    if (anyChanged(old, r, ["number"]) && number && (numberCounts.get(number) ?? 0) > 1) {
      throw new Error("Simpan ditolak: nomor surat sudah dipakai surat lain. Muat ulang halaman supaya nomor berikutnya dihitung dari register terbaru.");
    }
    const letterKeys = str(r["type"]) === "rujukan"
      ? ["type", "number", "patientId", "date", "extra"]
      : ["type", "number", "patientId", "date"];
    if (!anyChanged(old, r, letterKeys)) continue;
    if (!LETTER_TYPES.includes(str(r["type"]))) {
      throw new Error("Simpan ditolak: jenis surat tidak dikenal.");
    }
    if (!patientIds.has(str(r["patientId"]))) {
      throw new Error("Simpan ditolak: surat wajib menunjuk pasien yang ada.");
    }
    if (!isValidDate(str(r["date"])) || str(r["date"]) > today) {
      throw new Error("Simpan ditolak: tanggal surat wajib tanggal yang sah dan tidak di masa depan.");
    }
    if (!number || number.length > 60) {
      throw new Error("Simpan ditolak: nomor surat wajib diisi dan tidak kepanjangan.");
    }
    const type = str(r["type"]);
    const pid = str(r["patientId"]);
    if ((type === "hamil" || type === "cuti") && !has("ancRecords", pid)) {
      throw new Error("Simpan ditolak: surat keterangan hamil/cuti wajib ada catatan ANC pasien ini dulu.");
    }
    if (type === "imunisasi" && !has("immunizations", pid)) {
      throw new Error("Simpan ditolak: sertifikat imunisasi wajib ada catatan imunisasi pasien ini dulu.");
    }
    if (type === "resume" || type === "rujukan") {
      const visits = asArray(next["visits"]).filter((v) => str(v["patientId"]) === pid);
      if (!visits.length) {
        throw new Error("Simpan ditolak: resume/rujukan wajib ada kunjungan SOAP pasien ini dulu.");
      }
      if (type === "rujukan") {
        if (!str(r["extra"]).trim()) {
          throw new Error("Simpan ditolak: surat rujukan wajib menyebut tujuan rujukan.");
        }
        const latest = visits[0] as AnyRecord;
        const icd = asArray(latest["icd10"]);
        if (!icd.some((c) => c["primary"] === true && Object.hasOwn(ICD10_NAMES, str(c["code"])))) {
          throw new Error("Simpan ditolak: surat rujukan wajib diagnosis ICD-10 utama yang sah di kunjungan terakhir.");
        }
      }
    }
  }
}

/**
 * ANC 10T/KSPR pada keadaan akhir (100x 21 Des 2026). Dinilai
 * bila catatan baru atau kolom terkaitnya berubah; catatan lama
 * tak berubah (atau hanya catatan bebasnya) tidak dikunci, dan
 * warisan belum dinilai (skor kosong tanpa faktor) tetap bisa
 * diedit kolom klinisnya. Skor KSPR tidak dipercaya dari
 * kiriman: dihitung ulang dari faktor tersimpan (2 + jumlah
 * faktor layar) dan kelompoknya wajib cocok, jadi skor tinggi
 * tidak bisa disamarkan rendah. HPL/UK dihitung dari HPHT dan
 * tanggal kunjungan. Label K hanya wajib K1-K6, tidak dipaksa
 * sesuai trimester (keputusan pemilik 21 Des 2026: K1 bisa di
 * tempat lain, lalu K2/K3 di sini). Tanpa HPHT, HPL dan UK
 * wajib kosong. ICD-10 wajib dari daftar 164 kode
 * layar dengan nama yang cocok dan tepat satu utama bila diisi;
 * kosong tetap boleh disimpan seperti layar.
 */
const ANC_TEN_T = [
  "1. Timbang BB & Ukur TB", "2. Ukur Tekanan Darah",
  "3. Nilai Status Gizi (LILA)", "4. Ukur TFU",
  "5. Tentukan Presentasi & DJJ", "6. Skrining Status Imunisasi TT",
  "7. Pemberian Tablet Fe", "8. Tes Laboratorium (Hb/Goldar/Triple E)",
  "9. Tata Laksana / Penanganan Kasus", "10. Temu Wicara / Konseling",
];
const KSPR_FACTORS: Record<string, number> = {
  "Terlalu muda hamil I (<= 16 tahun)": 4,
  "Terlalu tua hamil I (>= 35 tahun)": 4,
  "Terlalu lambat hamil I, kawin >= 4 tahun": 4,
  "Terlalu lama hamil lagi (>= 10 tahun)": 4,
  "Terlalu cepat hamil lagi (< 2 tahun)": 4,
  "Terlalu banyak anak (4 atau lebih)": 4,
  "Terlalu tua umur >= 35 tahun": 4,
  "Terlalu pendek (TB <= 145 cm)": 4,
  "Pernah gagal kehamilan (abortus/lahir mati)": 4,
  "Pernah melahirkan dengan tarikan tang/vakum, uri dirogoh, atau infus/transfusi": 4,
  "Pernah operasi sesar (SC)": 8,
  "Penyakit pada ibu hamil (Kurang darah/Anemia, Malaria, TBC, Payah jantung, DM, PMS)": 4,
  "Bengkak pada muka/tungkai dan tekanan darah tinggi (Preeklamsia ringan)": 4,
  "Hamil kembar 2 atau lebih (Gemelli)": 4,
  "Hamil kembar air (Hidramnion)": 4,
  "Bayi mati dalam kandungan (IUFD)": 4,
  "Kehamilan lebih bulan (Serotinus >= 42 minggu)": 4,
  "Letak sungsang atau letak lintang": 8,
  "Perdarahan dalam kehamilan ini": 8,
  "Preeklamsia berat / kejang-kejang (Eklamsia)": 8,
};
// Cermin ICD10_LIST layar (data-ref.ts, 164 kode): kode -> nama.
export const ICD10_NAMES: Record<string, string> = {
  "Z34.0": "Pengawasan kehamilan normal pertama", "Z34.8": "Pengawasan kehamilan normal lainnya", "Z34.9": "Pengawasan kehamilan normal, tidak spesifik", "Z33": "Kehamilan terkonfirmasi",
  "Z36.9": "Skrining antenatal, tidak spesifik", "O20.0": "Abortus iminens", "O03.4": "Abortus inkomplit tanpa komplikasi", "O03.9": "Abortus komplit atau tidak spesifik tanpa komplikasi",
  "O02.0": "Blighted ovum dan mola nonhidatidosa", "O02.1": "Missed abortion / dead conceptus", "O00.1": "Kehamilan tuba / ektopik", "O00.0": "Kehamilan abdominal",
  "O01.0": "Mola hidatidosa klasik", "O01.1": "Mola hidatidosa inkomplit dan parsial", "O21.0": "Hiperemesis gravidarum ringan / emesis gravidarum", "O21.1": "Hiperemesis gravidarum dengan gangguan metabolik",
  "O08.0": "Infeksi traktus genital dan panggul sesudah abortus, kehamilan ektopik atau mola", "O08.1": "Perdarahan lambat atau berlebihan sesudah abortus, kehamilan ektopik atau mola", "O08.3": "Syok sesudah abortus, kehamilan ektopik atau mola", "O08.5": "Gangguan metabolik sesudah abortus, kehamilan ektopik atau mola",
  "O08.6": "Kerusakan organ dan jaringan panggul sesudah abortus, kehamilan ektopik atau mola", "O10.0": "Hipertensi esensial yang sudah ada, menyulitkan kehamilan", "O11": "Gangguan hipertensi yang sudah ada dengan proteinuria tumpang tindih", "O13": "Hipertensi gestasional tanpa proteinuria bermakna",
  "O14.0": "Preeklamsia sedang", "O14.1": "Preeklamsia berat", "O14.2": "Sindrom HELLP", "O15.0": "Eklamsia pada kehamilan",
  "O22.4": "Hemoroid pada kehamilan", "O23.3": "Infeksi bagian lain traktus urinarius pada kehamilan / ISK", "O23.5": "Infeksi traktus genital pada kehamilan", "O24.3": "Diabetes melitus yang sudah ada, tidak spesifik",
  "O24.4": "Diabetes melitus yang timbul pada kehamilan", "O99.2": "Penyakit endokrin, gizi, dan metabolik menyulitkan kehamilan", "O25": "Malnutrisi pada kehamilan", "O26.2": "Asuhan kehamilan pada abortus berulang",
  "O26.6": "Gangguan hati pada kehamilan, persalinan, dan nifas", "O30.0": "Kehamilan kembar dua", "O30.1": "Kehamilan kembar tiga", "O31.8": "Komplikasi lain khusus kehamilan ganda",
  "O32.1": "Asuhan ibu karena presentasi sungsang", "O32.2": "Asuhan ibu karena letak lintang dan oblik", "O34.0": "Asuhan ibu karena malformasi kongenital uterus", "O34.1": "Asuhan ibu karena tumor korpus uterus",
  "O34.2": "Asuhan ibu karena bekas luka uterus dari operasi sebelumnya", "O34.3": "Asuhan ibu karena inkompetensi serviks", "O34.8": "Asuhan ibu karena kelainan lain organ panggul", "O35.9": "Asuhan ibu karena kelainan atau kerusakan janin yang diduga, tidak spesifik",
  "O36.0": "Asuhan ibu karena isoimunisasi rhesus", "O36.2": "Asuhan ibu karena hidrops fetalis", "O36.4": "Asuhan ibu karena kematian janin dalam kandungan / IUFD", "O36.5": "Asuhan ibu karena pertumbuhan janin buruk / IUGR",
  "O36.6": "Asuhan ibu karena pertumbuhan janin berlebihan / makrosomia", "O40": "Polihidramnion", "O41.0": "Oligohidramnion", "O41.1": "Infeksi kantong dan selaput ketuban / korioamnionitis",
  "O42.2": "Ketuban pecah dini, persalinan ditunda terapi", "O42.0": "Ketuban pecah dini, persalinan mulai dalam 24 jam", "O42.1": "Ketuban pecah dini, persalinan mulai sesudah 24 jam", "O43.2": "Plasenta akreta",
  "O44.1": "Plasenta previa dengan perdarahan", "O45.8": "Solusio plasenta lain", "O48": "Kehamilan lewat waktu / postterm", "O26.9": "Kondisi terkait kehamilan, tidak spesifik",
  "O99.0": "Anemia menyulitkan kehamilan, persalinan, dan nifas", "O26.0": "Kenaikan berat badan berlebih pada kehamilan", "O26.1": "Kenaikan berat badan rendah pada kehamilan", "O47.0": "Persalinan palsu sebelum 37 minggu lengkap",
  "O47.1": "Persalinan palsu pada atau sesudah 37 minggu lengkap", "O60.0": "Persalinan prematur tanpa kelahiran", "O60.1": "Persalinan prematur dengan kelahiran prematur", "O62.0": "Kontraksi uterus primer tidak adekuat",
  "O62.1": "Inersia uterus sekunder", "O63.0": "Kala satu memanjang", "O63.1": "Kala dua memanjang", "O64.0": "Persalinan macet karena rotasi kepala janin tidak lengkap",
  "O64.1": "Persalinan macet karena presentasi sungsang", "O65.4": "Persalinan macet karena disproporsi fetopelvik, tidak spesifik", "O68.0": "Persalinan menyulitkan karena kelainan denyut jantung janin", "O68.2": "Persalinan menyulitkan karena kelainan denyut jantung janin dengan mekonium",
  "O70.0": "Laserasi perineum derajat satu saat persalinan", "O70.1": "Laserasi perineum derajat dua saat persalinan", "O70.2": "Laserasi perineum derajat tiga saat persalinan", "O70.3": "Laserasi perineum derajat empat saat persalinan",
  "O72.0": "Perdarahan kala tiga", "O72.1": "Perdarahan pascapersalinan dini lain", "O72.2": "Perdarahan pascapersalinan lambat dan sekunder", "O73.0": "Plasenta tertahan tanpa perdarahan",
  "O73.1": "Bagian plasenta dan selaput tertahan tanpa perdarahan", "O75.7": "Persalinan pervaginam sesudah operasi sesar sebelumnya", "O80.0": "Persalinan spontan presentasi kepala", "O80.1": "Persalinan spontan presentasi sungsang",
  "O80.8": "Persalinan tunggal spontan lain", "O80.9": "Persalinan tunggal spontan, tidak spesifik", "O81.4": "Persalinan tunggal dengan vakum", "O82.0": "Persalinan sesar elektif",
  "O82.1": "Persalinan sesar darurat", "Z37.0": "Hasil persalinan: satu bayi lahir hidup", "Z37.1": "Hasil persalinan: satu bayi lahir mati", "Z37.2": "Hasil persalinan: kembar, keduanya lahir hidup",
  "Z39.0": "Perawatan dan pemeriksaan segera sesudah melahirkan", "Z39.1": "Perawatan dan pemeriksaan ibu menyusui", "Z39.2": "Tindak lanjut nifas rutin", "O85": "Sepsis nifas",
  "O86.0": "Infeksi luka operasi obstetri", "O86.1": "Infeksi lain traktus genital sesudah persalinan", "O86.2": "Infeksi traktus urinarius sesudah persalinan", "O87.1": "Tromboflebitis vena dalam pada nifas",
  "O90.1": "Dehisensi luka perineum obstetri", "O91.0": "Infeksi puting terkait persalinan", "O91.1": "Abses payudara terkait persalinan", "O91.2": "Mastitis nonpurulen terkait persalinan",
  "O92.1": "Puting retak terkait persalinan", "O92.4": "Hipogalaktia", "O92.5": "Laktasi terhambat", "O92.7": "Gangguan laktasi lain dan tidak spesifik",
  "Z38.0": "Bayi tunggal lahir di fasilitas kesehatan", "Z38.1": "Bayi tunggal lahir di luar fasilitas kesehatan", "P07.1": "Berat lahir rendah lain", "P07.3": "Bayi prematur lain",
  "P08.1": "Bayi besar untuk usia kehamilan lain", "P22.1": "Takipnea sementara bayi baru lahir", "P36.9": "Sepsis bakteri bayi baru lahir, tidak spesifik", "P38": "Omfalitis bayi baru lahir dengan atau tanpa perdarahan ringan",
  "P59.9": "Ikterus neonatorum, tidak spesifik", "P70.4": "Hipoglikemia neonatus lain", "P92.5": "Kesulitan menyusu pada payudara", "Z30.0": "Konseling dan nasihat umum kontrasepsi",
  "Z30.1": "Pemasangan alat kontrasepsi dalam rahim", "Z30.2": "Sterilisasi", "Z30.4": "Pengawasan pemakaian kontrasepsi", "Z30.5": "Pengawasan alat kontrasepsi dalam rahim",
  "Z30.8": "Asuhan kontrasepsi lain", "Z30.9": "Asuhan kontrasepsi, tidak spesifik", "Z31.6": "Konseling dan nasihat umum prokreasi", "N92.1": "Metroragia dan menometroragia",
  "N93.8": "Perdarahan uterus dan vagina abnormal lain yang spesifik", "T83.3": "Komplikasi mekanik alat kontrasepsi dalam rahim", "Z23": "Kebutuhan imunisasi terhadap penyakit tunggal", "Z24.6": "Kebutuhan imunisasi terhadap hepatitis virus",
  "Z25.1": "Kebutuhan imunisasi terhadap influenza", "Z27.1": "Kebutuhan imunisasi terhadap difteri, tetanus, dan pertusis kombinasi", "Z27.2": "Kebutuhan imunisasi terhadap difteri, tetanus, pertusis, dan tifoid-paratifoid", "Z27.3": "Kebutuhan imunisasi terhadap difteri, tetanus, pertusis, dan polio",
  "Z27.4": "Kebutuhan imunisasi terhadap campak, gondongan, dan rubela", "Z27.8": "Kebutuhan imunisasi terhadap kombinasi penyakit infeksi lain", "Z28.0": "Imunisasi tidak dilakukan karena kontraindikasi", "Z00.1": "Pemeriksaan kesehatan rutin anak",
  "Z00.0": "Pemeriksaan medis umum", "Z01.4": "Pemeriksaan ginekologi umum", "Z12.4": "Skrining khusus neoplasma serviks", "Z12.3": "Skrining khusus neoplasma payudara",
  "E45": "Retardasi perkembangan akibat malnutrisi protein-energi", "E43": "Malnutrisi protein-energi berat, tidak spesifik", "E44.0": "Malnutrisi protein-energi sedang", "J06.9": "Infeksi saluran pernapasan akut atas, tidak spesifik",
  "A09": "Diare dan gastroenteritis yang diduga berasal dari infeksi", "R50.9": "Demam, tidak spesifik", "N76.0": "Vaginitis akut", "N72": "Penyakit radang serviks uteri",
  "D50.9": "Anemia defisiensi besi, tidak spesifik", "I10": "Hipertensi esensial primer", "E11.9": "Diabetes melitus tipe 2 tanpa komplikasi", "N39.0": "Infeksi traktus urinarius, lokasi tidak spesifik",
};
function enforceAncRules(
  current: AnyRecord, next: AnyRecord, patientIds: Set<string>, today: string,
): void {
  const before = byId(asArray(current["ancRecords"]));
  const seen = new Set<string>();
  for (const r of asArray(current["ancRecords"])) {
    seen.add(`${str(r["patientId"])}|${str(r["date"])}`);
  }
  const addDays = (iso: string, days: number) => {
    const d = new Date(`${iso}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + days);
    return d.toISOString().slice(0, 10);
  };
  const daysBetween = (a: string, b: string) =>
    Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);
  const fieldNum = (v: unknown): number | null => {
    if (v === "" || v == null) return null;
    const n = typeof v === "number" ? v : Number(str(v).replace(",", "."));
    return Number.isFinite(n) ? n : NaN;
  };
  const range = (v: unknown, lo: number, hi: number, label: string) => {
    const n = fieldNum(v);
    if (n === null) return;
    if (!(n >= lo && n <= hi)) {
      throw new Error(`Simpan ditolak: ${label} tidak masuk akal (${str(v)}). Periksa lagi lalu simpan.`);
    }
  };
  for (const r of asArray(next["ancRecords"])) {
    const old = before.get(str(r["id"]));
    const identityChanged = anyChanged(old, r, [
      "patientId", "date", "visitLabel", "hpht", "hpl", "ukWeeks",
      "ksprFactors", "ksprScore", "ksprGroup", "checklist10T", "icd10",
    ]);
    if (!identityChanged && !anyChanged(old, r, [
      "time", "gpa", "td", "bbtb", "lila", "tfu", "djj", "tt", "fe",
      "hb", "proteinUrine", "nextVisitDate",
    ])) {
      continue;
    }
    if (!patientIds.has(str(r["patientId"]))) {
      throw new Error("Simpan ditolak: pemeriksaan ANC wajib menunjuk ibu yang ada. Muat ulang halaman lalu masukkan lagi.");
    }
    if (!isValidDate(str(r["date"])) || str(r["date"]) > today) {
      throw new Error("Simpan ditolak: tanggal kunjungan ANC wajib tanggal yang sah dan tidak di masa depan.");
    }
    if (str(r["time"]) && !/^([01]\d|2[0-3]):[0-5]\d$/.test(str(r["time"]))) {
      throw new Error("Simpan ditolak: jam kunjungan ANC wajib jam yang sah, misalnya 09:00.");
    }
    const label = str(r["visitLabel"]);
    if (!["K1", "K2", "K3", "K4", "K5", "K6"].includes(label)) {
      throw new Error("Simpan ditolak: label kunjungan ANC harus K1 sampai K6.");
    }
    const hpht = str(r["hpht"]);
    if (hpht) {
      if (!isValidDate(hpht) || hpht > str(r["date"])) {
        throw new Error("Simpan ditolak: HPHT wajib tanggal yang sah dan tidak sesudah tanggal kunjungan ANC.");
      }
      const ukDays = daysBetween(hpht, str(r["date"]));
      if (ukDays > 45 * 7) {
        throw new Error("Simpan ditolak: usia kehamilan dari HPHT lewat 45 minggu. Periksa HPHT-nya lalu simpan lagi.");
      }
      if (str(r["hpl"]) !== addDays(hpht, 280)) {
        throw new Error("Simpan ditolak: HPL wajib HPHT ditambah 280 hari. Periksa HPHT-nya lalu simpan lagi.");
      }
      const uk = Math.floor(ukDays / 7);
      if (fieldNum(r["ukWeeks"]) !== uk) {
        throw new Error(`Simpan ditolak: usia kehamilan wajib ${uk} minggu dari HPHT ke tanggal kunjungan. Muat ulang halaman lalu simpan lagi.`);
      }
    } else if (str(r["hpl"]) || fieldNum(r["ukWeeks"]) !== null) {
      throw new Error("Simpan ditolak: tanpa HPHT, HPL dan usia kehamilan wajib dikosongkan.");
    }
    if (str(r["gpa"]) && !/^G\d{1,2}P\d{1,2}A\d{1,2}$/i.test(str(r["gpa"]).trim())) {
      throw new Error("Simpan ditolak: status obstetri wajib bentuk G-P-A, misalnya G2P1A0.");
    }
    const td = str(r["td"]).trim().match(/^(\d{2,3})\s*\/\s*(\d{2,3})$/);
    if (str(r["td"]).trim() && (!td || !(Number(td[1]) >= 50 && Number(td[1]) <= 300
      && Number(td[2]) >= 30 && Number(td[2]) <= 200 && Number(td[1]) > Number(td[2])))) {
      throw new Error(`Simpan ditolak: tekanan darah ibu ANC tidak masuk akal (${str(r["td"])}), misalnya 120/80.`);
    }
    if (str(r["bbtb"])) {
      const m = str(r["bbtb"]).match(/([\d.,]+)\s*\/\s*([\d.,]+)/);
      const bb = m ? Number(m[1].replace(",", ".")) : NaN;
      const tb = m ? Number(m[2].replace(",", ".")) : NaN;
      if (!(bb >= 20 && bb <= 300 && tb >= 100 && tb <= 220)) {
        throw new Error(`Simpan ditolak: BB/TB ibu ANC tidak masuk akal (${str(r["bbtb"])}), misalnya 58 / 156.`);
      }
    }
    range(r["lila"], 10, 60, "LILA ibu ANC (cm)");
    range(r["tfu"], 0, 60, "TFU ANC (cm)");
    range(r["djj"], 50, 240, "DJJ ANC (x/menit)");
    range(r["hb"], 2, 25, "Hb ANC (g/dL)");
    const fe = fieldNum(r["fe"]);
    if (fe !== null && (!Number.isInteger(fe) || fe < 0 || fe > 200)) {
      throw new Error("Simpan ditolak: jumlah tablet Fe harus bilangan bulat 0 sampai 200.");
    }
    if (str(r["tt"]) && !["TT1", "TT2", "TT3", "TT4", "TT5"].includes(str(r["tt"]))) {
      throw new Error("Simpan ditolak: status imunisasi TT harus TT1 sampai TT5 atau dikosongkan.");
    }
    if (str(r["proteinUrine"]) && !["-", "+1", "+2", "+3"].includes(str(r["proteinUrine"]))) {
      throw new Error("Simpan ditolak: protein urine harus -, +1, +2, atau +3.");
    }
    if (str(r["nextVisitDate"]) && (!isValidDate(str(r["nextVisitDate"]))
      || str(r["nextVisitDate"]) < str(r["date"]))) {
      throw new Error("Simpan ditolak: jadwal kontrol berikutnya ANC tidak boleh sebelum tanggal kunjungannya.");
    }
    if (identityChanged) {
      const checklist = r["checklist10T"];
      if (!Array.isArray(checklist)
        || checklist.some((t) => !ANC_TEN_T.includes(str(t)))
        || new Set(checklist.map(str)).size !== checklist.length) {
        throw new Error("Simpan ditolak: checklist 10T wajib dari daftar layar tanpa dobel. Muat ulang halaman lalu simpan lagi.");
      }
      const factors = r["ksprFactors"];
      // Warisan belum dinilai: skor kosong tanpa faktor, editnya
      // tetap jalan; catatan baru wajib membawa faktornya.
      const belumDinilai = old && old["ksprFactors"] == null && factors == null
        && (r["ksprScore"] === "" || r["ksprScore"] == null);
      if (!belumDinilai) {
        if (!Array.isArray(factors)
          || factors.some((f) => !Object.hasOwn(KSPR_FACTORS, str(f)))
          || new Set(factors.map(str)).size !== factors.length) {
          throw new Error("Simpan ditolak: faktor risiko KSPR wajib dari daftar layar tanpa dobel. Muat ulang halaman lalu skrining lagi.");
        }
        const score = 2 + factors.reduce((s, f) => s + KSPR_FACTORS[str(f)], 0);
        if (num(r["ksprScore"]) !== score) {
          throw new Error(`Simpan ditolak: skor KSPR wajib ${score} dari faktor risikonya. Skrining ulang lalu simpan.`);
        }
        const group = score >= 12 ? "KRST" : score >= 6 ? "KRT" : "KRR";
        if (str(r["ksprGroup"]) !== group) {
          throw new Error(`Simpan ditolak: kelompok KSPR wajib ${group} untuk skor ${score}. Skrining ulang lalu simpan.`);
        }
      }
      const icd = r["icd10"];
      if (icd != null) {
        if (!Array.isArray(icd)) {
          throw new Error("Simpan ditolak: daftar ICD-10 ANC tidak dikenal. Muat ulang halaman lalu pilih lagi.");
        }
        const codes = new Set<string>();
        let primaries = 0;
        for (const c of asArray(icd)) {
          const code = str(c["code"]);
          if (!Object.hasOwn(ICD10_NAMES, code) || str(c["name"]) !== ICD10_NAMES[code] || codes.has(code)) {
            throw new Error(`Simpan ditolak: kode ICD-10 ${code || "(kosong)"} tidak ada di daftar layar atau dobel. Pilih dari daftar lalu simpan.`);
          }
          codes.add(code);
          if (c["primary"] === true) primaries++;
        }
        if (icd.length !== codes.size || (icd.length > 0 && primaries !== 1)) {
          throw new Error("Simpan ditolak: ICD-10 ANC wajib tepat satu diagnosis utama. Periksa pilihannya lalu simpan.");
        }
      }
      const key = `${str(r["patientId"])}|${str(r["date"])}`;
      const oldKey = old ? `${str(old["patientId"])}|${str(old["date"])}` : "";
      if (key !== oldKey && seen.has(key)) {
        throw new Error("Simpan ditolak: pemeriksaan ANC ibu ini pada tanggal yang sama sudah tercatat. Periksa riwayat ANC-nya supaya tidak dobel.");
      }
      seen.add(key);
    }
  }
}

/**
 * KB WHO MEC pada keadaan akhir (audit #3, diperkuat 100x
 * 21 Des 2026). Dinilai bila catatan baru atau kolom terkaitnya
 * berubah; catatan lama tak berubah (atau hanya catatan bebasnya)
 * tidak terkunci. Kategori tidak lagi dipercaya dari kiriman:
 * jawaban skrining (mecAnswers, disimpan layar) dihitung ulang di
 * sini dengan aturan yang sama seperti evaluateWhoMec layar, dan
 * mecCategory wajib sama hasilnya. Catatan baru dan edit
 * pasien/tindakan/metode/kategori wajib membawa jawaban skrining.
 * Cabut dan Penanganan Komplikasi tidak pernah diblokir kategori:
 * ibu berkategori 4 justru harus bisa dicabut alatnya. Kategori 4
 * pada pemberian ditolak untuk peran mana pun; kategori 3 wajib
 * alasan tertulis. Jadwal kembali pemberian suntik/pil/implan
 * tidak boleh lewat masa proteksinya (IUD/kondom bebas, kontrol
 * lebih awal selalu boleh); layar KB tidak terhubung stok
 * farmasi, jadi tidak ada potongan stok yang dijaga di sini.
 */
const KB_METHOD_DAYS: Record<string, number> = {
  "Suntik 1 Bulan": 28, "Suntik 3 Bulan": 84, "Pil Kombinasi": 28,
  "Pil Progestin": 28, "IUD / AKDR": 365 * 8, "Implan": 365 * 3, "Kondom": 30,
};
const KB_QUESTIONS = [
  "hipertensi_berat", "hipertensi_sedang", "menyusui_6mgg", "menyusui_6bln",
  "kanker_payudara", "dvt_stroke", "migrain_aura", "perokok_35",
  "perdarahan_abnormal", "pid_infeksi", "hamil_dicurigai",
];
function evaluateWhoMec(method: string, ans: AnyRecord): number {
  let cat = 1;
  const set = (c: number) => { if (c > cat) cat = c; };
  const yes = (k: string) => ans[k] === true;
  if (yes("hamil_dicurigai") && method !== "Kondom") set(4);
  if (method === "Pil Kombinasi" || method === "Suntik 1 Bulan") {
    if (yes("menyusui_6mgg")) set(4); else if (yes("menyusui_6bln")) set(3);
    if (yes("hipertensi_berat")) set(4); else if (yes("hipertensi_sedang")) set(3);
    if (yes("dvt_stroke")) set(4);
    if (yes("migrain_aura")) set(4);
    if (yes("perokok_35")) set(3);
    if (yes("kanker_payudara")) set(4);
  } else if (method === "Suntik 3 Bulan" || method === "Pil Progestin" || method === "Implan") {
    if (yes("kanker_payudara")) set(4);
    if (yes("dvt_stroke") && method === "Suntik 3 Bulan") set(3);
    if (yes("hipertensi_berat") && method === "Suntik 3 Bulan") set(3);
    if (yes("perdarahan_abnormal")) set(3);
    if (yes("menyusui_6mgg") && method === "Suntik 3 Bulan") set(3);
  } else if (method === "IUD / AKDR") {
    if (yes("pid_infeksi")) set(4);
    if (yes("perdarahan_abnormal")) set(4);
  }
  return cat;
}
function enforceKbRules(
  current: AnyRecord, next: AnyRecord, patientIds: Set<string>, today: string,
): void {
  const before = byId(asArray(current["kbRecords"]));
  const seen = new Set<string>();
  for (const r of asArray(current["kbRecords"])) {
    seen.add(`${str(r["patientId"])}|${str(r["date"])}|${str(r["actionType"])}|${str(r["method"])}`);
  }
  const addDays = (iso: string, days: number) => {
    const d = new Date(`${iso}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + days);
    return d.toISOString().slice(0, 10);
  };
  for (const r of asArray(next["kbRecords"])) {
    const old = before.get(str(r["id"]));
    const identityChanged = anyChanged(old, r, [
      "patientId", "actionType", "method", "mecCategory", "mecAnswers",
    ]);
    if (!identityChanged && !anyChanged(old, r, [
      "mecOverrideReason", "date", "nextVisitDate", "acceptorStatus",
      "time", "td", "bb",
    ])) {
      continue;
    }
    if (!patientIds.has(str(r["patientId"]))) {
      throw new Error("Simpan ditolak: pelayanan KB wajib menunjuk akseptor yang ada. Muat ulang halaman lalu masukkan lagi.");
    }
    if (!KB_ACTIONS.includes(str(r["actionType"]))) {
      throw new Error("Simpan ditolak: jenis tindakan KB tidak dikenal.");
    }
    const method = str(r["method"]);
    if (!Object.hasOwn(KB_METHOD_DAYS, method)) {
      throw new Error("Simpan ditolak: metode KB harus salah satu metode di layar KB.");
    }
    if (str(r["acceptorStatus"]) && !["Baru", "Lama"].includes(str(r["acceptorStatus"]))) {
      throw new Error("Simpan ditolak: status akseptor harus Baru atau Lama.");
    }
    if (!isValidDate(str(r["date"])) || str(r["date"]) > today) {
      throw new Error("Simpan ditolak: tanggal pelayanan KB wajib tanggal yang sah dan tidak di masa depan.");
    }
    if (str(r["time"]) && !/^([01]\d|2[0-3]):[0-5]\d$/.test(str(r["time"]))) {
      throw new Error("Simpan ditolak: jam pelayanan KB wajib jam yang sah, misalnya 09:00.");
    }
    const td = str(r["td"]).trim().match(/^(\d{2,3})\s*\/\s*(\d{2,3})$/);
    if (str(r["td"]).trim() && (!td || !(Number(td[1]) >= 50 && Number(td[1]) <= 300
      && Number(td[2]) >= 30 && Number(td[2]) <= 200 && Number(td[1]) > Number(td[2])))) {
      throw new Error(`Simpan ditolak: tekanan darah ibu KB tidak masuk akal (${str(r["td"])}), misalnya 120/80.`);
    }
    if (r["bb"] !== "" && r["bb"] != null) {
      const bb = typeof r["bb"] === "number" ? r["bb"] : Number(str(r["bb"]).replace(",", "."));
      if (!(bb >= 20 && bb <= 300)) {
        throw new Error(`Simpan ditolak: berat badan ibu KB tidak masuk akal (${str(r["bb"])} kg).`);
      }
    }
    const cat = num(r["mecCategory"]);
    if (!Number.isInteger(cat) || cat < 1 || cat > 4) {
      throw new Error("Simpan ditolak: kategori WHO MEC harus 1 sampai 4 dari hasil skrining.");
    }
    if (identityChanged) {
      const ans = r["mecAnswers"];
      // Catatan warisan sebelum jawaban skrining disimpan: editnya
      // tetap dinilai dari kategori tercatat (jalan koreksi lama
      // tidak ditutup), catatan baru wajib membawa jawabannya.
      const warisanTanpaJawaban = old && old["mecAnswers"] == null && ans == null;
      if (!warisanTanpaJawaban
        && (!ans || typeof ans !== "object" || Array.isArray(ans))) {
        throw new Error("Simpan ditolak: jawaban skrining WHO MEC wajib ikut tersimpan. Muat ulang halaman lalu skrining lagi.");
      }
      if (!warisanTanpaJawaban) {
      for (const [k, v] of Object.entries(ans as AnyRecord)) {
        if (!KB_QUESTIONS.includes(k) || typeof v !== "boolean") {
          throw new Error("Simpan ditolak: jawaban skrining WHO MEC tidak dikenal. Muat ulang halaman lalu skrining lagi.");
        }
      }
      const hitung = evaluateWhoMec(method, ans as AnyRecord);
      if (cat !== hitung) {
        throw new Error(`Simpan ditolak: kategori WHO MEC ${cat} tidak sama dengan hasil skriningnya (kategori ${hitung}). Skrining ulang lalu simpan.`);
      }
      }
    }
    // Dobel dinilai juga bila hanya tanggalnya yang diedit (akar
    // klinis #13): memindah tanggal ke pelayanan yang sama persis
    // tidak boleh membuat dua catatan kembar.
    if (identityChanged || changed(old, r, "date")) {
      const key = `${str(r["patientId"])}|${str(r["date"])}|${str(r["actionType"])}|${method}`;
      const oldKey = old
        ? `${str(old["patientId"])}|${str(old["date"])}|${str(old["actionType"])}|${str(old["method"])}`
        : "";
      if (key !== oldKey && seen.has(key)) {
        throw new Error("Simpan ditolak: pelayanan KB yang sama untuk akseptor ini pada tanggal yang sama sudah tercatat. Periksa riwayat KB-nya supaya tidak dobel.");
      }
      seen.add(key);
    }
    if (str(r["nextVisitDate"]) && (!isValidDate(str(r["nextVisitDate"]))
      || str(r["nextVisitDate"]) < str(r["date"]))) {
      throw new Error("Simpan ditolak: tanggal kembali KB tidak boleh sebelum tanggal pelayanannya.");
    }
    if (!KB_GIVING.includes(str(r["actionType"]))) continue;
    if (cat >= 4) {
      throw new Error(
        `Simpan ditolak: ${method} masuk WHO MEC kategori 4 untuk ibu ini, jadi pemberiannya tidak bisa dicatat. Pilih metode lain atau rujuk.`,
      );
    }
    if (cat === 3 && str(r["mecOverrideReason"]).trim().length < 4) {
      throw new Error("Simpan ditolak: pelayanan KB WHO MEC kategori 3 wajib membawa alasan tertulis.");
    }
    if (method !== "IUD / AKDR" && method !== "Kondom" && str(r["nextVisitDate"])
      && str(r["nextVisitDate"]) > addDays(str(r["date"]), KB_METHOD_DAYS[method])) {
      throw new Error(`Simpan ditolak: tanggal kembali ${method} lewat masa proteksinya (${KB_METHOD_DAYS[method]} hari). Periksa jadwal kembalinya.`);
    }
  }
}

/**
 * Kasir pada keadaan akhir (audit #4). Bila item/total/status/
 * metode/jumlah bayar catatan baru atau berubah, item divalidasi,
 * total DIHITUNG ULANG dari item (angka total kiriman tidak pernah
 * dipercaya; total negatif atau bukan angka ditolak), status lunas
 * wajib metode Tunai/QRIS/Transfer, dan jumlah bayar mengikuti
 * total hitungan (lunas) atau nol (belum lunas). Tagihan lama yang
 * tidak berubah di kolom itu tampil apa adanya, termasuk lunas lama
 * tanpa metode dan penguncian shift-nya; mengubah tagihan lunas/
 * terkunci tetap hanya lewat Koreksi Bidan beralasan yang sudah ada.
 * Akar klinis #11: kunci shift tidak bisa dibuka lagi, catatan
 * tutup kasir lama tidak bisa diubah/dihapus, jejak koreksi hanya
 * boleh bertambah (tidak terhapus/ditimpa), dan tagihan lunas/
 * terkunci/berkoreksi tidak bisa dihapus untuk dibuat ulang.
 * Tutup kasir baru wajib cocok dengan tagihan yang dikuncinya.
 */
function enforceInvoiceRules(
  current: AnyRecord, next: AnyRecord, role: Role, today: string, restore = false,
): void {
  const before = byId(asArray(current["invoices"]));
  const patientIds = idsOf(asArray(next["patients"]));
  {
    const nextShifts = byId(asArray(next["shiftClosings"]));
    for (const oldShift of restore ? [] : asArray(current["shiftClosings"])) {
      const after = nextShifts.get(str(oldShift["id"]));
      if (!after || JSON.stringify(after) !== JSON.stringify(oldShift)) {
        throw new Error("Simpan ditolak: riwayat tutup kasir yang sudah tercatat tidak bisa diubah atau dihapus. Koreksi tagihannya lewat jalur Koreksi beralasan supaya jejaknya jelas.");
      }
    }
    const beforeShifts = byId(asArray(current["shiftClosings"]));
    // Restore: SEMUA tutup kasir cadangan direkonsiliasi, bukan
    // hanya yang baru; shift karangan di berkas cadangan tidak
    // bisa masuk hanya karena jalurnya pulihkan.
    for (const shift of asArray(next["shiftClosings"])) {
      if (!restore && beforeShifts.has(str(shift["id"]))) continue;
      const locked = asArray(next["invoices"])
        .filter((inv) => str(inv["shiftId"]) === str(shift["id"]) && inv["locked"]);
      const byMethod = asRecord(shift["byMethod"]);
      // Jumlah per tagihan seperti layar membacanya: paidAmount,
      // tagihan lama tanpa paidAmount memakai totalnya.
      const amountOf = (inv: AnyRecord) => num(inv["paidAmount"]) || num(inv["total"]) || 0;
      const methodTotal = (m: string) => locked
        .filter((inv) => (PAYMENT_METHODS.includes(str(inv["method"])) ? str(inv["method"]) : "Lainnya") === m)
        .reduce((s, inv) => s + amountOf(inv), 0);
      const total = locked.reduce((s, inv) => s + amountOf(inv), 0);
      if (!isValidDate(str(shift["date"])) || str(shift["date"]) > today
        || !locked.length
        || locked.some((inv) => str(inv["status"]) !== "lunas" || amountOf(inv) < 0)
        || num(shift["txCount"]) !== locked.length
        || !(num(shift["total"]) >= 0) || num(shift["total"]) > MAX_TOTAL
        || !near(num(shift["total"]), total)
        || [...PAYMENT_METHODS, "Lainnya"].some((m) => !near(num(byMethod[m]) || 0, methodTotal(m)))) {
        throw new Error(restore
          ? "Struktur cadangan tidak sesuai: ada tutup kasir yang tidak cocok dengan tagihan lunas yang dikuncinya."
          : "Simpan ditolak: tutup kasir wajib cocok dengan tagihan lunas yang dikuncinya (jumlah transaksi, total, dan rincian metodenya). Muat ulang halaman lalu tutup kasir lagi.");
      }
    }
    if (restore) {
      // Tagihan menunjuk shift wajib terkunci di shift yang ada;
      // shiftId karangan/tanpa kunci lolos hitungan rekonsiliasi.
      for (const inv of asArray(next["invoices"])) {
        if (str(inv["shiftId"])
          && (!inv["locked"] || !nextShifts.has(str(inv["shiftId"])))) {
          throw new Error("Struktur cadangan tidak sesuai: ada tagihan menunjuk tutup kasir yang tidak ada atau tidak terkunci.");
        }
      }
    }
    const nextInvoices = byId(asArray(next["invoices"]));
    for (const oldInv of asArray(current["invoices"])) {
      if (nextInvoices.has(str(oldInv["id"]))) continue;
      if (str(oldInv["status"]) === "lunas" || oldInv["locked"] || str(oldInv["shiftId"])
        || asArray(oldInv["corrections"]).length) {
        throw new Error("Simpan ditolak: tagihan lunas, terkunci, atau yang pernah dikoreksi tidak bisa dihapus. Perbaikannya lewat jalur Koreksi beralasan supaya jejaknya tetap ada.");
      }
    }
  }
  for (const inv of asArray(next["invoices"])) {
    const old = before.get(str(inv["id"]));
    if (old) {
      // Jejak koreksi append-only: entri lama wajib persis sama dan
      // tetap di depan, koreksi baru hanya boleh menempel di belakang.
      const oldCorrections = asArray(old["corrections"]);
      const corrections = asArray(inv["corrections"]);
      if (corrections.length < oldCorrections.length
        || oldCorrections.some((c, i) => JSON.stringify(corrections[i]) !== JSON.stringify(c))) {
        throw new Error("Simpan ditolak: jejak koreksi tagihan tidak bisa dihapus atau ditimpa. Koreksi baru hanya boleh ditambahkan dengan alasannya.");
      }
      // Kunci shift sekali terkunci tetap terkunci di shift yang sama;
      // koreksi mengubah isi tagihan, bukan membuka kuncinya.
      if (!restore && (old["locked"] || str(old["shiftId"]))
        && (!inv["locked"] || str(inv["shiftId"]) !== str(old["shiftId"]))) {
        throw new Error("Simpan ditolak: tagihan yang sudah terkunci di shift yang ditutup tidak bisa dibuka kuncinya. Perbaikannya lewat jalur Koreksi beralasan, kuncinya tetap.");
      }
      const wasSettled = str(old["status"]) === "lunas" || Boolean(old["locked"]);
      const material = anyChanged(old, inv, [
        "items", "total", "status", "method", "paidAmount", "date", "patientId", "invoiceNo",
      ]);
      if (wasSettled && material && !restore) {
        if (role === "asisten") {
          throw new Error("Akses ditolak: tagihan lunas atau terkunci hanya bisa dikoreksi Bidan Pemilik.");
        }
        const corrections = asArray(inv["corrections"]);
        const fresh = corrections[corrections.length - 1];
        if (corrections.length <= asArray(old["corrections"]).length
          || !fresh || str(fresh["reason"]).trim().length < 4) {
          throw new Error("Simpan ditolak: perubahan tagihan lunas wajib lewat jalur Koreksi dengan alasan tertulis.");
        }
      }
    }
    // Pindah pasien/tanggal tagihan belum lunas tetap dinilai:
    // pasiennya wajib ada dan tanggalnya wajib sah.
    if (anyChanged(old, inv, ["patientId", "date"])) {
      if (!patientIds.has(str(inv["patientId"]))) {
        throw new Error("Simpan ditolak: tagihan wajib menunjuk pasien yang ada.");
      }
      if (!isValidDate(str(inv["date"]))) {
        throw new Error("Simpan ditolak: tanggal tagihan wajib tanggal yang sah.");
      }
    }
    if (!anyChanged(old, inv, ["items", "total", "status", "method", "paidAmount"])) continue;

    const items = inv["items"];
    if (!Array.isArray(items) || items.length === 0
      || items.some((it) => !it || typeof it !== "object" || Array.isArray(it))) {
      throw new Error("Simpan ditolak: tagihan harus punya minimal satu item.");
    }
    let total = 0;
    for (const it of items as AnyRecord[]) {
      // Item lama yang qty/harganya tidak tercatat dibaca seperti
      // tampilan membacanya (qty 1, harga 0), bukan mengunci tagihan.
      const qty = it["qty"] === undefined ? 1 : num(it["qty"]);
      const price = it["price"] === undefined ? 0 : num(it["price"]);
      if (!str(it["name"]).trim() || !(qty >= 1) || qty > MAX_QTY
        || !(price >= 0) || price > MAX_PRICE) {
        throw new Error("Simpan ditolak: item tagihan wajib bernama, jumlah minimal 1, dan harga tidak boleh negatif atau melewati batas wajar.");
      }
      total += qty * price;
    }
    if (!Number.isFinite(total) || total > MAX_TOTAL) {
      throw new Error("Simpan ditolak: total tagihan melewati batas wajar. Periksa jumlah dan harga itemnya.");
    }
    if (inv["total"] !== undefined && !(num(inv["total"]) >= 0)) {
      throw new Error("Simpan ditolak: total tagihan tidak boleh negatif.");
    }
    if (inv["paidAmount"] !== undefined && !(num(inv["paidAmount"]) >= 0)) {
      throw new Error("Simpan ditolak: jumlah bayar tidak boleh negatif.");
    }
    const status = str(inv["status"]);
    if (status !== "lunas" && status !== "belum_lunas") {
      throw new Error("Simpan ditolak: status tagihan harus lunas atau belum lunas.");
    }
    const method = str(inv["method"]);
    if (method && !PAYMENT_METHODS.includes(method)) {
      throw new Error(`Simpan ditolak: metode pembayaran "${method}" tidak dikenal (Tunai, QRIS, atau Transfer).`);
    }
    if (status === "lunas" && !PAYMENT_METHODS.includes(method)) {
      throw new Error("Simpan ditolak: tagihan lunas wajib memakai metode pembayaran Tunai, QRIS, atau Transfer.");
    }
    inv["total"] = total;
    inv["paidAmount"] = status === "lunas" ? total : 0;
  }
}

/**
 * Farmasi direkonsiliasi penuh (audit #3 + #5), bukan sekadar
 * memeriksa mutasi baru:
 * - Kartu stok dan riwayat opname lama tidak bisa diubah/dihapus.
 * - Nama/nomor batch/tanggal kedaluwarsa batch lama tidak bisa
 *   diubah langsung (koreksi salah catat lewat hapus + batch baru
 *   oleh Bidan, atau opname untuk jumlahnya), jadi batch
 *   kedaluwarsa tidak bisa "diperpanjang" diam-diam.
 * - Setiap perubahan qty batch wajib dijelaskan mutasi baru yang
 *   jumlah dan sisa akhirnya cocok persis; batch baru wajib mutasi
 *   masuk. Qty langsung tanpa mutasi ditolak.
 * - Mutasi baru wajib menunjuk batch nyata (batchId bila ada, atau
 *   nama+nomor batch yang tunggal), tanda jumlahnya sesuai jenis,
 *   dan stok keluar tidak melebihi stok batch itu.
 * - Batch kedaluwarsa tidak pernah keluar sebagai penyerahan,
 *   penyesuaian manual, atau imunisasi; ia hanya berkurang lewat
 *   opname Bidan (pemusnahan) atau penghapusan batch oleh Bidan.
 * - Penyerahan keluar wajib mengikuti alokasi FEFO dari stok yang
 *   masih berlaku: batch kedaluwarsa terdekat yang masih berlaku
 *   habis dulu sebelum batch berikutnya disentuh. Dua pengecualian
 *   yang memang bukan penyerahan FEFO: penyesuaian manual khusus
 *   Bidan, dan imunisasi yang terikat catatan imunisasi baru yang
 *   cocok (vial yang benar-benar dipakai, tetap batch nyata dan
 *   belum kedaluwarsa) — catatan imunisasinya yang mengikat, bukan
 *   sekadar tulisan keterangan mutasinya.
 * - Opname dan penyesuaian manual hanya Bidan; opname wajib
 *   berpasangan dengan catatan opname yang angkanya cocok.
 */
function enforceStockRules(current: AnyRecord, next: AnyRecord, role: Role, today: string, restore = false): void {
  const beforeBatches = asArray(current["pharmacyBatches"]);
  const nextBatches = asArray(next["pharmacyBatches"]);
  const beforeBatchById = byId(beforeBatches);
  const beforeMovements = asArray(current["stockMovements"]);
  const nextMovements = asArray(next["stockMovements"]);
  const beforeMovementById = byId(beforeMovements);
  const beforeLogs = asArray(current["stockOpnameLogs"]);
  const nextLogs = asArray(next["stockOpnameLogs"]);
  const beforeLogById = byId(beforeLogs);
  if (restore) {
    // Pulihkan cadangan (akar INTI #3): seluruh batch/mutasi
    // cadangan wajib berbentuk sah dan menunjuk batch nyata,
    // tetapi rekonsiliasi mutasi-baru dan larangan keluar batch
    // kedaluwarsa tidak diterapkan ke sejarah lama di cadangan.
    for (const b of nextBatches) {
      if (!str(b["name"]).trim() || !str(b["batchNumber"]).trim()
        || !isValidDate(str(b["expiryDate"]))
        || !(num(b["qty"]) >= 0) || num(b["qty"]) > MAX_QTY
        || !(num(b["price"]) >= 0) || num(b["price"]) > MAX_PRICE) {
        throw new Error("Struktur cadangan tidak sesuai: ada batch stok yang tidak sah.");
      }
    }
    for (const m of nextMovements) {
      const type = str(m["type"]);
      const qtyChange = num(m["qtyChange"]);
      if (!["masuk", "keluar", "opname"].includes(type)
        || !Number.isFinite(qtyChange) || qtyChange === 0
        || Math.abs(qtyChange) > MAX_QTY
        || (type === "masuk" && qtyChange < 0)
        || (type === "keluar" && qtyChange > 0)
        || !(num(m["balanceAfter"]) >= 0) || num(m["balanceAfter"]) > MAX_QTY
        || !str(m["itemName"]).trim() || !str(m["batchNumber"]).trim()) {
        throw new Error("Struktur cadangan tidak sesuai: ada mutasi stok yang tidak sah.");
      }
      const batchId = str(m["batchId"]);
      const candidates = batchId
        ? nextBatches.filter((b) => str(b["id"]) === batchId)
        : nextBatches.filter((b) => normText(b["name"]) === normText(m["itemName"])
          && str(b["batchNumber"]).trim() === str(m["batchNumber"]).trim());
      if (candidates.length !== 1) {
        throw new Error("Struktur cadangan tidak sesuai: mutasi stok tidak menunjuk batch nyata.");
      }
    }
    return;
  }

  if (role === "asisten"
    && JSON.stringify(nextLogs) !== JSON.stringify(beforeLogs)) {
    throw new Error("Akses ditolak: stock opname hanya untuk Bidan Pemilik.");
  }
  const duplicatedIds = (list: AnyRecord[]) => {
    const seen = new Map<string, number>();
    for (const r of list) seen.set(str(r["id"]), (seen.get(str(r["id"])) ?? 0) + 1);
    return new Set([...seen].filter(([, n]) => n > 1).map(([id]) => id));
  };
  const immutable = (
    beforeList: AnyRecord[], nextList: AnyRecord[], label: string,
  ) => {
    const dup = duplicatedIds(beforeList);
    const nextById = byId(nextList);
    for (const old of beforeList) {
      if (dup.has(str(old["id"]))) continue;
      const after = nextById.get(str(old["id"]));
      if (!after || JSON.stringify(after) !== JSON.stringify(old)) {
        throw new Error(`Simpan ditolak: ${label} lama tidak bisa diubah atau dihapus. Koreksi stok lewat stock opname atau penyesuaian manual Bidan supaya jejaknya jelas.`);
      }
    }
  };
  immutable(beforeMovements, nextMovements, "kartu stok");
  immutable(beforeLogs, nextLogs, "riwayat stock opname");
  const newMovements = nextMovements.filter((m) => !beforeMovementById.has(str(m["id"])));
  const newLogs = nextLogs.filter((l) => !beforeLogById.has(str(l["id"])));

  // Batch: identitas lama terkunci, batch baru wajib lengkap sah.
  for (const b of nextBatches) {
    const old = beforeBatchById.get(str(b["id"]));
    if (!old) {
      if (!str(b["name"]).trim() || !str(b["batchNumber"]).trim()) {
        throw new Error("Simpan ditolak: batch baru wajib punya nama item dan nomor batch.");
      }
      if (!isValidDate(str(b["expiryDate"]))) {
        throw new Error("Simpan ditolak: tanggal kedaluwarsa batch baru wajib tanggal yang sah, FEFO tidak bisa bekerja tanpanya.");
      }
      if (!(num(b["qty"]) >= 0) || num(b["qty"]) > MAX_QTY
        || !(num(b["price"]) >= 0) || num(b["price"]) > MAX_PRICE
        || (b["minStock"] !== undefined
          && (!(num(b["minStock"]) >= 0) || num(b["minStock"]) > MAX_QTY))) {
        throw new Error("Simpan ditolak: jumlah, harga, dan stok minimum batch tidak boleh negatif atau melewati batas wajar.");
      }
      continue;
    }
    if (anyChanged(old, b, ["name", "batchNumber", "expiryDate"])) {
      throw new Error(
        `Simpan ditolak: nama, nomor batch, dan tanggal kedaluwarsa batch ${str(old["batchNumber"])} (${str(old["name"])}) tidak bisa diubah langsung. Bila salah catat, Bidan menghapus batch itu lalu mencatat batch yang benar, atau menyesuaikan jumlahnya lewat stock opname.`,
      );
    }
    if (changed(old, b, "qty") && (!(num(b["qty"]) >= 0) || num(b["qty"]) > MAX_QTY)) {
      throw new Error("Simpan ditolak: stok batch tidak boleh negatif atau melewati batas wajar.");
    }
    if (anyChanged(old, b, ["category", "unit", "price", "minStock"])) {
      if (role === "asisten") {
        throw new Error("Akses ditolak: mengubah keterangan batch hanya untuk Bidan Pemilik.");
      }
      if ((changed(old, b, "price")
          && (!(num(b["price"]) >= 0) || num(b["price"]) > MAX_PRICE))
        || (changed(old, b, "minStock")
          && (!(num(b["minStock"]) >= 0) || num(b["minStock"]) > MAX_QTY))) {
        throw new Error("Simpan ditolak: harga dan stok minimum batch tidak boleh negatif atau melewati batas wajar.");
      }
    }
  }

  // Mutasi baru: terikat batch nyata, tanda dan peran sesuai jenis.
  interface MovCtx {
    rec: AnyRecord;
    batch: AnyRecord;
    batchBefore: AnyRecord | undefined;
    index: number;
    type: string;
    qtyChange: number;
    manual: boolean;
  }
  const movs: MovCtx[] = [];
  newMovements.forEach((m, index) => {
    const type = str(m["type"]);
    const qtyChange = num(m["qtyChange"]);
    if (num(m["balanceAfter"]) < 0) {
      throw new Error("Simpan ditolak: stok keluar melebihi stok batch yang ada, sisanya tidak boleh negatif.");
    }
    if (!["masuk", "keluar", "opname"].includes(type)
      || !Number.isFinite(qtyChange) || qtyChange === 0
      || Math.abs(qtyChange) > MAX_QTY
      || (type === "masuk" && qtyChange < 0)
      || (type === "keluar" && qtyChange > 0)
      || !(num(m["balanceAfter"]) >= 0) || num(m["balanceAfter"]) > MAX_QTY
      || !str(m["itemName"]).trim() || !str(m["batchNumber"]).trim()) {
      throw new Error("Simpan ditolak: mutasi stok tidak sah (jenis, jumlah, atau sisa batchnya tidak masuk akal).");
    }
    const batchId = str(m["batchId"]);
    const candidates = batchId
      ? nextBatches.filter((b) => str(b["id"]) === batchId)
      : nextBatches.filter((b) => normText(b["name"]) === normText(m["itemName"])
        && str(b["batchNumber"]).trim() === str(m["batchNumber"]).trim());
    if (candidates.length !== 1) {
      throw new Error(
        `Simpan ditolak: mutasi stok ${str(m["itemName"])} batch ${str(m["batchNumber"])} tidak menunjuk satu batch nyata yang jelas. Muat ulang halaman lalu masukkan lagi.`,
      );
    }
    const batch = candidates[0] as AnyRecord;
    if (normText(batch["name"]) !== normText(m["itemName"])
      || str(batch["batchNumber"]).trim() !== str(m["batchNumber"]).trim()) {
      throw new Error("Simpan ditolak: mutasi stok tidak cocok dengan batch yang ditunjuknya.");
    }
    const batchBefore = beforeBatchById.get(str(batch["id"]));
    const manual = str(m["note"]) === MANUAL_STOCK_NOTE;
    if (role === "asisten" && (type === "opname" || manual)) {
      throw new Error("Akses ditolak: stock opname dan penyesuaian stok manual hanya untuk Bidan Pemilik.");
    }
    if (type === "masuk" && batchBefore && !manual) {
      throw new Error("Simpan ditolak: stok batch lama hanya bisa bertambah lewat penyesuaian manual atau stock opname Bidan. Stok kiriman baru dicatat sebagai batch baru.");
    }
    if (type === "keluar" && str(batch["expiryDate"]) && str(batch["expiryDate"]) < today) {
      throw new Error(
        `Simpan ditolak: batch ${str(m["batchNumber"])} (${str(m["itemName"])}) sudah kedaluwarsa ${str(batch["expiryDate"])}, jadi tidak bisa dikeluarkan sebagai penyerahan. Keluarkan lewat stock opname.`,
      );
    }
    movs.push({ rec: m, batch, batchBefore, index, type, qtyChange, manual });
  });

  // Rekonsiliasi qty tiap batch terhadap mutasi barunya, termasuk
  // sisa akhir yang tertulis di kartu stok (urutan kartu stok dari
  // yang terbaru, jadi kronologinya dibaca terbalik).
  for (const batch of nextBatches) {
    const old = beforeBatchById.get(str(batch["id"]));
    const group = movs.filter((x) => str(x.batch["id"]) === str(batch["id"]));
    const beforeQty = old ? Number(old["qty"]) || 0 : 0;
    const finalQty = Number(batch["qty"]) || 0;
    if (!old && !group.some((x) => x.type === "masuk" && x.qtyChange > 0)) {
      throw new Error(
        `Simpan ditolak: batch baru ${str(batch["batchNumber"])} (${str(batch["name"])}) wajib punya mutasi masuk di kartu stok.`,
      );
    }
    const sum = group.reduce((s, x) => s + x.qtyChange, 0);
    if (!near(sum, finalQty - beforeQty)) {
      throw new Error(
        `Simpan ditolak: perubahan stok ${str(batch["name"])} batch ${str(batch["batchNumber"])} dari ${beforeQty} menjadi ${finalQty} tidak cocok dengan mutasi kartu stoknya. Stok hanya berubah lewat penyerahan, batch baru, penyesuaian manual, atau stock opname.`,
      );
    }
    let running = beforeQty;
    for (const x of [...group].sort((a, b) => b.index - a.index)) {
      running += x.qtyChange;
      if (running < -EPS || !near(num(x.rec["balanceAfter"]), running)) {
        throw new Error(
          `Simpan ditolak: sisa batch ${str(batch["batchNumber"])} (${str(batch["name"])}) di kartu stok tidak cocok dengan mutasinya, atau stok keluar melebihi stok yang ada.`,
        );
      }
    }
  }

  // Opname berpasangan: mutasi opname <-> catatan opname seangka,
  // dan angkanya wajib cocok dengan stok nyata sebelum mutasi itu
  // (100x opname 21 Des 2026): systemQty adalah sisa berjalan
  // tepat sebelum opname, physicalQty sisa tepat sesudahnya, jadi
  // catatan opname tidak bisa mengarang angka sistem/fisik yang
  // berbeda dari stok akhir batch.
  const runningBefore = (x: MovCtx): number => {
    const old = beforeBatchById.get(str(x.batch["id"]));
    let running = old ? Number(old["qty"]) || 0 : 0;
    const group = movs
      .filter((m) => str(m.batch["id"]) === str(x.batch["id"]))
      .sort((a, b) => b.index - a.index);
    for (const m of group) {
      if (m === x) return running;
      running += m.qtyChange;
    }
    return running;
  };
  const unmatchedLogs = [...newLogs];
  for (const x of movs.filter((m) => m.type === "opname")) {
    const sysQty = runningBefore(x);
    const at = unmatchedLogs.findIndex((l) => {
      const sameBatch = str(l["batchId"])
        ? str(l["batchId"]) === str(x.batch["id"])
        : normText(l["itemName"]) === normText(x.batch["name"])
          && str(l["batchNumber"]).trim() === str(x.batch["batchNumber"]).trim();
      return sameBatch
        && near(num(l["diff"]), x.qtyChange)
        && near(num(l["systemQty"]), sysQty)
        && near(num(l["physicalQty"]), sysQty + x.qtyChange)
        && num(l["physicalQty"]) >= 0 && num(l["systemQty"]) >= 0;
    });
    if (at < 0) {
      throw new Error("Simpan ditolak: stock opname wajib membawa catatan opname yang angkanya cocok dengan mutasinya.");
    }
    unmatchedLogs.splice(at, 1);
  }
  if (unmatchedLogs.length) {
    throw new Error("Simpan ditolak: ada catatan stock opname tanpa mutasi stok yang cocok.");
  }

  // FEFO penyerahan. Imunisasi terikat catatan baru yang cocok dan
  // penyesuaian manual Bidan bukan penyerahan FEFO (lihat kepala
  // fungsi); selain itu semua keluar adalah penyerahan.
  const beforeImmunizationIds = new Set(asArray(current["immunizations"]).map((r) => str(r["id"])));
  const immunizationEntries: { patientId: string; name: string; batch: string; used: boolean }[] = [];
  for (const r of asArray(next["immunizations"])) {
    if (beforeImmunizationIds.has(str(r["id"]))) continue;
    for (const v of asArray(r["vaccines"])) {
      immunizationEntries.push({
        patientId: str(r["patientId"]),
        name: normText(v["name"]),
        batch: str(v["batch"]).trim(),
        used: false,
      });
    }
  }
  const isImmunizationOut = (x: MovCtx): boolean => {
    if (x.type !== "keluar" || str(x.batch["category"]) !== "Vaksin") return false;
    // Satu dosis terpotong persis satu vial (100x imunisasi
    // 21 Des 2026); keluar lebih dari itu bukan imunisasi satu
    // catatan dan wajib mengikuti FEFO penyerahan biasa.
    if (!near(x.qtyChange, -1)) return false;
    if (!str(x.rec["note"]).startsWith("Imunisasi ")) return false;
    const entry = immunizationEntries.find((e) => !e.used
      && e.patientId === str(x.rec["ref"])
      && e.name === normText(x.batch["name"])
      && e.batch === str(x.batch["batchNumber"]).trim());
    if (!entry) return false;
    entry.used = true;
    return true;
  };
  const penyerahan = movs.filter((x) => x.type === "keluar" && !x.manual && !isImmunizationOut(x));
  // Catatan imunisasi baru yang menyebut batch nyata wajib
  // berpasangan potong stoknya (100x imunisasi 21 Des 2026):
  // batch kedaluwarsa tidak pernah boleh tercatat diberikan, dan
  // batch yang stoknya masih ada wajib terpotong persis satu
  // vial per dosis. Vaksin program yang batch-nya memang tidak
  // ada di stok Farmasi, atau batch nyata yang stoknya sudah
  // nol, tetap boleh tercatat tanpa potong seperti layar.
  {
    const cutByBatch = new Map<string, number>();
    for (const e of immunizationEntries) {
      if (!e.used || !e.batch) continue;
      const b = nextBatches.find((x) => str(x["category"]) === "Vaksin"
        && normText(x["name"]) === e.name
        && str(x["batchNumber"]).trim() === e.batch);
      if (b) cutByBatch.set(str(b["id"]), (cutByBatch.get(str(b["id"])) ?? 0) + 1);
    }
    for (const e of immunizationEntries) {
      if (!e.batch) continue;
      const b = nextBatches.find((x) => str(x["category"]) === "Vaksin"
        && normText(x["name"]) === e.name
        && str(x["batchNumber"]).trim() === e.batch);
      if (!b) continue;
      if (str(b["expiryDate"]) && str(b["expiryDate"]) < today) {
        throw new Error(`Simpan ditolak: batch ${e.batch} sudah kedaluwarsa ${str(b["expiryDate"])}, jadi vaksinnya tidak boleh tercatat diberikan. Periksa vial yang benar-benar dipakai.`);
      }
      if (e.used) continue;
      const old = beforeBatchById.get(str(b["id"]));
      const available = (old ? Number(old["qty"]) || 0
        : (Number(b["qty"]) || 0) + (cutByBatch.get(str(b["id"])) ?? 0))
        - (cutByBatch.get(str(b["id"])) ?? 0);
      if (available > 0) {
        throw new Error(`Simpan ditolak: imunisasi batch ${e.batch} tercatat tetapi stok vaksinnya tidak terpotong di kartu stok. Muat ulang halaman lalu masukkan lagi supaya stok berkurang persis satu vial.`);
      }
    }
  }
  const byItem = new Map<string, MovCtx[]>();
  for (const x of penyerahan) {
    const key = normText(x.batch["name"]);
    byItem.set(key, [...(byItem.get(key) ?? []), x]);
  }
  for (const [item, group] of byItem) {
    const totalTake = -group.reduce((s, x) => s + x.qtyChange, 0);
    const pool = nextBatches
      .map((batch, nextIndex) => {
        const old = beforeBatchById.get(str(batch["id"]));
        const otherNet = movs
          .filter((x) => str(x.batch["id"]) === str(batch["id"]) && !group.includes(x))
          .reduce((s, x) => s + x.qtyChange, 0);
        return {
          batch,
          expiry: str(batch["expiryDate"]) || "9999-12-31",
          order: old ? beforeBatches.indexOf(old) : beforeBatches.length + nextIndex,
          qty: Math.max(0, (old ? Number(old["qty"]) || 0 : 0) + otherNet),
        };
      })
      .filter((p) => normText(p.batch["name"]) === item && p.expiry >= today)
      .sort((a, b) => a.expiry.localeCompare(b.expiry) || a.order - b.order);
    const usable = pool.reduce((s, p) => s + p.qty, 0);
    if (totalTake > usable + EPS) {
      throw new Error(
        `Simpan ditolak: stok keluar ${str(group[0]?.batch["name"])} sebanyak ${totalTake} melebihi stok yang masih berlaku (${usable}). Batch kedaluwarsa tidak dihitung tersedia.`,
      );
    }
    let remaining = totalTake;
    for (const p of pool) {
      const expected = Math.min(p.qty, remaining);
      remaining -= expected;
      const actual = -group
        .filter((x) => str(x.batch["id"]) === str(p.batch["id"]))
        .reduce((s, x) => s + x.qtyChange, 0);
      if (!near(actual, expected)) {
        throw new Error(
          `Simpan ditolak: penyerahan ${str(p.batch["name"])} harus mengikuti FEFO. Batch ${str(p.batch["batchNumber"])} (kedaluwarsa ${str(p.batch["expiryDate"]) || "tidak tercatat"}) dipakai ${expected} lebih dulu, bukan ${actual}. Muat ulang halaman supaya urutan batchnya dari data terbaru.`,
        );
      }
    }
  }
}

/**
 * Imunisasi + cold chain + KIPI + stunting/KPSP (100x 21 Des
 * 2026). Catatan baru/berubah saja; warisan lama tak berubah
 * tidak dikunci. Hanya nilai mustahil yang ditolak, bukan
 * penilaian klinis: lantai umur vaksin sengaja longgar di
 * bawah jadwal baku, dosis awal boleh dari tempat lain (tidak
 * wajib ada dosis sebelumnya di sini), dan suhu cold chain di
 * luar 2-8 tetap tercatat apa adanya supaya tanda waspada
 * tampil. Z-score dan skor KPSP tidak dipercaya kiriman:
 * dihitung ulang dari tabel/jawaban tersimpan dan wajib sama,
 * jadi stunting/penyimpangan tidak bisa disamarkan normal.
 * Jenis kelamin stunting kini ikut tersimpan dari layar;
 * warisan tanpa jenis kelamin dinilai dari data pasiennya.
 */
const DEFAULT_VACCINE_NAMES = [
  "Hb0 (0-7 hari)", "BCG", "Polio Tetes 1 (OPV 1)", "Polio Tetes 2 (OPV 2)",
  "Polio Tetes 3 (OPV 3)", "Polio Tetes 4 (OPV 4)", "DPT-HB-Hib 1",
  "DPT-HB-Hib 2", "DPT-HB-Hib 3", "DPT-HB-Hib Lanjutan", "PCV 1", "PCV 2",
  "PCV 3", "IPV 1", "IPV 2", "MR (Campak Rubela)", "MR Lanjutan",
  "TT / Td Ibu Hamil",
];
// Cermin tabel WHO layar (data-ref.ts calcZScore).
const WHO_AGE_TABLE = [
  [0, 3.3, 0.45, 3.2, 0.42, 49.9, 1.9, 49.1, 1.9],
  [1, 4.5, 0.55, 4.2, 0.52, 54.7, 2.0, 53.7, 2.0],
  [2, 5.6, 0.65, 5.1, 0.60, 58.4, 2.1, 57.1, 2.1],
  [3, 6.4, 0.72, 5.8, 0.68, 61.4, 2.2, 59.8, 2.2],
  [6, 7.9, 0.85, 7.3, 0.82, 67.6, 2.4, 65.7, 2.4],
  [9, 8.9, 0.92, 8.2, 0.90, 72.0, 2.5, 70.1, 2.5],
  [12, 9.6, 1.00, 8.9, 0.98, 75.7, 2.6, 74.0, 2.6],
  [18, 10.9, 1.15, 10.2, 1.12, 82.3, 2.9, 80.7, 2.9],
  [24, 12.2, 1.28, 11.5, 1.25, 87.8, 3.2, 86.4, 3.2],
  [36, 14.3, 1.55, 13.9, 1.52, 96.1, 3.7, 95.1, 3.7],
  [48, 16.3, 1.85, 16.1, 1.85, 103.3, 4.2, 102.7, 4.2],
  [60, 18.3, 2.15, 18.2, 2.20, 110.0, 4.6, 109.4, 4.7],
];
const WHO_WH_TABLE = [
  [45, 2.4, 0.25, 2.5, 0.25], [50, 3.3, 0.32, 3.4, 0.32],
  [55, 4.5, 0.42, 4.5, 0.42], [60, 5.9, 0.52, 5.8, 0.52],
  [65, 7.2, 0.62, 7.0, 0.62], [70, 8.4, 0.72, 8.2, 0.72],
  [75, 9.5, 0.80, 9.2, 0.80], [80, 10.5, 0.88, 10.2, 0.88],
  [85, 11.6, 0.96, 11.3, 0.96], [90, 12.8, 1.05, 12.5, 1.05],
  [95, 14.0, 1.15, 13.7, 1.15], [100, 15.3, 1.25, 15.0, 1.25],
  [105, 16.7, 1.40, 16.5, 1.40], [110, 18.3, 1.55, 18.2, 1.55],
];
function interpolateWho(table: number[][], key: number): number[] {
  if (key <= table[0]![0]!) return table[0]!;
  if (key >= table[table.length - 1]![0]!) return table[table.length - 1]!;
  for (let i = 0; i < table.length - 1; i++) {
    const a = table[i]!, b = table[i + 1]!;
    if (key >= a[0]! && key <= b[0]!) {
      const t = (key - a[0]!) / (b[0]! - a[0]!);
      return a.map((v, idx) => v + t * (b[idx]! - v));
    }
  }
  return table[0]!;
}
function calcZScoreServer(sex: string, ageMonths: number, bb: number, tb: number) {
  const row = interpolateWho(WHO_AGE_TABLE, Math.max(0, Math.min(60, ageMonths)));
  const boy = sex === "L";
  const zBBU = (bb - (boy ? row[1]! : row[3]!)) / (boy ? row[2]! : row[4]!);
  const zTBU = (tb - (boy ? row[5]! : row[7]!)) / (boy ? row[6]! : row[8]!);
  const wh = interpolateWho(WHO_WH_TABLE, Math.max(45, Math.min(110, tb)));
  const zBBTB = (bb - (boy ? wh[1]! : wh[3]!)) / (boy ? wh[2]! : wh[4]!);
  return {
    zBBU: Number(zBBU.toFixed(2)), zTBU: Number(zTBU.toFixed(2)),
    zBBTB: Number(zBBTB.toFixed(2)),
    statusTBU: zTBU < -3 ? "Sangat Pendek (Severely Stunted)" : zTBU < -2 ? "Pendek (Stunted)" : zTBU <= 3 ? "Normal" : "Tinggi",
    statusBBU: zBBU < -3 ? "Berat Badan Sangat Kurang" : zBBU < -2 ? "Berat Badan Kurang" : zBBU <= 1 ? "Berat Badan Normal" : "Risiko Berat Badan Lebih",
    statusBBTB: zBBTB < -3 ? "Gizi Buruk (Severely Wasted)" : zBBTB < -2 ? "Gizi Kurang (Wasted)" : zBBTB <= 1 ? "Gizi Baik (Normal)" : zBBTB <= 2 ? "Berisiko Gizi Lebih" : zBBTB <= 3 ? "Gizi Lebih (Overweight)" : "Obesitas",
  };
}
function enforceImunStuntingRules(
  current: AnyRecord, next: AnyRecord, today: string,
): void {
  const patients = byId(asArray(next["patients"]));
  const daysBetween = (a: string, b: string) =>
    Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);
  const monthsBetween = (dob: string, date: string) => {
    const [y1, m1, d1] = dob.split("-").map(Number);
    const [y2, m2, d2] = date.split("-").map(Number);
    let months = ((y2 ?? 0) - (y1 ?? 0)) * 12 + ((m2 ?? 0) - (m1 ?? 0));
    if ((d2 ?? 0) < (d1 ?? 0)) months--;
    return months;
  };
  const masterVaccines = asArray(asRecord(next["settings"])["vaccines"])
    .map((v) => normText(v["name"])).filter(Boolean);
  const vaccineNames = new Set(masterVaccines.length
    ? masterVaccines : DEFAULT_VACCINE_NAMES.map(normText));
  const checkPatientDate = (r: AnyRecord, label: string) => {
    const pat = patients.get(str(r["patientId"]));
    if (!pat) {
      throw new Error(`Simpan ditolak: ${label} wajib menunjuk pasien yang ada. Muat ulang halaman lalu masukkan lagi.`);
    }
    if (!isValidDate(str(r["date"])) || str(r["date"]) > today) {
      throw new Error(`Simpan ditolak: tanggal ${label} wajib tanggal yang sah dan tidak di masa depan.`);
    }
    if (isValidDate(str(pat["dob"])) && str(r["date"]) < str(pat["dob"])) {
      throw new Error(`Simpan ditolak: tanggal ${label} tidak boleh sebelum tanggal lahir pasien.`);
    }
    return pat;
  };

  // Imunisasi: umur lantai longgar per vaksin baku; vaksin
  // tambahan Data Induk tanpa lantai khusus.
  const ageRule = (name: string): [number, number] | null => {
    const n = normText(name);
    if (n.startsWith("tt / td")) return [3650, 36500];
    if (n.startsWith("hb0")) return [0, 365];
    if (n.includes("lanjutan")) return [365, 6570];
    if (n.startsWith("mr")) return [183, 6570];
    if (n.startsWith("ipv")) return [56, 6570];
    if (n.startsWith("dpt") || n.startsWith("pcv")) return [28, 6570];
    if (n.startsWith("polio")) return [14, 6570];
    if (n === "bcg") return [0, 6570];
    return null;
  };
  const familyOf = (name: string): [string, number, number] | null => {
    const n = normText(name);
    let m = n.match(/polio tetes (\d)/);
    if (m) return ["opv", Number(m[1]), 28];
    m = n.match(/dpt-hb-hib (\d)/);
    if (m) return ["dpt", Number(m[1]), 28];
    if (n.startsWith("dpt-hb-hib lanjutan")) return ["dpt", 4, 90];
    m = n.match(/^pcv (\d)/);
    if (m) return ["pcv", Number(m[1]), 28];
    m = n.match(/^ipv (\d)/);
    if (m) return ["ipv", Number(m[1]), 28];
    if (n.startsWith("mr lanjutan")) return ["mr", 2, 90];
    if (n.startsWith("mr")) return ["mr", 1, 28];
    return null;
  };
  type Dose = { recId: string; patientId: string; date: string; name: string; judged: boolean };
  const imunBefore = byId(asArray(current["immunizations"]));
  const doses: Dose[] = [];
  for (const r of asArray(next["immunizations"])) {
    const before = imunBefore.get(str(r["id"]));
    const judged = anyChanged(before, r, [
      "patientId", "date", "time", "nextVisitDate", "vaccines", "icd10",
    ]);
    for (const v of asArray(r["vaccines"])) {
      doses.push({
        recId: str(r["id"]), patientId: str(r["patientId"]),
        date: str(r["date"]), name: str(v["name"]), judged,
      });
    }
    if (!judged) continue;
    const pat = checkPatientDate(r, "imunisasi");
    if (str(r["time"]) && !/^([01]\d|2[0-3]):[0-5]\d$/.test(str(r["time"]))) {
      throw new Error("Simpan ditolak: jam imunisasi wajib jam yang sah, misalnya 09:00.");
    }
    if (str(r["nextVisitDate"])
      && (!isValidDate(str(r["nextVisitDate"])) || str(r["nextVisitDate"]) < str(r["date"]))) {
      throw new Error("Simpan ditolak: jadwal imunisasi berikutnya tidak boleh sebelum tanggal imunisasinya.");
    }
    const vaccines = asArray(r["vaccines"]);
    if (!vaccines.length) {
      throw new Error("Simpan ditolak: catatan imunisasi wajib menyebut minimal satu vaksin.");
    }
    for (const v of vaccines) {
      if (!vaccineNames.has(normText(v["name"]))) {
        throw new Error(`Simpan ditolak: vaksin ${str(v["name"]) || "(kosong)"} tidak ada di daftar Data Induk. Pilih dari daftarnya, atau tambahkan dulu di Pengaturan.`);
      }
      const rule = ageRule(str(v["name"]));
      if (rule && isValidDate(str(pat["dob"]))) {
        const ageDays = daysBetween(str(pat["dob"]), str(r["date"]));
        if (ageDays < rule[0] || ageDays > rule[1]) {
          throw new Error(`Simpan ditolak: umur pasien tidak masuk akal untuk vaksin ${str(v["name"])}. Periksa tanggal lahir dan tanggal imunisasinya.`);
        }
      }
    }
    const icd = r["icd10"];
    if (Array.isArray(icd) && icd.length) {
      const codes = new Set<string>();
      let primaries = 0;
      for (const c of asArray(icd)) {
        const code = str(c["code"]);
        if (!Object.hasOwn(ICD10_NAMES, code) || str(c["name"]) !== ICD10_NAMES[code] || codes.has(code)) {
          throw new Error("Simpan ditolak: diagnosis ICD-10 imunisasi wajib dari daftar layar dengan nama yang cocok, tanpa dobel.");
        }
        codes.add(code);
        if (c["primary"]) primaries++;
      }
      if (primaries !== 1) {
        throw new Error("Simpan ditolak: diagnosis ICD-10 imunisasi wajib tepat satu yang utama.");
      }
    }
  }
  // Dobel dosis + jarak sekeluarga, dinilai dari dosis yang
  // baru/berubah terhadap semua dosis tercatat pasien itu.
  for (const d of doses) {
    if (!d.judged || !isValidDate(d.date)) continue;
    const fam = familyOf(d.name);
    for (const o of doses) {
      if (o === d || o.patientId !== d.patientId) continue;
      if (normText(o.name) === normText(d.name)
        && !normText(d.name).startsWith("tt / td")) {
        throw new Error(`Simpan ditolak: dosis ${d.name} untuk pasien ini sudah tercatat. Periksa riwayat imunisasinya supaya dosis tidak dobel.`);
      }
      const ofam = familyOf(o.name);
      if (!fam || !ofam || fam[0] !== ofam[0] || fam[1] === ofam[1]
        || !isValidDate(o.date)) continue;
      const [lo, hi] = fam[1] < ofam[1] ? [d, o] : [o, d];
      const gap = daysBetween(lo.date, hi.date);
      const minGap = Math.max(fam[2], ofam[2]);
      if (gap < minGap) {
        throw new Error(`Simpan ditolak: jarak dosis ${lo.name} dan ${hi.name} terlalu rapat atau urutannya terbalik (minimal ${minGap} hari). Periksa tanggalnya.`);
      }
    }
  }

  const ccBefore = byId(asArray(current["coldChainLogs"]));
  const ccSeen = new Set<string>();
  for (const c of asArray(current["coldChainLogs"])) {
    ccSeen.add(`${str(c["date"])}|${str(c["shift"])}`);
  }
  for (const c of asArray(next["coldChainLogs"])) {
    const old = ccBefore.get(str(c["id"]));
    if (!anyChanged(old, c, ["date", "shift", "temp"])) continue;
    if (!isValidDate(str(c["date"])) || str(c["date"]) > today) {
      throw new Error("Simpan ditolak: tanggal log suhu cold chain wajib tanggal yang sah dan tidak di masa depan.");
    }
    if (!["Pagi", "Sore"].includes(str(c["shift"]))) {
      throw new Error("Simpan ditolak: waktu log suhu cold chain harus Pagi atau Sore.");
    }
    if (!(num(c["temp"]) >= -30 && num(c["temp"]) <= 40)) {
      throw new Error(`Simpan ditolak: suhu cold chain tidak masuk akal (${str(c["temp"])}). Periksa lagi lalu simpan.`);
    }
    // Satu log per tanggal+waktu (akar klinis #13); kembar warisan
    // yang kuncinya tidak berubah tetap bisa dikoreksi suhunya.
    const key = `${str(c["date"])}|${str(c["shift"])}`;
    const oldKey = old ? `${str(old["date"])}|${str(old["shift"])}` : "";
    if (key !== oldKey && ccSeen.has(key)) {
      throw new Error("Simpan ditolak: log suhu cold chain tanggal dan waktu itu sudah tercatat. Periksa lognya supaya tidak dobel.");
    }
    ccSeen.add(key);
  }

  const kipiBefore = byId(asArray(current["kipiRecords"]));
  const kipiSeen = new Set<string>();
  for (const k of asArray(current["kipiRecords"])) {
    kipiSeen.add(`${str(k["patientId"])}|${str(k["date"])}|${normText(k["vaccine"])}|${normText(k["symptoms"])}`);
  }
  for (const k of asArray(next["kipiRecords"])) {
    if (!anyChanged(kipiBefore.get(str(k["id"])), k, [
      "patientId", "date", "vaccine", "symptoms", "action",
    ])) continue;
    checkPatientDate(k, "kejadian KIPI");
    if (!vaccineNames.has(normText(k["vaccine"]))) {
      throw new Error("Simpan ditolak: vaksin terkait KIPI wajib dari daftar Data Induk.");
    }
    if (!str(k["symptoms"]).trim() || !str(k["action"]).trim()) {
      throw new Error("Simpan ditolak: gejala dan derajat/tindakan KIPI wajib diisi.");
    }
    const key = `${str(k["patientId"])}|${str(k["date"])}|${normText(k["vaccine"])}|${normText(k["symptoms"])}`;
    if (kipiSeen.has(key)
      && !asArray(current["kipiRecords"]).some((o) => str(o["id"]) === str(k["id"])
        && `${str(o["patientId"])}|${str(o["date"])}|${normText(o["vaccine"])}|${normText(o["symptoms"])}` === key)) {
      throw new Error("Simpan ditolak: laporan KIPI yang sama sudah tercatat untuk pasien ini.");
    }
    kipiSeen.add(key);
  }

  const stBefore = byId(asArray(current["stuntingRecords"]));
  const stSeen = new Set<string>();
  for (const r of asArray(current["stuntingRecords"])) {
    stSeen.add(`${str(r["patientId"])}|${str(r["date"])}`);
  }
  for (const r of asArray(next["stuntingRecords"])) {
    if (!anyChanged(stBefore.get(str(r["id"])), r, [
      "patientId", "date", "sex", "ageMonths", "bb", "tb",
      "zBBU", "zTBU", "zBBTB", "statusBBU", "statusTBU", "statusBBTB",
    ])) continue;
    const pat = checkPatientDate(r, "pengukuran stunting");
    const sex = str(r["sex"]) || str(pat["sex"]);
    if (!["L", "P"].includes(sex)) {
      throw new Error("Simpan ditolak: jenis kelamin anak wajib L atau P untuk menghitung Z-score.");
    }
    // Tabel Z-score mengikuti jenis kelamin pasien tercatat, bukan
    // kiriman (akar klinis #13): sex catatan yang berlawanan dengan
    // data pasien ditolak, warisan tanpa sex pasien tetap dinilai
    // dari sex catatannya.
    if (["L", "P"].includes(str(pat["sex"])) && sex !== str(pat["sex"])) {
      throw new Error("Simpan ditolak: jenis kelamin pengukuran tidak sama dengan jenis kelamin anak di Data Pasien. Periksa datanya supaya tabel Z-score-nya tidak salah.");
    }
    const ageMonths = num(r["ageMonths"]);
    if (!(ageMonths >= 0 && ageMonths <= 60)) {
      throw new Error("Simpan ditolak: usia anak untuk Z-score harus 0 sampai 60 bulan.");
    }
    if (isValidDate(str(pat["dob"]))
      && Math.abs(ageMonths - monthsBetween(str(pat["dob"]), str(r["date"]))) > 2) {
      throw new Error("Simpan ditolak: usia bulan tidak cocok dengan tanggal lahir anak. Periksa tanggal lahir atau usianya.");
    }
    if (!(num(r["bb"]) >= 1 && num(r["bb"]) <= 40)) {
      throw new Error(`Simpan ditolak: berat badan anak tidak masuk akal (${str(r["bb"])} kg).`);
    }
    if (!(num(r["tb"]) >= 40 && num(r["tb"]) <= 130)) {
      throw new Error(`Simpan ditolak: tinggi/panjang badan anak tidak masuk akal (${str(r["tb"])} cm).`);
    }
    const z = calcZScoreServer(sex, ageMonths, num(r["bb"]), num(r["tb"]));
    for (const f of ["zBBU", "zTBU", "zBBTB", "statusBBU", "statusTBU", "statusBBTB"] as const) {
      if (r[f] !== z[f]) {
        throw new Error("Simpan ditolak: hasil Z-score tidak cocok dengan hitungan dari BB, TB, usia, dan jenis kelaminnya. Hitung ulang di layar lalu simpan.");
      }
    }
    const key = `${str(r["patientId"])}|${str(r["date"])}`;
    if (stSeen.has(key)
      && !asArray(current["stuntingRecords"]).some((o) => str(o["id"]) === str(r["id"])
        && `${str(o["patientId"])}|${str(o["date"])}` === key)) {
      throw new Error("Simpan ditolak: pengukuran stunting anak ini pada tanggal yang sama sudah tercatat.");
    }
    stSeen.add(key);
  }

  const kpspBefore = byId(asArray(current["kpspRecords"]));
  const kpspSeen = new Set<string>();
  for (const r of asArray(current["kpspRecords"])) {
    kpspSeen.add(`${str(r["patientId"])}|${str(r["date"])}|${str(r["ageGroup"])}`);
  }
  for (const r of asArray(next["kpspRecords"])) {
    if (!anyChanged(kpspBefore.get(str(r["id"])), r, [
      "patientId", "date", "ageGroup", "answers", "score", "status",
    ])) continue;
    const pat = checkPatientDate(r, "skrining KPSP");
    if (![3, 6, 9, 12, 18, 24, 36, 48, 60].includes(num(r["ageGroup"]))) {
      throw new Error("Simpan ditolak: kelompok umur KPSP harus salah satu kelompok layar (3 sampai 60 bulan).");
    }
    if (isValidDate(str(pat["dob"]))
      && Math.abs(num(r["ageGroup"]) - monthsBetween(str(pat["dob"]), str(r["date"]))) > 12) {
      throw new Error("Simpan ditolak: kelompok umur KPSP terlalu jauh dari umur anak. Pilih kelompok yang sesuai umurnya.");
    }
    const answers = r["answers"];
    if (!Array.isArray(answers) || answers.length !== 10
      || answers.some((a) => typeof a !== "boolean")) {
      throw new Error("Simpan ditolak: jawaban KPSP wajib 10 jawaban Ya/Tidak tersimpan.");
    }
    const score = answers.filter(Boolean).length;
    if (score === 0) {
      throw new Error("Simpan ditolak: KPSP belum dinilai, belum ada jawaban Ya. Jawab pertanyaannya dulu.");
    }
    const status = score >= 9 ? "Sesuai Umur (S)" : score >= 7
      ? "Meragukan (M), ulangi 2 minggu lagi" : "Penyimpangan (P), rujuk/intervensi";
    if (num(r["score"]) !== score || str(r["status"]) !== status) {
      throw new Error("Simpan ditolak: skor dan kesimpulan KPSP wajib cocok dengan jawaban tersimpan. Skrining ulang lalu simpan.");
    }
    const key = `${str(r["patientId"])}|${str(r["date"])}|${str(r["ageGroup"])}`;
    if (kpspSeen.has(key)
      && !asArray(current["kpspRecords"]).some((o) => str(o["id"]) === str(r["id"])
        && `${str(o["patientId"])}|${str(o["date"])}|${str(o["ageGroup"])}` === key)) {
      throw new Error("Simpan ditolak: skrining KPSP anak ini pada tanggal dan kelompok umur yang sama sudah tercatat.");
    }
    kpspSeen.add(key);
  }
}

// Lab PMB 8 tes + USG + IVA/SADANIS catatan baru/berubah (100x
// 21 Des 2026): hanya nilai mustahil dan kesimpulan yang tidak
// cocok hasil yang ditolak, bukan penilaian klinis. Warisan lama
// tak berubah tidak dikunci. Layar lab tidak terhubung stok
// reagen farmasi, jadi tidak ada potongan stok yang dijaga.
const LAB_TESTS: Record<string, { name: string; unit: string; options?: string[] }> = {
  hb: { name: "Hemoglobin (Hb)", unit: "g/dL" },
  goldar: { name: "Golongan Darah", unit: "", options: ["A (+)", "A (-)", "B (+)", "B (-)", "AB (+)", "AB (-)", "O (+)", "O (-)"] },
  protein_urine: { name: "Protein Urine", unit: "", options: ["Negatif", "+1 (Positif 1)", "+2 (Positif 2)", "+3 (Positif 3)", "+4 (Positif 4)"] },
  gds: { name: "Gula Darah Sewaktu (GDS)", unit: "mg/dL" },
  hbsag: { name: "HBsAg", unit: "", options: ["Non-Reaktif", "Reaktif"] },
  sifilis: { name: "Sifilis", unit: "", options: ["Non-Reaktif", "Reaktif"] },
  hiv: { name: "HIV", unit: "", options: ["Non-Reaktif", "Reaktif"] },
  plano: { name: "Tes Kehamilan (Plano)", unit: "", options: ["Negatif", "Positif"] },
};
function enforceLabUsgIvaRules(
  current: AnyRecord, next: AnyRecord, today: string,
): void {
  const patients = byId(asArray(next["patients"]));
  const daysBetween = (a: string, b: string) =>
    Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);
  const checkPatientDate = (r: AnyRecord, label: string) => {
    const pat = patients.get(str(r["patientId"]));
    if (!pat) {
      throw new Error(`Simpan ditolak: ${label} wajib menunjuk pasien yang ada. Muat ulang halaman lalu masukkan lagi.`);
    }
    if (!isValidDate(str(r["date"])) || str(r["date"]) > today) {
      throw new Error(`Simpan ditolak: tanggal ${label} wajib tanggal yang sah dan tidak di masa depan.`);
    }
    if (isValidDate(str(pat["dob"])) && str(r["date"]) < str(pat["dob"])) {
      throw new Error(`Simpan ditolak: tanggal ${label} tidak boleh sebelum tanggal lahir pasien.`);
    }
    return pat;
  };
  // Dobel baru: kunci yang sudah ada di data lama hanya boleh
  // dipertahankan catatan yang sama; dua catatan baru berkunci
  // sama dalam satu simpan juga ditolak.
  const dupGuard = (key: string, keyOf: (r: AnyRecord) => string, label: string) => {
    const seen = new Map<string, string>();
    for (const r of asArray(current[key])) seen.set(keyOf(r), str(r["id"]));
    return (r: AnyRecord) => {
      const k = keyOf(r);
      const owner = seen.get(k);
      if (owner !== undefined && owner !== str(r["id"])) {
        throw new Error(`Simpan ditolak: ${label} yang sama sudah tercatat untuk pasien ini. Periksa riwayatnya supaya tidak dobel.`);
      }
      seen.set(k, str(r["id"]));
    };
  };
  const parseNum = (v: unknown): number | null => {
    const m = str(v).trim().match(/^-?\d+(?:[.,]\d+)?/);
    return m ? Number(m[0].replace(",", ".")) : null;
  };

  // --- Lab PMB ---
  // Penanda wajib sama aturan deteksi otomatis layar, supaya
  // hasil abnormal tidak bisa disamarkan Normal.
  const labAbnormal = (testId: string, result: string, value: number | null): boolean => {
    if (testId === "hb") return value !== null && value < 11.0;
    if (testId === "gds") return value !== null && value >= 140;
    if (testId === "protein_urine") return result !== "Negatif";
    if (testId === "hbsag" || testId === "sifilis" || testId === "hiv") return result === "Reaktif";
    return false;
  };
  const labKey = (r: AnyRecord) =>
    `${str(r["patientId"])}|${str(r["date"])}|${str(r["testId"]) || (str(r["testName"]) === "Lab ANC (Hb & Protein Urine)" ? "anc-lab" : normText(r["testName"]))}`;
  const labDup = dupGuard("labRecords", labKey, "hasil lab pasien, tes, dan tanggal");
  const labBefore = byId(asArray(current["labRecords"]));
  for (const r of asArray(next["labRecords"])) {
    if (!anyChanged(labBefore.get(str(r["id"])), r, [
      "patientId", "date", "testId", "testName", "result", "unit", "flag", "hb", "proteinUrine",
    ])) continue;
    checkPatientDate(r, "hasil lab");
    const testId = str(r["testId"]);
    if (!testId && str(r["testName"]) === "Lab ANC (Hb & Protein Urine)") {
      // Catatan gabungan dari layar ANC: Hb dan/atau protein urine.
      const hb = str(r["hb"]).trim();
      const prot = str(r["proteinUrine"]).trim();
      if (!["-", "+1", "+2", "+3"].includes(prot)) {
        throw new Error("Simpan ditolak: protein urine lab ANC harus -, +1, +2, atau +3.");
      }
      if (hb && !(parseNum(hb) !== null && parseNum(hb)! >= 2 && parseNum(hb)! <= 25)) {
        throw new Error(`Simpan ditolak: Hb lab ANC tidak masuk akal (${hb} g/dL).`);
      }
      if (!hb && prot === "-") {
        throw new Error("Simpan ditolak: lab ANC kosong, Hb dan protein urine dua-duanya tidak diperiksa.");
      }
      if (str(r["result"]) !== `Hb: ${hb || "-"} g/dL, Protein Urine: ${prot}`) {
        throw new Error("Simpan ditolak: ringkasan hasil lab ANC wajib cocok dengan Hb dan protein urine-nya.");
      }
      // Penanda wajib sama aturan layar (akar klinis #13): Hb di
      // bawah 11 atau protein urine positif tidak boleh tampil
      // Normal hanya karena flag-nya dikosongkan/disamarkan.
      const ancFlag = ((hb && parseNum(hb)! < 11.0) || prot !== "-")
        ? "Abnormal / Perlu Perhatian" : "Normal";
      if (str(r["flag"]) !== ancFlag) {
        throw new Error(`Simpan ditolak: penanda hasil lab ANC wajib ${ancFlag} untuk Hb ${hb || "-"} dan protein urine ${prot}. Periksa hasil dan penandanya.`);
      }
    } else {
      const byName = Object.entries(LAB_TESTS).find(([, t]) => t.name === str(r["testName"]))?.[0];
      const id = testId || byName || "";
      const test = Object.hasOwn(LAB_TESTS, id) ? LAB_TESTS[id] : undefined;
      if (!test || (testId && str(r["testName"]) !== test.name)) {
        throw new Error(`Simpan ditolak: jenis tes lab ${str(r["testName"]) || "(kosong)"} tidak ada di daftar 8 tes PMB. Pilih dari daftarnya.`);
      }
      if (str(r["unit"]) && str(r["unit"]) !== test.unit) {
        throw new Error(`Simpan ditolak: satuan tes ${test.name} harus ${test.unit || "kosong"}.`);
      }
      const result = str(r["result"]).trim();
      if (!result) {
        throw new Error(`Simpan ditolak: hasil tes ${test.name} wajib diisi.`);
      }
      let value: number | null = null;
      let canonical = result;
      if (test.options) {
        // Jalur cepat Laporan menulis hasil bebas: terima pilihan
        // layar persis atau diawali pilihan itu (mis. "+1").
        const opt = [...test.options].sort((a, b) => b.length - a.length)
          .find((o) => result === o || result.startsWith(`${o} `) || result === o.split(" ")[0]);
        if (!opt) {
          throw new Error(`Simpan ditolak: hasil tes ${test.name} harus salah satu pilihan layar (${test.options.join(", ")}).`);
        }
        canonical = opt;
      } else {
        value = parseNum(result);
        const [lo, hi] = id === "hb" ? [2, 25] : [10, 1500];
        if (value === null || value < lo || value > hi) {
          throw new Error(`Simpan ditolak: hasil tes ${test.name} tidak masuk akal (${result} ${test.unit}). Periksa lagi lalu simpan.`);
        }
      }
      const flag = labAbnormal(id, canonical, value)
        ? "Abnormal / Perlu Perhatian" : "Normal";
      if (str(r["flag"]) !== flag) {
        throw new Error(`Simpan ditolak: penanda hasil ${test.name} wajib ${flag} untuk hasil ${result}. Periksa hasil dan penandanya.`);
      }
    }
    labDup(r);
  }

  // --- USG kebidanan ---
  const usgDup = dupGuard("usgRecords",
    (r) => `${str(r["patientId"])}|${str(r["date"])}|${normText(r["gaUsg"])}|${str(r["efw"])}`,
    "catatan USG pasien, tanggal, usia kehamilan, dan taksiran berat");
  const usgBefore = byId(asArray(current["usgRecords"]));
  for (const r of asArray(next["usgRecords"])) {
    if (!anyChanged(usgBefore.get(str(r["id"])), r, [
      "patientId", "date", "fetusCount", "presentation", "bpd", "hc", "ac",
      "fl", "efw", "gaUsg", "eddUsg", "placenta", "sdp", "djj", "conclusion",
    ])) continue;
    checkPatientDate(r, "USG");
    if (!["Tunggal Hidup", "Kembar (Gemelli)", "Intrauterine (Awal Kehamilan)"].includes(str(r["fetusCount"]))) {
      throw new Error("Simpan ditolak: jumlah janin USG harus salah satu pilihan layar.");
    }
    if (!["Kepala", "Sungsang", "Lintang", "Belum Terbentuk / Variabel"].includes(str(r["presentation"]))) {
      throw new Error("Simpan ditolak: presentasi janin USG harus salah satu pilihan layar.");
    }
    if (!["Fundus", "Corpus Anterior", "Corpus Posterior", "Lateral", "Letak Rendah",
      "Plasenta Previa Marginalis", "Plasenta Previa Totalis"].includes(str(r["placenta"]))) {
      throw new Error("Simpan ditolak: letak plasenta USG harus salah satu pilihan layar.");
    }
    const gaM = str(r["gaUsg"]).trim().toLowerCase()
      .match(/^(\d{1,2})\s*(?:minggu|mgg)(?:\s*(\d)\s*hari)?$/);
    if (!gaM) {
      throw new Error("Simpan ditolak: usia kehamilan USG wajib ditulis misalnya 28 minggu 3 hari.");
    }
    const gaWeeks = Number(gaM[1]);
    const gaDays = gaWeeks * 7 + Number(gaM[2] ?? 0);
    if (gaWeeks < 3 || gaWeeks > 45 || Number(gaM[2] ?? 0) > 6) {
      throw new Error(`Simpan ditolak: usia kehamilan USG tidak masuk akal (${str(r["gaUsg"])}).`);
    }
    if (str(r["eddUsg"])) {
      if (!isValidDate(str(r["eddUsg"]))) {
        throw new Error("Simpan ditolak: HPL versi USG wajib tanggal yang sah atau dikosongkan.");
      }
      const expected = daysBetween(str(r["date"]), str(r["eddUsg"])) + gaDays;
      if (Math.abs(expected - 280) > 21) {
        throw new Error("Simpan ditolak: HPL versi USG tidak cocok dengan usia kehamilan dan tanggal USG-nya. Periksa lagi lalu simpan.");
      }
    }
    const bio: Record<string, [number | null, number, number, number, number]> = {
      // kolom: [nilai, batas bawah, batas atas, taksiran per minggu UK, toleransi]
      bpd: [parseNum(r["bpd"]), 10, 120, 2.35, 0.4],
      hc: [parseNum(r["hc"]), 50, 400, 8.7, 0.35],
      ac: [parseNum(r["ac"]), 50, 450, 7.6, 0.4],
      fl: [parseNum(r["fl"]), 5, 95, 1.6, 0.45],
    };
    for (const [field, [v, lo, hi, perWeek, tol]] of Object.entries(bio)) {
      if (str(r[field]).trim() && v === null) {
        throw new Error(`Simpan ditolak: biometri ${field.toUpperCase()} USG wajib angka mm atau dikosongkan.`);
      }
      if (v === null) continue;
      if (v < lo || v > hi) {
        throw new Error(`Simpan ditolak: biometri ${field.toUpperCase()} USG tidak masuk akal (${v} mm).`);
      }
      if (gaWeeks >= 14 && Math.abs(v / (perWeek * gaWeeks) - 1) > tol) {
        throw new Error(`Simpan ditolak: biometri ${field.toUpperCase()} ${v} mm tidak cocok dengan usia kehamilan ${gaWeeks} minggu. Periksa lagi lalu simpan.`);
      }
    }
    const efw = parseNum(r["efw"]);
    if (str(r["efw"]).trim() && (efw === null || efw < 20 || efw > 7000)) {
      throw new Error(`Simpan ditolak: taksiran berat janin USG tidak masuk akal (${str(r["efw"])} gram).`);
    }
    if (efw !== null && gaWeeks >= 14) {
      // Pita longgar EFW terhadap UK (jangkar median kasar):
      // pertumbuhan terhambat/makrosomia berat tetap lolos,
      // yang ditolak hanya mustahil untuk UK-nya.
      const anchors: [number, number][] = [[14, 93], [20, 300], [28, 1000], [36, 2600], [40, 3400], [45, 4000]];
      let expected = anchors[anchors.length - 1]![1];
      for (let i = 0; i < anchors.length - 1; i++) {
        const [w1, g1] = anchors[i]!;
        const [w2, g2] = anchors[i + 1]!;
        if (gaWeeks >= w1 && gaWeeks <= w2) {
          expected = Math.exp(Math.log(g1) + (Math.log(g2) - Math.log(g1)) * (gaWeeks - w1) / (w2 - w1));
          break;
        }
      }
      if (efw / expected < 0.3 || efw / expected > 3) {
        throw new Error(`Simpan ditolak: taksiran berat janin ${efw} gram tidak masuk akal untuk usia kehamilan ${gaWeeks} minggu. Periksa lagi lalu simpan.`);
      }
    }
    const [bpd, , ac, fl] = [bio["bpd"]![0], bio["hc"]![0], bio["ac"]![0], bio["fl"]![0]];
    if (efw !== null && bpd && ac && fl) {
      // Rumus Hadlock layar; isian manual alat lain boleh beda
      // wajar, yang ditolak hanya meleset jauh.
      const log10Efw = 1.335 - 0.0034 * (ac / 10) * (fl / 10)
        + 0.0316 * (bpd / 10) + 0.0457 * (ac / 10) + 0.1623 * (fl / 10);
      const hadlock = Math.pow(10, log10Efw);
      if (efw / hadlock < 0.75 || efw / hadlock > 1.33) {
        throw new Error(`Simpan ditolak: taksiran berat janin ${efw} gram meleset jauh dari hitungan biometrinya (sekitar ${Math.round(hadlock)} gram). Periksa lagi lalu simpan.`);
      }
    }
    const djj = parseNum(r["djj"]);
    if (str(r["djj"]).trim() && (djj === null || djj < 50 || djj > 240)) {
      throw new Error(`Simpan ditolak: DJJ USG tidak masuk akal (${str(r["djj"])} x/menit).`);
    }
    const sdp = parseNum(r["sdp"]);
    if (str(r["sdp"]).trim() && sdp !== null && (sdp < 0 || sdp > 20)) {
      throw new Error(`Simpan ditolak: cairan ketuban SDP USG tidak masuk akal (${str(r["sdp"])}).`);
    }
    if (!str(r["conclusion"]).trim()) {
      throw new Error("Simpan ditolak: kesimpulan USG wajib diisi.");
    }
    usgDup(r);
  }

  // --- IVA ---
  const ivaDup = dupGuard("ivaRecords",
    (r) => `${str(r["patientId"])}|${str(r["date"])}|${str(r["result"])}`,
    "hasil IVA pasien, tanggal, dan hasil");
  const ivaBefore = byId(asArray(current["ivaRecords"]));
  for (const r of asArray(next["ivaRecords"])) {
    if (!anyChanged(ivaBefore.get(str(r["id"])), r, [
      "patientId", "date", "ssk", "result", "lesion", "cryoEligibility", "action",
    ])) continue;
    checkPatientDate(r, "IVA");
    if (!["Ya (Tampak Jelas)", "Tidak (Masuk Kanalis)"].includes(str(r["ssk"]))) {
      throw new Error("Simpan ditolak: SSK tampak harus salah satu pilihan layar IVA.");
    }
    const result = str(r["result"]);
    const cryo = str(r["cryoEligibility"]);
    const action = str(r["action"]);
    if (!["Negatif", "Positif", "Radang / Servisitis", "Curiga Kanker"].includes(result)) {
      throw new Error("Simpan ditolak: hasil IVA harus salah satu pilihan layar.");
    }
    if (!["Tidak Perlu (Negatif)", "Layak Krioterapi",
      "Tidak Layak (Lesi >75% / Masuk Kanalis)"].includes(cryo)) {
      throw new Error("Simpan ditolak: kelayakan krioterapi harus salah satu pilihan layar IVA.");
    }
    if (!["Edukasi & Kontrol Ulang 1-5 Tahun", "Terapi Radang / Antibiotik",
      "Dilakukan Krioterapi", "Rujuk ke FKRTL / Dokter SpOG"].includes(action)) {
      throw new Error("Simpan ditolak: tindakan IVA harus salah satu pilihan layar.");
    }
    // Tindakan wajib cocok hasil: yang positif/curiga tidak boleh
    // pulang hanya dengan edukasi, yang negatif tidak dikrioterapi.
    const cocok =
      result === "Negatif"
        ? cryo === "Tidak Perlu (Negatif)" && action === "Edukasi & Kontrol Ulang 1-5 Tahun"
        : result === "Positif"
          ? (cryo === "Layak Krioterapi"
            ? ["Dilakukan Krioterapi", "Rujuk ke FKRTL / Dokter SpOG"].includes(action)
            : cryo === "Tidak Layak (Lesi >75% / Masuk Kanalis)"
              && action === "Rujuk ke FKRTL / Dokter SpOG")
          : result === "Radang / Servisitis"
            ? ["Terapi Radang / Antibiotik", "Rujuk ke FKRTL / Dokter SpOG"].includes(action)
            : action === "Rujuk ke FKRTL / Dokter SpOG";
    if (!cocok) {
      throw new Error(`Simpan ditolak: tindakan dan kelayakan krioterapi tidak cocok dengan hasil IVA ${result}. Periksa lagi lalu simpan.`);
    }
    if (result === "Positif" && !str(r["lesion"]).trim()) {
      throw new Error("Simpan ditolak: detail lesi wajib diisi bila hasil IVA Positif.");
    }
    ivaDup(r);
  }

  // --- SADANIS ---
  const sadDup = dupGuard("sadanisRecords",
    (r) => `${str(r["patientId"])}|${str(r["date"])}|${str(r["result"])}`,
    "hasil SADANIS pasien, tanggal, dan hasil");
  const sadBefore = byId(asArray(current["sadanisRecords"]));
  for (const r of asArray(next["sadanisRecords"])) {
    if (!anyChanged(sadBefore.get(str(r["id"])), r, [
      "patientId", "date", "result", "finding", "sadariEducated", "plan",
    ])) continue;
    checkPatientDate(r, "SADANIS");
    const result = str(r["result"]);
    if (!["Normal (Tidak ada kelainan)", "Benjolan / Massa", "Nyeri Tekan / Mastitis",
      "Perubahan Kulit / Retraksi Puting", "Cairan / Sekret Puting"].includes(result)) {
      throw new Error("Simpan ditolak: hasil SADANIS harus salah satu pilihan layar.");
    }
    if (typeof r["sadariEducated"] !== "boolean") {
      throw new Error("Simpan ditolak: edukasi SADARI wajib tercatat ya atau tidak.");
    }
    if (!result.startsWith("Normal")) {
      if (!str(r["finding"]).trim()) {
        throw new Error("Simpan ditolak: temuan detail wajib diisi bila hasil SADANIS tidak normal.");
      }
      if (!str(r["plan"]).trim()
        || normText(r["plan"]) === "kontrol rutin & sadari bulanan") {
        throw new Error("Simpan ditolak: tindak lanjut SADANIS tidak normal wajib ditulis khusus, tidak cukup kontrol rutin. Tulis rujukan atau kontrol ulangnya.");
      }
    }
    sadDup(r);
  }
}

/**
 * Workstation SOAP + e-resep + Baby Spa/Home Care pada keadaan
 * akhir (100x 21 Des 2026). Catatan baru/berubah saja; teks bebas
 * O/A/P dan notes wellness boleh diedit pada warisan lama tanpa
 * mengunci. Hanya nilai mustahil yang ditolak, bukan penilaian
 * klinis: pasien nyata, tanggal sah tidak masa depan/sebelum
 * lahir, keluhan (S) wajib seperti layar, TTV masuk akal dan IMT
 * cocok BB/TB, ICD-10 daftar 164 tepat satu utama bila diisi,
 * item resep nama+dosis wajib jumlah bulat 1-1000 harga tak
 * negatif. Resep bukan luar wajib punya e-resep farmasi yang
 * itemnya sama; resep luar tidak boleh punya e-resep. E-resep
 * diserahkan wajib rincian penyerahan cocok item, batch nyata
 * belum kedaluwarsa saat diserahkan, dan mutasi stok keluar
 * ber-ref e-resep itu totalnya persis jumlah resep (potongan
 * FEFO-nya sendiri dijaga enforceStockRules). Wellness: layanan
 * dari tarif Wellness/Home Care (atau 6 layanan layar bila tarif
 * kategori itu kosong), lokasi pilihan layar, tarif tidak di
 * atas daftar (diskon boleh), durasi 5-480 menit, terapis wajib,
 * layanan bayi untuk umur di bawah 10 tahun dan pijat laktasi
 * untuk 10 tahun ke atas bila tanggal lahir tercatat, kunjungan
 * rumah wajib alamat pasien tercatat. Layar wellness tidak
 * mencatat berat/suhu dan SOAP tidak mencatat tanggal kontrol,
 * jadi keduanya tidak dikarang.
 */
const WELLNESS_FALLBACK: Record<string, number> = {
  "Baby Spa": 120000, "Pijat Bayi": 75000,
  "Pijat Laktasi / Oksitosin": 100000, "Cukur Bayi": 60000,
  "Tindik Telinga Bayi": 75000, "Home Care Ibu / Bayi": 150000,
};
function enforceSoapWellnessRules(
  current: AnyRecord, next: AnyRecord, today: string,
): void {
  const patients = byId(asArray(next["patients"]));
  const fieldNum = (v: unknown): number | null => {
    if (v === "" || v == null) return null;
    const n = typeof v === "number" ? v : Number(str(v).replace(",", "."));
    return Number.isFinite(n) ? n : NaN;
  };
  const range = (v: unknown, lo: number, hi: number, label: string) => {
    const n = fieldNum(v);
    if (n === null) return;
    if (!(n >= lo && n <= hi)) {
      throw new Error(`Simpan ditolak: ${label} tidak masuk akal (${str(v)}). Periksa lagi lalu simpan.`);
    }
  };
  const daysBetween = (a: string, b: string) =>
    Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);
  const checkPatientDate = (r: AnyRecord, label: string) => {
    const pat = patients.get(str(r["patientId"]));
    if (!pat) {
      throw new Error(`Simpan ditolak: ${label} wajib menunjuk pasien yang ada. Muat ulang halaman lalu masukkan lagi.`);
    }
    if (!isValidDate(str(r["date"])) || str(r["date"]) > today) {
      throw new Error(`Simpan ditolak: tanggal ${label} wajib tanggal yang sah dan tidak di masa depan.`);
    }
    if (isValidDate(str(pat["dob"])) && str(r["date"]) < str(pat["dob"])) {
      throw new Error(`Simpan ditolak: tanggal ${label} tidak boleh sebelum pasien lahir.`);
    }
    if (str(r["time"]) && !/^([01]\d|2[0-3]):[0-5]\d$/.test(str(r["time"]))) {
      throw new Error(`Simpan ditolak: jam ${label} wajib jam yang sah, misalnya 09:00.`);
    }
    return pat;
  };
  // Dobel baru: kunci yang sudah ada di state lama (selain catatan
  // ini sendiri) atau dibuat dua kali dalam simpan ini ditolak;
  // kembar warisan yang tidak berubah dibiarkan.
  const dupGuard = (key: string, keyOf: (r: AnyRecord) => string, label: string) => {
    const seen = new Map<string, string>();
    for (const r of asArray(current[key])) {
      const k = keyOf(r);
      if (k && !seen.has(k)) seen.set(k, str(r["id"]));
    }
    return (r: AnyRecord) => {
      const k = keyOf(r);
      if (!k) return;
      const holder = seen.get(k);
      if (holder !== undefined && holder !== str(r["id"])) {
        throw new Error(`Simpan ditolak: ${label} yang sama sudah tercatat. Periksa riwayatnya supaya tidak dobel.`);
      }
      seen.set(k, str(r["id"]));
    };
  };
  const checkRxItems = (items: unknown, label: string) => {
    if (!Array.isArray(items)) {
      throw new Error(`Simpan ditolak: daftar obat ${label} tidak dikenal. Muat ulang halaman lalu masukkan lagi.`);
    }
    const totals = new Map<string, number>();
    for (const it of asArray(items as AnyRecord[])) {
      const name = str(it["name"]).trim();
      if (!name || !str(it["dose"]).trim()) {
        throw new Error(`Simpan ditolak: obat ${label} wajib nama dan aturan pakai.`);
      }
      const qty = num(it["qty"]);
      if (!Number.isInteger(qty) || qty < 1 || qty > 1000) {
        throw new Error(`Simpan ditolak: jumlah obat ${name} wajib bilangan bulat 1 sampai 1000.`);
      }
      if (!(num(it["price"]) >= 0)) {
        throw new Error(`Simpan ditolak: harga obat ${name} tidak boleh negatif.`);
      }
      totals.set(normText(name), (totals.get(normText(name)) ?? 0) + qty);
    }
    return totals;
  };

  const erxByVisit = new Map<string, AnyRecord[]>();
  for (const rx of asArray(next["ePrescriptions"])) {
    const k = str(rx["visitId"]);
    erxByVisit.set(k, [...(erxByVisit.get(k) ?? []), rx]);
  }
  const visitDup = dupGuard("visits", (r) =>
    `${str(r["patientId"])}|${str(r["date"])}|${normText(r["subjective"])}`,
    "kunjungan SOAP pasien, tanggal, dan keluhan");
  const visitsBefore = byId(asArray(current["visits"]));
  for (const r of asArray(next["visits"])) {
    const old = visitsBefore.get(str(r["id"]));
    if (!anyChanged(old, r, [
      "patientId", "date", "time", "ttv", "subjective", "icd10",
      "isExternalRx", "rxItems",
    ])) continue;
    checkPatientDate(r, "kunjungan SOAP");
    if (!str(r["subjective"]).trim()) {
      throw new Error("Simpan ditolak: keluhan utama (S) wajib diisi seperti di layar SOAP.");
    }
    const ttv = asRecord(r["ttv"]);
    range(ttv["sys"], 50, 300, "TD sistolik");
    range(ttv["dia"], 30, 200, "TD diastolik");
    const sys = fieldNum(ttv["sys"]), dia = fieldNum(ttv["dia"]);
    if (sys !== null && dia !== null && !(sys > dia)) {
      throw new Error("Simpan ditolak: TD sistolik wajib lebih besar dari diastolik.");
    }
    range(ttv["hr"], 20, 250, "nadi");
    range(ttv["rr"], 5, 80, "laju napas");
    range(ttv["temp"], 30, 45, "suhu tubuh");
    range(ttv["spo2"], 50, 100, "SpO2");
    range(ttv["bb"], 0.5, 300, "berat badan (kg)");
    range(ttv["tb"], 30, 250, "tinggi badan (cm)");
    range(ttv["lila"], 5, 80, "LILA (cm)");
    const bb = fieldNum(ttv["bb"]), tb = fieldNum(ttv["tb"]);
    const imtText = str(ttv["imt"]).trim();
    if (imtText) {
      const m = imtText.match(/^(\d+(?:[.,]\d+)?)\s*(?:\((Kurus|Normal|Gemuk|Obesitas)\))?$/);
      if (!m) {
        throw new Error("Simpan ditolak: IMT wajib angka hasil hitung layar, misalnya 22.0 (Normal).");
      }
      if (bb !== null && tb !== null && bb > 0 && tb > 0) {
        const imt = bb / Math.pow(tb / 100, 2);
        const cat = imt < 18.5 ? "Kurus" : imt < 25 ? "Normal" : imt < 30 ? "Gemuk" : "Obesitas";
        if (Math.abs(Number((m[1] ?? "").replace(",", ".")) - imt) > 0.15
          || (m[2] && m[2] !== cat)) {
          throw new Error("Simpan ditolak: IMT tidak cocok dengan berat dan tinggi badan. Muat ulang halaman lalu simpan lagi.");
        }
      }
    }
    const icd = r["icd10"];
    if (icd !== undefined && !Array.isArray(icd)) {
      throw new Error("Simpan ditolak: daftar ICD-10 SOAP tidak dikenal. Muat ulang halaman lalu pilih lagi.");
    }
    const codes = new Set<string>();
    let primaries = 0;
    for (const c of asArray(icd as AnyRecord[] | undefined)) {
      const code = str(c["code"]);
      if (!Object.hasOwn(ICD10_NAMES, code) || str(c["name"]) !== ICD10_NAMES[code] || codes.has(code)) {
        throw new Error(`Simpan ditolak: kode ICD-10 ${code || "(kosong)"} tidak ada di daftar layar atau dobel. Pilih dari daftar lalu simpan.`);
      }
      codes.add(code);
      if (c["primary"] === true) primaries++;
    }
    if (codes.size && primaries !== 1) {
      throw new Error("Simpan ditolak: ICD-10 SOAP wajib tepat satu diagnosis utama. Periksa pilihannya lalu simpan.");
    }
    if (typeof r["isExternalRx"] !== "boolean" && r["isExternalRx"] !== undefined) {
      throw new Error("Simpan ditolak: penanda resep luar wajib tercatat ya atau tidak.");
    }
    const totals = checkRxItems(r["rxItems"] ?? [], "resep SOAP");
    const linked = erxByVisit.get(str(r["id"])) ?? [];
    if (r["isExternalRx"] === true && linked.length) {
      throw new Error("Simpan ditolak: resep luar tidak boleh punya e-resep farmasi. Periksa mode resepnya lalu simpan.");
    }
    if (r["isExternalRx"] !== true && totals.size) {
      const match = linked.some((rx) => {
        if (str(rx["patientId"]) !== str(r["patientId"])) return false;
        const erxTotals = new Map<string, number>();
        for (const it of asArray(rx["items"])) {
          erxTotals.set(normText(it["name"]),
            (erxTotals.get(normText(it["name"])) ?? 0) + (num(it["qty"]) || 0));
        }
        return erxTotals.size === totals.size
          && [...totals].every(([k, v]) => erxTotals.get(k) === v);
      });
      if (!match) {
        throw new Error("Simpan ditolak: resep SOAP wajib terkirim ke farmasi sebagai e-resep dengan obat dan jumlah yang sama. Muat ulang halaman lalu simpan lagi.");
      }
    }
    visitDup(r);
  }

  const visitsById = byId(asArray(next["visits"]));
  const batchesByNumber = new Map<string, AnyRecord[]>();
  for (const b of asArray(next["pharmacyBatches"])) {
    const k = normText(b["batchNumber"]);
    batchesByNumber.set(k, [...(batchesByNumber.get(k) ?? []), b]);
  }
  const erxBefore = byId(asArray(current["ePrescriptions"]));
  const ERX_FIELDS = [
    "visitId", "patientId", "date", "time", "items", "status",
    "dispensedAt", "dispensedDetail",
  ];
  // Satu SOAP maksimal satu e-resep aktif (akar klinis #10): e-resep
  // kedua untuk kunjungan yang sama membuat penyerahan dan potong
  // stok bisa terjadi dua kali. Kembar warisan yang sama sekali
  // tidak disentuh tidak mengunci simpan lain; menyentuh salah
  // satunya (termasuk menyerahkan) wajib membereskan kembarnya dulu.
  for (const [visitId, group] of erxByVisit) {
    if (!visitId || group.length < 2) continue;
    const beforeCount = asArray(current["ePrescriptions"])
      .filter((rx) => str(rx["visitId"]) === visitId).length;
    const visit = visitsById.get(visitId);
    const visitTouched = visit !== undefined && anyChanged(
      visitsBefore.get(visitId), visit,
      ["patientId", "date", "isExternalRx", "rxItems"],
    );
    if (group.length > beforeCount || visitTouched
      || group.some((rx) => anyChanged(erxBefore.get(str(rx["id"])), rx, ERX_FIELDS))) {
      throw new Error("Simpan ditolak: satu kunjungan SOAP hanya boleh punya satu e-resep aktif supaya obat dan stok tidak terpotong dua kali. Hapus e-resep kembarnya dulu, lalu simpan lagi.");
    }
  }
  // E-resep yang sudah diserahkan tidak bisa dihapus untuk dibuat
  // dan diserahkan ulang; stoknya sudah terpotong tercatat.
  {
    const nextErx = byId(asArray(next["ePrescriptions"]));
    for (const oldRx of asArray(current["ePrescriptions"])) {
      if (!nextErx.has(str(oldRx["id"])) && str(oldRx["status"]) === "diserahkan") {
        throw new Error("Simpan ditolak: e-resep yang sudah diserahkan tidak bisa dihapus, stoknya sudah terpotong tercatat di kartu stok.");
      }
    }
  }
  for (const rx of asArray(next["ePrescriptions"])) {
    const old = erxBefore.get(str(rx["id"]));
    if (!anyChanged(old, rx, ERX_FIELDS)) continue;
    // Penyerahan sekali: sesudah diserahkan, isi dan rincian
    // penyerahannya terkunci; perubahan apa pun adalah penyerahan
    // kedua yang menyamar.
    if (old && str(old["status"]) === "diserahkan") {
      throw new Error("Simpan ditolak: e-resep ini sudah diserahkan dan stoknya sudah terpotong, jadi isi dan rincian penyerahannya tidak bisa diubah atau diserahkan lagi.");
    }
    checkPatientDate(rx, "e-resep");
    const visit = visitsById.get(str(rx["visitId"]));
    if (!visit || str(visit["patientId"]) !== str(rx["patientId"])) {
      throw new Error("Simpan ditolak: e-resep wajib menunjuk kunjungan SOAP pasien yang sama. Muat ulang halaman lalu masukkan lagi.");
    }
    if (visit["isExternalRx"] === true) {
      throw new Error("Simpan ditolak: resep luar tidak boleh punya e-resep farmasi. Periksa mode resepnya lalu simpan.");
    }
    const totals = checkRxItems(rx["items"], "e-resep");
    if (!totals.size) {
      throw new Error("Simpan ditolak: e-resep wajib menyebut minimal satu obat.");
    }
    const status = str(rx["status"]);
    if (!["menunggu", "diserahkan"].includes(status)) {
      throw new Error("Simpan ditolak: status e-resep harus menunggu atau diserahkan.");
    }
    if (status === "menunggu") {
      if (rx["dispensedAt"] || asArray(rx["dispensedDetail"]).length) {
        throw new Error("Simpan ditolak: e-resep yang masih menunggu tidak boleh punya rincian penyerahan.");
      }
      continue;
    }
    const witaDateOf = (raw: string): string => {
      const trimmed = raw.trim();
      if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
        return isValidDate(trimmed) ? trimmed : "";
      }
      if (/^\d{4}-\d{2}-\d{2}T/.test(trimmed)) {
        if (!isValidDate(trimmed.slice(0, 10))) return "";
        const d = new Date(trimmed);
        if (Number.isNaN(d.getTime())) return "";
        return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Makassar" }).format(d);
      }
      return "";
    };
    const dispensedDay = witaDateOf(str(rx["dispensedAt"]));
    if (!isValidDate(dispensedDay) || dispensedDay < str(rx["date"])
      || daysBetween(today, dispensedDay) > 1) {
      throw new Error("Simpan ditolak: tanggal penyerahan e-resep tidak masuk akal.");
    }
    const detailTotals = new Map<string, number>();
    for (const d of asArray(rx["dispensedDetail"])) {
      const name = normText(d["name"]);
      const deducted = num(d["deducted"]);
      let batchSum = 0;
      for (const part of asArray(d["batches"])) {
        const qty = num(part["qty"]);
        if (!Number.isInteger(qty) || qty < 1) {
          throw new Error("Simpan ditolak: jumlah per batch penyerahan e-resep wajib bilangan bulat mulai 1.");
        }
        batchSum += qty;
        const batch = (batchesByNumber.get(normText(part["batchNumber"])) ?? [])
          .find((b) => normText(b["name"]) === name);
        if (!batch) {
          throw new Error(`Simpan ditolak: batch ${str(part["batchNumber"])} untuk ${str(d["name"])} tidak ada di stok farmasi.`);
        }
        if (isValidDate(str(batch["expiryDate"])) && str(batch["expiryDate"]) < dispensedDay) {
          throw new Error(`Simpan ditolak: batch ${str(part["batchNumber"])} sudah kedaluwarsa saat diserahkan, tidak boleh diserahkan.`);
        }
      }
      if (!Number.isInteger(deducted) || deducted !== batchSum) {
        throw new Error("Simpan ditolak: rincian penyerahan e-resep wajib sama jumlah per batchnya.");
      }
      detailTotals.set(name, (detailTotals.get(name) ?? 0) + deducted);
    }
    if (detailTotals.size !== totals.size
      || [...totals].some(([k, v]) => detailTotals.get(k) !== v)) {
      throw new Error("Simpan ditolak: obat yang diserahkan wajib persis sama dengan isi e-resep.");
    }
    const moved = new Map<string, number>();
    for (const mv of asArray(next["stockMovements"])) {
      if (str(mv["ref"]) !== str(rx["id"]) || str(mv["type"]) !== "keluar") continue;
      moved.set(normText(mv["itemName"]),
        (moved.get(normText(mv["itemName"])) ?? 0) - (num(mv["qtyChange"]) || 0));
    }
    if (moved.size !== totals.size
      || [...totals].some(([k, v]) => moved.get(k) !== v)) {
      throw new Error("Simpan ditolak: e-resep diserahkan wajib terpotong stok persis sejumlah resepnya. Serahkan lewat menu Farmasi supaya stok terpotong FEFO.");
    }
  }
  // Potong stok ber-ref e-resep hanya pada simpan penyerahannya
  // sendiri (menunggu -> diserahkan). Mutasi keluar baru yang
  // menunjuk e-resep yang sudah diserahkan sebelumnya, atau yang
  // masih menunggu, adalah potongan kedua/prematur.
  {
    const beforeMovementIds = new Set(
      asArray(current["stockMovements"]).map((m) => str(m["id"])),
    );
    const nextErx = byId(asArray(next["ePrescriptions"]));
    for (const mv of asArray(next["stockMovements"])) {
      if (beforeMovementIds.has(str(mv["id"])) || str(mv["type"]) !== "keluar") continue;
      const ref = str(mv["ref"]);
      const oldRx = erxBefore.get(ref);
      const newRx = nextErx.get(ref);
      if (!oldRx && !newRx) continue;
      if ((oldRx && str(oldRx["status"]) === "diserahkan")
        || (newRx && str(newRx["status"]) === "menunggu")) {
        throw new Error("Simpan ditolak: stok e-resep hanya terpotong sekali, pada saat penyerahannya lewat menu Farmasi.");
      }
    }
  }

  const settings = asRecord(next["settings"]);
  const wellnessTariffs = asArray(settings["tariffs"])
    .filter((t) => str(t["category"]) === "Wellness / Home Care");
  const servicePrices = new Map<string, number>(
    wellnessTariffs.length
      ? wellnessTariffs.map((t) => [str(t["name"]), num(t["price"])] as [string, number])
      : Object.entries(WELLNESS_FALLBACK),
  );
  const wellnessDup = dupGuard("wellnessRecords", (r) =>
    `${str(r["patientId"])}|${str(r["date"])}|${normText(r["serviceName"])}|${normText(r["location"])}`,
    "sesi Baby Spa/Home Care pasien, tanggal, layanan, dan lokasi");
  const wellnessBefore = byId(asArray(current["wellnessRecords"]));
  for (const r of asArray(next["wellnessRecords"])) {
    const old = wellnessBefore.get(str(r["id"]));
    if (!anyChanged(old, r, [
      "patientId", "date", "serviceName", "location", "price",
      "duration", "therapist",
    ])) continue;
    const pat = checkPatientDate(r, "sesi Baby Spa/Home Care");
    const service = str(r["serviceName"]);
    if (!servicePrices.has(service)) {
      throw new Error("Simpan ditolak: jenis layanan harus salah satu daftar Baby Spa & Home Care di layar.");
    }
    const location = str(r["location"]);
    if (!["Di Praktik (Ruang Baby Spa)", "Home Care (Kunjungan Rumah)"].includes(location)) {
      throw new Error("Simpan ditolak: lokasi layanan harus Di Praktik (Ruang Baby Spa) atau Home Care (Kunjungan Rumah).");
    }
    if (location.startsWith("Home Care") && !str(pat["address"]).trim()) {
      throw new Error("Simpan ditolak: kunjungan rumah wajib alamat pasien tercatat. Isi alamat di Data Pasien dulu lalu simpan.");
    }
    const price = num(r["price"]);
    const listPrice = servicePrices.get(service) ?? NaN;
    if (!(price >= 0) || (Number.isFinite(listPrice) && price > listPrice)) {
      throw new Error(`Simpan ditolak: tarif ${service} tidak boleh di atas tarif daftar. Diskon di bawah tarif boleh.`);
    }
    const duration = num(r["duration"]);
    if (!Number.isInteger(duration) || duration < 5 || duration > 480) {
      throw new Error("Simpan ditolak: durasi sesi wajib bilangan bulat 5 sampai 480 menit.");
    }
    if (!str(r["therapist"]).trim()) {
      throw new Error("Simpan ditolak: terapis/bidan sesi wajib diisi.");
    }
    if (isValidDate(str(pat["dob"]))) {
      const ageDays = daysBetween(str(pat["dob"]), str(r["date"]));
      const babyService = !/home care/i.test(service) && /bayi|baby/i.test(service);
      if (babyService && ageDays >= 10 * 365) {
        throw new Error(`Simpan ditolak: ${service} untuk bayi/anak di bawah 10 tahun. Periksa pasien atau layanannya.`);
      }
      if (/laktasi/i.test(service) && ageDays < 10 * 365) {
        throw new Error("Simpan ditolak: pijat laktasi untuk ibu, bukan bayi/anak di bawah 10 tahun. Periksa pasien atau layanannya.");
      }
    }
    wellnessDup(r);
  }
}

function enforceClinicalRules(current: AnyRecord, next: AnyRecord, role: Role, opts: { restore?: boolean } = {}): void {
  const today = todayMakassar();

  // Semua daftar catatan (audit pra-deploy #1): id kembar/tanpa-id
  // baru di daftar mana pun membuat selisih ambigu dan membuka
  // jalan menghapus catatan orang lain lewat salinan se-id.
  rejectNewDuplicateIds(current, next, [...ARRAY_KEYS]);

  // Nomor urut pada keadaan akhir tidak boleh menabrak catatan lain,
  // termasuk hasil edit catatan lama (audit #3). Kembar lama yang
  // persis sama (catatan dan nomornya) dibiarkan apa adanya dan
  // menyelesaikannya tetap jalan; yang ditolak hanya kembar yang
  // baru dibuat atau bertambah.
  const rejectNewDuplicates = (
    key: string,
    label: string,
    numberOf: (r: AnyRecord) => string,
  ) => {
    const groups = (list: AnyRecord[]) => {
      const m = new Map<string, string[]>();
      for (const r of list) {
        const n = numberOf(r);
        if (n) m.set(n, [...(m.get(n) ?? []), str(r["id"])]);
      }
      return m;
    };
    const beforeGroups = groups(asArray(current[key]));
    for (const [n, ids] of groups(asArray(next[key]))) {
      if (ids.length < 2) continue;
      const beforeIds = beforeGroups.get(n) ?? [];
      const sameOldPair = ids.length <= beforeIds.length
        && ids.every((id) => beforeIds.includes(id));
      if (!sameOldPair) {
        throw new Error(
          `Simpan ditolak: ${label} ${n} sudah dipakai catatan lain. Muat ulang halaman supaya nomor berikutnya dihitung dari data terbaru, lalu masukkan lagi.`,
        );
      }
    }
  };
  const normNumber = (v: unknown) => str(v).trim().toUpperCase();
  rejectNewDuplicates("patients", "No. RM", (r) => normNumber(r["noRM"]));
  // NIK dobel baru ditolak (akar klinis #13); kembar warisan yang
  // persis sama tidak mengunci, menambah/membuat kembar baru iya.
  rejectNewDuplicates("patients", "NIK", (r) => str(r["nik"]).replace(/[\s.]/g, ""));
  rejectNewDuplicates("invoices", "nomor tagihan", (r) => normNumber(r["invoiceNo"]));
  rejectNewDuplicates("queues", "nomor antrean", (r) =>
    str(r["date"]) && Number(r["number"]) ? `${str(r["date"])} #${Number(r["number"])}` : "",
  );
  // Persalinan dobel persis (ibu+tanggal+jam+kelamin+berat) dan
  // kunjungan nifas dobel (ibu+tanggal+tahap) yang baru dibuat.
  rejectNewDuplicates("deliveries", "catatan persalinan", (r) =>
    str(r["patientId"]) && str(r["date"]) && str(r["time"])
      ? `${str(r["patientId"])}|${str(r["date"])}|${str(r["time"])}|${str(r["babySex"])}|${str(r["bb"])}` : "",
  );
  rejectNewDuplicates("nifasRecords", "kunjungan nifas", (r) =>
    str(r["patientId"]) && str(r["date"]) && str(r["stage"])
      ? `${str(r["patientId"])}|${str(r["date"])}|${str(r["stage"])}` : "",
  );

  // Nomor urut tidak bisa digelembungkan lewat catatan karangan
  // (audit #7): nomor catatan baru/berubah paling tinggi nomor
  // terbesar yang sudah ada ditambah jumlah catatan baru simpan
  // ini (impor CSV banyak pasien tetap jalan) dan kelonggaran
  // koreksi manual yang wajar. Lompatan raksasa (mis. 999999)
  // ditolak. Berlaku dua peran.
  const capSequence = (
    key: string,
    label: string,
    seq: (r: AnyRecord) => number,
    counterBase: number,
  ) => {
    const before = byId(asArray(current[key]));
    const records = asArray(next[key]);
    const base = Math.max(
      counterBase,
      asArray(current[key]).reduce((m, r) => Math.max(m, seq(r)), 0),
    );
    const newCount = records.filter((r) => !before.has(str(r["id"]))).length;
    const allowance = base + newCount + 1000;
    for (const r of records) {
      const old = before.get(str(r["id"]));
      if (old && seq(old) === seq(r)) continue;
      if (seq(r) > allowance) {
        throw new Error(
          `Simpan ditolak: ${label} melompat terlalu jauh dari nomor terakhir. Muat ulang halaman supaya nomor berikutnya dihitung dari data terbaru, lalu masukkan lagi.`,
        );
      }
    }
  };
  const currentCounters = asRecord(current["counters"]);
  capSequence("patients", "No. RM", (r) => seqOf(r["noRM"], NO_RM_SEQ), Number(currentCounters["noRM"]) || 0);
  capSequence("invoices", "nomor tagihan", (r) => seqOf(r["invoiceNo"], INVOICE_SEQ), Number(currentCounters["invoice"]) || 0);
  {
    const beforeQueues = byId(asArray(current["queues"]));
    const nextQueues = asArray(next["queues"]);
    const queueCounters = asRecord(currentCounters["queueByDate"]);
    const dates = new Set(nextQueues.map((q) => str(q["date"])));
    for (const date of dates) {
      const beforeThatDay = asArray(current["queues"]).filter((q) => str(q["date"]) === date);
      const base = Math.max(
        Number(queueCounters[date]) || 0,
        beforeThatDay.reduce((m, q) => Math.max(m, Number(q["number"]) || 0), 0),
      );
      const newCount = nextQueues.filter(
        (q) => str(q["date"]) === date && !beforeQueues.has(str(q["id"])),
      ).length;
      const allowance = base + newCount + 1000;
      for (const q of nextQueues.filter((x) => str(x["date"]) === date)) {
        const old = beforeQueues.get(str(q["id"]));
        if (old && Number(old["number"]) === Number(q["number"]) && str(old["date"]) === date) continue;
        if ((Number(q["number"]) || 0) > allowance) {
          throw new Error(
            "Simpan ditolak: nomor antrean melompat terlalu jauh dari nomor terakhir. Muat ulang halaman supaya nomor berikutnya dihitung dari data terbaru, lalu masukkan lagi.",
          );
        }
      }
    }
  }

  // Identitas pasien yang baru atau berubah.
  const patientsBefore = byId(asArray(current["patients"]));
  for (const pat of asArray(next["patients"])) {
    const before = patientsBefore.get(str(pat["id"]));
    if (changed(before, pat, "name") && !str(pat["name"]).trim()) {
      throw new Error("Simpan ditolak: nama pasien wajib diisi.");
    }
    if (changed(before, pat, "noRM") && !str(pat["noRM"]).trim()) {
      throw new Error("Simpan ditolak: No. RM pasien wajib diisi.");
    }
    if (changed(before, pat, "nik")) {
      const nik = str(pat["nik"]).replace(/[\s.]/g, "");
      if (nik && !/^\d{16}$/.test(nik)) {
        throw new Error("Simpan ditolak: NIK harus persis 16 digit angka, atau dikosongkan.");
      }
    }
    if (changed(before, pat, "phone")) {
      const digits = str(pat["phone"]).replace(/[^0-9]/g, "");
      if (digits && !/^(08\d{7,11}|628\d{7,11})$/.test(digits)) {
        throw new Error("Simpan ditolak: nomor HP pasien tidak wajar (pakai 08xxxxxxxxxx).");
      }
    }
    if (changed(before, pat, "dob") && str(pat["dob"])) {
      const dob = str(pat["dob"]);
      // Tanggal kalender sungguhan (31 Feb ditolak) dan umur tidak
      // mustahil: lahir lebih dari 130 tahun lalu ditolak.
      const earliest = `${Number(today.slice(0, 4)) - 130}${today.slice(4)}`;
      if (!isValidDate(dob) || dob > today || dob < earliest) {
        throw new Error("Simpan ditolak: tanggal lahir pasien tidak sah, di masa depan, atau umurnya tidak masuk akal.");
      }
    }
    if (changed(before, pat, "sex") && str(pat["sex"])
      && !["L", "P"].includes(str(pat["sex"]))) {
      throw new Error("Simpan ditolak: jenis kelamin pasien harus L atau P.");
    }
    if (role === "asisten" && Boolean(pat["archived"]) !== Boolean(before?.["archived"])) {
      throw new Error("Akses ditolak: mengarsipkan atau mengaktifkan lagi pasien hanya untuk Bidan Pemilik.");
    }
  }

  // Antrean baru/berubah (100x antrean+jadwal 21 Des 2026): nomor
  // bulat mulai 1 unik per hari (kembar dijaga di atas), tanggal
  // sah, status salah satu dari empat status layar, pasien nyata.
  // Perpindahan antar empat status itu tetap bebas karena layar
  // memang menyediakan pilihan status untuk koreksi salah ketuk;
  // yang ditolak status karangan yang membuat antrean hilang dari
  // semua daftar dan display. Catatan lama tak berubah tidak
  // dikunci walau isinya warisan lama.
  const QUEUE_STATUSES = ["menunggu", "diperiksa", "selesai", "batal"];
  const patientIds = new Set(asArray(next["patients"]).map((p) => str(p["id"])));
  const queuesBefore = byId(asArray(current["queues"]));
  for (const q of asArray(next["queues"])) {
    const before = queuesBefore.get(str(q["id"]));
    if (changed(before, q, "room") && str(q["room"]) && !QUEUE_ROOMS.includes(str(q["room"]))) {
      throw new Error("Simpan ditolak: ruangan antrean harus salah satu pilihan ruangan layanan.");
    }
    if (!anyChanged(before, q, ["date", "number", "status", "patientId"])) continue;
    if (!isValidDate(str(q["date"]))) {
      throw new Error("Simpan ditolak: tanggal antrean wajib tanggal yang sah.");
    }
    if (!Number.isInteger(num(q["number"])) || num(q["number"]) < 1) {
      throw new Error("Simpan ditolak: nomor antrean wajib bilangan bulat mulai 1.");
    }
    if (!QUEUE_STATUSES.includes(str(q["status"]))) {
      throw new Error("Simpan ditolak: status antrean harus menunggu, diperiksa, selesai, atau batal.");
    }
    if (!patientIds.has(str(q["patientId"]))) {
      throw new Error("Simpan ditolak: antrean wajib menunjuk pasien yang ada. Muat ulang halaman lalu masukkan lagi.");
    }
  }

  // Jadwal kontrol/HPL catatan baru/berubah: tanggal sah, HPL
  // persis HPHT + 280 hari (rumus Naegele yang dipakai layar dan
  // kolomnya readonly), jadwal berikutnya tidak sebelum tanggal
  // kunjungan. Pengingat layar menyaring jendela -7..+7 hari dari
  // catatan terbaru tiap pasien; jadwal mustahil tidak boleh
  // masuk sejak simpan.
  const addDays = (iso: string, days: number) => {
    const d = new Date(`${iso}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + days);
    return d.toISOString().slice(0, 10);
  };
  const checkSchedule = (
    key: string, label: string, fields: string[],
  ) => {
    const beforeById = byId(asArray(current[key]));
    for (const r of asArray(next[key])) {
      const before = beforeById.get(str(r["id"]));
      if (!anyChanged(before, r, fields)) continue;
      for (const f of fields) {
        if (str(r[f]) && !isValidDate(str(r[f]))) {
          throw new Error(`Simpan ditolak: tanggal ${label} wajib tanggal yang sah atau dikosongkan.`);
        }
      }
      if (str(r["nextVisitDate"]) && str(r["date"])
        && str(r["nextVisitDate"]) < str(r["date"])) {
        throw new Error(`Simpan ditolak: jadwal kontrol berikutnya ${label} tidak boleh sebelum tanggal kunjungannya.`);
      }
    }
  };
  checkSchedule("ancRecords", "ANC", ["date", "hpht", "hpl", "nextVisitDate"]);
  checkSchedule("kbRecords", "KB", ["date", "nextVisitDate"]);
  checkSchedule("immunizations", "imunisasi", ["date", "nextVisitDate"]);
  {
    const ancBefore = byId(asArray(current["ancRecords"]));
    for (const r of asArray(next["ancRecords"])) {
      const before = ancBefore.get(str(r["id"]));
      if (!anyChanged(before, r, ["date", "hpht", "hpl"])) continue;
      if (str(r["hpht"]) && str(r["date"]) && str(r["hpht"]) > str(r["date"])) {
        throw new Error("Simpan ditolak: HPHT tidak boleh sesudah tanggal kunjungan ANC.");
      }
      if (str(r["hpht"]) && str(r["hpl"]) && str(r["hpl"]) !== addDays(str(r["hpht"]), 280)) {
        throw new Error("Simpan ditolak: HPL wajib HPHT ditambah 280 hari. Periksa HPHT-nya lalu simpan lagi.");
      }
    }
  }

  // Dosis imunisasi tidak dobel mustahil: pasien + tanggal +
  // nama vaksin yang sama hanya sekali, termasuk di dalam satu
  // catatan. Catatan lama yang sudah dobel tidak dikunci; yang
  // ditolak dosis dobel yang baru dibuat.
  {
    const doseKey = (patientId: string, date: string, name: string) =>
      `${patientId}|${date}|${normText(name)}`;
    const seen = new Set<string>();
    for (const r of asArray(current["immunizations"])) {
      for (const v of asArray(r["vaccines"])) {
        seen.add(doseKey(str(r["patientId"]), str(r["date"]), str(v["name"])));
      }
    }
    const beforeIds = new Set(asArray(current["immunizations"]).map((r) => str(r["id"])));
    for (const r of asArray(next["immunizations"])) {
      if (beforeIds.has(str(r["id"]))) continue;
      const vaccines = asArray(r["vaccines"]);
      if (!vaccines.length) {
        throw new Error("Simpan ditolak: catatan imunisasi wajib menyebut minimal satu vaksin.");
      }
      for (const v of vaccines) {
        const k = doseKey(str(r["patientId"]), str(r["date"]), str(v["name"]));
        if (seen.has(k)) {
          throw new Error(`Simpan ditolak: dosis ${str(v["name"])} untuk pasien ini pada tanggal yang sama sudah tercatat. Periksa riwayat imunisasinya supaya dosis tidak dobel.`);
        }
        seen.add(k);
      }
    }
  }

  // Persalinan/partograf + nifas/BBL catatan baru/berubah (100x
  // 21 Des 2026): hanya nilai mustahil yang ditolak, bukan
  // penilaian klinis. Catatan lama tak berubah tidak dikunci;
  // edit catatan saja (note) tetap jalan.
  {
    const daysBetween = (a: string, b: string) =>
      Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);
    const timeOk = (v: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(v);
    // Angka dari kolom layar: number JSON atau string angka;
    // kosong berarti tidak dicatat.
    const fieldNum = (v: unknown): number | null => {
      if (v === "" || v == null) return null;
      const n = typeof v === "number" ? v : Number(str(v).replace(",", "."));
      return Number.isFinite(n) ? n : NaN;
    };
    const range = (v: unknown, lo: number, hi: number, label: string, wajib = false) => {
      const n = fieldNum(v);
      if (n === null) {
        if (wajib) throw new Error(`Simpan ditolak: ${label} wajib diisi.`);
        return;
      }
      if (!(n >= lo && n <= hi)) {
        throw new Error(`Simpan ditolak: ${label} tidak masuk akal (${str(v)}). Periksa lagi lalu simpan.`);
      }
    };
    const checkTd = (v: unknown, label: string) => {
      if (!str(v).trim()) return;
      const m = str(v).trim().match(/^(\d{2,3})\s*\/\s*(\d{2,3})$/);
      const sys = m ? Number(m[1]) : 0, dia = m ? Number(m[2]) : 0;
      if (!m || !(sys >= 50 && sys <= 300 && dia >= 30 && dia <= 200 && sys > dia)) {
        throw new Error(`Simpan ditolak: tekanan darah ${label} tidak masuk akal (${str(v)}), misalnya 120/80.`);
      }
    };

    const deliveriesBefore = byId(asArray(current["deliveries"]));
    for (const r of asArray(next["deliveries"])) {
      const before = deliveriesBefore.get(str(r["id"]));
      if (!anyChanged(before, r, [
        "patientId", "date", "time", "deliveryType", "babySex",
        "bb", "pb", "apgar", "partograf",
      ])) continue;
      if (!patientIds.has(str(r["patientId"]))) {
        throw new Error("Simpan ditolak: persalinan wajib menunjuk ibu yang ada. Muat ulang halaman lalu masukkan lagi.");
      }
      if (!isValidDate(str(r["date"])) || str(r["date"]) > today) {
        throw new Error("Simpan ditolak: tanggal lahir wajib tanggal yang sah dan tidak di masa depan.");
      }
      if (!timeOk(str(r["time"]))) {
        throw new Error("Simpan ditolak: jam lahir wajib jam yang sah, misalnya 08:30.");
      }
      if (!["Spontan Normal (APN)", "Sungsang", "Rujuk"].includes(str(r["deliveryType"]))) {
        throw new Error("Simpan ditolak: jenis persalinan harus Spontan Normal (APN), Sungsang, atau Rujuk.");
      }
      if (!["L", "P"].includes(str(r["babySex"]))) {
        throw new Error("Simpan ditolak: jenis kelamin bayi harus L atau P.");
      }
      range(r["bb"], 300, 8000, "berat lahir bayi (gram)", true);
      range(r["pb"], 25, 65, "panjang badan bayi (cm)", true);
      const apgar = str(r["apgar"]).trim();
      if (apgar) {
        // Bentuk persis layar "8 / 9": negatif, desimal, atau teks
        // sampah di sekitar angka ditolak, bukan dibaca sebagian.
        const parts = apgar.split("/").map((p) => p.trim());
        if (parts.length > 3
          || parts.some((p) => !/^\d{1,2}$/.test(p) || Number(p) > 10)) {
          throw new Error("Simpan ditolak: skor APGAR tiap angka harus 0 sampai 10, misalnya 8 / 9.");
        }
      }
      // Usia kehamilan dari HPHT ANC terakhir sebelum lahir:
      // lahir sebelum 20 minggu dari HPHT tercatat itu mustahil
      // untuk catatan persalinan ini.
      const anc = asArray(next["ancRecords"])
        .filter((a) => str(a["patientId"]) === str(r["patientId"])
          && isValidDate(str(a["hpht"])) && str(a["hpht"]) <= str(r["date"]))
        .sort((a, b) => str(b["hpht"]).localeCompare(str(a["hpht"])))[0];
      if (anc && daysBetween(str(anc["hpht"]), str(r["date"])) < 140) {
        throw new Error("Simpan ditolak: tanggal lahir terlalu dekat dengan HPHT ANC tercatat (belum 20 minggu). Periksa HPHT atau tanggal lahirnya.");
      }
      const KALA = ["Kala I", "Kala II", "Kala III", "Kala IV"];
      let kalaIdx = -1, pembukaan = -1, lastMinutes = -1, wraps = 0;
      for (const row of asArray(r["partograf"])) {
        if (str(row["kala"])) {
          const idx = KALA.indexOf(str(row["kala"]));
          if (idx < 0) throw new Error("Simpan ditolak: keterangan kala partograf harus Kala I, II, III, atau IV.");
          if (idx < kalaIdx) throw new Error("Simpan ditolak: urutan kala partograf tidak boleh mundur.");
          kalaIdx = idx;
        }
        if (str(row["time"])) {
          if (!timeOk(str(row["time"]))) {
            throw new Error("Simpan ditolak: waktu observasi partograf wajib jam yang sah, misalnya 08:30.");
          }
          const [h, m] = str(row["time"]).split(":").map(Number);
          let minutes = (h ?? 0) * 60 + (m ?? 0) + wraps * 1440;
          if (minutes < lastMinutes) { wraps++; minutes += 1440; }
          if (wraps > 1 || minutes < lastMinutes) {
            throw new Error("Simpan ditolak: waktu observasi partograf tidak boleh mundur.");
          }
          lastMinutes = minutes;
        }
        range(row["djj"], 50, 240, "DJJ partograf (x/menit)");
        const pemb = fieldNum(row["pembukaan"]);
        if (pemb !== null) {
          if (!(pemb >= 0 && pemb <= 10)) {
            throw new Error("Simpan ditolak: pembukaan partograf harus 0 sampai 10 cm.");
          }
          if (pemb < pembukaan) {
            throw new Error("Simpan ditolak: pembukaan partograf tidak boleh mundur dari observasi sebelumnya.");
          }
          pembukaan = pemb;
        }
        checkTd(row["td"], "ibu di partograf");
      }
    }

    const STAGES = ["KF1", "KF2", "KF3", "KF4"];
    const stageForDiff = (diff: number) =>
      diff <= 2 ? "KF1" : diff <= 7 ? "KF2" : diff <= 28 ? "KF3" : "KF4";
    const nifasBefore = byId(asArray(current["nifasRecords"]));
    for (const r of asArray(next["nifasRecords"])) {
      const before = nifasBefore.get(str(r["id"]));
      if (!anyChanged(before, r, [
        "patientId", "date", "time", "stage", "td", "temp", "bbl",
        "nextVisitDate",
      ])) continue;
      // Jendela KF hanya diperiksa bila ibu/tanggal/tahap yang
      // berubah; edit suhu kunjungan lama tidak terkunci oleh
      // persalinan susulan yang dimasukkan belakangan.
      const identityChanged = anyChanged(before, r, ["patientId", "date", "stage"]);
      if (identityChanged && !patientIds.has(str(r["patientId"]))) {
        throw new Error("Simpan ditolak: kunjungan nifas wajib menunjuk ibu yang ada. Muat ulang halaman lalu masukkan lagi.");
      }
      if (identityChanged && (!isValidDate(str(r["date"])) || str(r["date"]) > today)) {
        throw new Error("Simpan ditolak: tanggal kunjungan nifas wajib tanggal yang sah dan tidak di masa depan.");
      }
      if (str(r["time"]) && !timeOk(str(r["time"]))) {
        throw new Error("Simpan ditolak: jam kunjungan nifas wajib jam yang sah, misalnya 09:00.");
      }
      if (identityChanged && !STAGES.includes(str(r["stage"]))) {
        throw new Error("Simpan ditolak: tahap kunjungan nifas harus KF1, KF2, KF3, atau KF4.");
      }
      if (str(r["nextVisitDate"])
        && (!isValidDate(str(r["nextVisitDate"])) || str(r["nextVisitDate"]) < str(r["date"]))) {
        throw new Error("Simpan ditolak: jadwal kontrol berikutnya tidak boleh sebelum tanggal kunjungan nifas.");
      }
      checkTd(r["td"], "ibu nifas");
      range(r["temp"], 30, 45, "suhu tubuh ibu nifas");
      const bbl = asRecord(r["bbl"]);
      range(bbl["bb"], 300, 12000, "berat badan bayi (gram)");
      range(bbl["pb"], 25, 70, "panjang badan bayi (cm)");
      range(bbl["temp"], 30, 42, "suhu tubuh bayi");
      // Jendela KF terhadap persalinan tercatat terakhir sebelum
      // kunjungan. Tanpa persalinan tercatat (lahir di tempat
      // lain) jendela tidak bisa diperiksa dan kunjungan tetap
      // boleh; kunjungan sebelum bayi lahir tercatat ditolak.
      const births = asArray(next["deliveries"])
        .filter((d) => str(d["patientId"]) === str(r["patientId"])
          && isValidDate(str(d["date"])));
      const prior = births
        .filter((d) => str(d["date"]) <= str(r["date"]))
        .sort((a, b) => str(b["date"]).localeCompare(str(a["date"])))[0];
      const priorDiff = prior ? daysBetween(str(prior["date"]), str(r["date"])) : -1;
      if (!identityChanged) {
        // identitas tak berubah: jendela tidak diperiksa ulang
      } else if (prior && priorDiff <= 180) {
        // Lewat 42 hari hanya KF4 susulan yang masuk akal; KF1 pada
        // hari ke-100 sesudah persalinan tercatat ditolak (akar
        // klinis #13). Persalinan tercatat jauh lebih lama dari itu
        // tidak mengunci kunjungan dari persalinan di tempat lain.
        if (str(r["stage"]) !== stageForDiff(priorDiff)) {
          throw new Error(`Simpan ditolak: kunjungan hari ke-${priorDiff} sesudah persalinan tercatat adalah ${stageForDiff(priorDiff)}, bukan ${str(r["stage"])}. Periksa tahap atau tanggalnya.`);
        }
      } else if (births.some((d) =>
        daysBetween(str(r["date"]), str(d["date"])) >= 1
        && daysBetween(str(r["date"]), str(d["date"])) <= 42)) {
        throw new Error("Simpan ditolak: kunjungan nifas tidak boleh sebelum tanggal persalinan tercatat. Periksa tanggalnya.");
      }
    }
  }

  enforceBpjsRules(current, next, today, role);
  enforceLetterRules(current, next, today);
  enforceImunStuntingRules(current, next, today);
  enforceAncRules(current, next, patientIds, today);
  enforceKbRules(current, next, patientIds, today);
  enforceLabUsgIvaRules(current, next, today);
  enforceSoapWellnessRules(current, next, today);
  enforceStockRules(current, next, role, today, Boolean(opts.restore));
  enforceInvoiceRules(current, next, role, today, Boolean(opts.restore));

  // Harga data induk yang berubah wajib angka sungguhan tak-negatif:
  // teks/NaN tidak lolos hanya karena perbandingan negatifnya false.
  const settings = asRecord(next["settings"]);
  for (const [key, priceKey, label] of [
    ["tariffs", "price", "tarif"],
    ["drugCatalog", "defaultPrice", "harga obat"],
  ] as const) {
    const before = byId(asArray(asRecord(current["settings"])[key]));
    for (const r of asArray(settings[key])) {
      if (changed(before.get(str(r["id"])), r, priceKey)
        && (!(num(r[priceKey]) >= 0) || num(r[priceKey]) > MAX_PRICE)) {
        throw new Error(`Simpan ditolak: ${label} wajib angka rupiah yang sah, tidak boleh negatif, dan tidak melewati batas wajar.`);
      }
    }
  }
  // Format nomor surat (Pengaturan khusus Bidan): wajib memuat
  // {urut} supaya nomor berikutnya tidak dobel, penanda hanya yang
  // dikenal layar.
  const letterFormat = str(settings["letterNumberFormat"]);
  if (letterFormat !== str(asRecord(current["settings"])["letterNumberFormat"]) && letterFormat) {
    const tokens = letterFormat.match(/\{[^}]*\}/g) ?? [];
    const known = ["{tahun}", "{bulan}", "{bulan-romawi}", "{urut}", "{jenis}"];
    if (letterFormat.length > 80 || !letterFormat.includes("{urut}")
      || tokens.some((t) => !known.includes(t))) {
      throw new Error("Simpan ditolak: format nomor surat wajib memuat {urut} dan hanya penanda {tahun} {bulan} {bulan-romawi} {urut} {jenis}.");
    }
  }
  const slots = Array.isArray(settings["bookingSlots"]) ? (settings["bookingSlots"] as unknown[]) : [];
  if (JSON.stringify(slots) !== JSON.stringify(asRecord(current["settings"])["bookingSlots"] ?? [])
    && slots.some((x) => !/^([01]\d|2[0-3]):[0-5]\d$/.test(str(x)))) {
    throw new Error("Simpan ditolak: slot jam booking harus jam 24 jam yang sah, misalnya 08:00.");
  }
}

/**
 * Booking untuk layar klinik yang sedang terbuka. Booking hidup di
 * luar state berversi, jadi layar bisa menanyakannya berkala tanpa
 * mengganggu simpan klinik; tanpa ini booking baru baru terlihat
 * sesudah halaman dimuat ulang.
 */
export async function getClinicBookings(kv: Kv, token: string): Promise<{ bookingsJson: string; pending: number }> {
  await ensureMigrated(kv);
  const role = await requireRole(kv, token);
  const bookings = await readJson<AnyRecord[]>(kv, KEYS.bookings, []);
  if (role === "asisten") {
    for (const b of bookings) b["servicePrice"] = null;
  }
  return {
    bookingsJson: JSON.stringify(bookings),
    pending: bookings.filter((b) => b["status"] === "menunggu").length,
  };
}

/**
 * Booking hanya lahir dari jalur publik (audit #7): simpan state
 * klinik tidak bisa menciptakan booking karangan, mengubah nama/
 * HP/tanggal/layanan/harganya, atau menghapusnya. Satu-satunya
 * perubahan yang diterima dari klinik adalah transisi status
 * menunggu -> dikonfirmasi/ditolak untuk booking yang dikenal
 * server; semua kolom lain dipertahankan dari server. Booking
 * publik yang masuk sesudah layar dibuka tetap hidup. Fungsi
 * murni atas potret daftar: hasil gabungan + transisi nyata
 * (untuk audit server, akar INTI #9) dihitung sebelum klaim.
 */
function mergeBookingList(
  remote: AnyRecord[],
  incoming: AnyRecord[],
): { merged: AnyRecord[]; transitions: { booking: AnyRecord; to: string }[] } {
  const incomingById = new Map(incoming.map((b) => [str(b["id"]), b]));
  const transitions: { booking: AnyRecord; to: string }[] = [];
  const merged = remote.map((b) => {
    const inc = incomingById.get(str(b["id"]));
    if (inc && b["status"] === "menunggu"
      && (inc["status"] === "dikonfirmasi" || inc["status"] === "ditolak")) {
      transitions.push({ booking: b, to: str(inc["status"]) });
      return { ...b, status: inc["status"] };
    }
    return b;
  });
  return { merged, transitions };
}

// Audit simpan ditulis server dari perubahan nyata (akar INTI #9).
// Entri klien hanya boleh menempel pada perubahan nyata modulnya
// (maksimal 5 per simpan, sebanyak catatan yang benar-benar
// berubah) dengan waktu/aktor diganti server; sisanya dibuang.
// Modul yang berubah tanpa entri klien yang sah tetap teraudit
// oleh entri server, termasuk ANC/persalinan/nifas/surat yang
// dulu tidak punya pasangan audit klien sama sekali. Transisi
// booking selalu diaudit server dari transisi nyatanya, jadi
// konfirmasi sah tidak hilang dan tolakan karangan tidak masuk.
const AUDIT_MODULE_OF: Record<string, string> = {
  patients: "Pasien", queues: "Antrean", queueDisplay: "Antrean",
  bpjsClaims: "Bridging BPJS", visits: "Workstation SOAP",
  ancRecords: "ANC", deliveries: "Persalinan", nifasRecords: "Nifas",
  kbRecords: "KB", immunizations: "Imunisasi", coldChainLogs: "Imunisasi",
  kipiRecords: "Imunisasi", stuntingRecords: "Imunisasi",
  kpspRecords: "Imunisasi", labRecords: "Lab PMB",
  usgRecords: "USG Kebidanan", ivaRecords: "IVA & SADANIS",
  sadanisRecords: "IVA & SADANIS", wellnessRecords: "Baby Spa & Home Care",
  pharmacyBatches: "Farmasi", ePrescriptions: "Farmasi",
  stockMovements: "Farmasi", stockOpnameLogs: "Farmasi",
  invoices: "Kasir", shiftClosings: "Kasir", letters: "Surat",
  settings: "Pengaturan",
};
const AUDIT_DIFF_KEYS: Record<string, string[]> = {
  "Antrean": ["queues", "queueDisplay"],
  "Baby Spa & Home Care": ["wellnessRecords"],
  "Bridging BPJS": ["bpjsClaims"],
  "Data Induk": ["settings"],
  "Farmasi": ["pharmacyBatches", "stockMovements", "stockOpnameLogs", "ePrescriptions"],
  "IVA & SADANIS": ["ivaRecords", "sadanisRecords"],
  "Imunisasi": ["immunizations", "kpspRecords", "coldChainLogs", "kipiRecords", "stuntingRecords"],
  "KB": ["kbRecords"],
  "Kasir": ["invoices", "shiftClosings", "queues"],
  "Lab PMB": ["labRecords"],
  "Pasien": ["patients"],
  "Pengaturan": ["settings"],
  "USG Kebidanan": ["usgRecords"],
  "Workstation SOAP": ["visits", "ePrescriptions"],
};
const MAX_CLIENT_AUDIT_PER_SAVE = 5;

interface DiffCount { added: number; changed: number; removed: number; labels: string[] }
function diffCount(current: AnyRecord, next: AnyRecord, key: string): DiffCount {
  if (key === "settings" || key === "queueDisplay") {
    const same = JSON.stringify(current[key] ?? null) === JSON.stringify(next[key] ?? null);
    return { added: 0, changed: same ? 0 : 1, removed: 0, labels: [] };
  }
  const before = byId(asArray(current[key]));
  const after = byId(asArray(next[key]));
  const out: DiffCount = { added: 0, changed: 0, removed: 0, labels: [] };
  const label = (r: AnyRecord) =>
    str(r["name"]) || str(r["noRM"]) || str(r["invoiceNo"]) || str(r["number"]) || str(r["id"]);
  for (const [id, rec] of after) {
    const old = before.get(id);
    if (!old) { out.added++; if (out.labels.length < 3) out.labels.push(label(rec)); }
    else if (JSON.stringify(old) !== JSON.stringify(rec)) {
      out.changed++; if (out.labels.length < 3) out.labels.push(label(rec));
    }
  }
  for (const [id, rec] of before) {
    if (!after.has(id)) { out.removed++; if (out.labels.length < 3) out.labels.push(label(rec)); }
  }
  // Catatan tanpa id: selisih jumlahnya tetap perubahan nyata.
  const noId = (list: AnyRecord[]) => list.filter((r) => !str(r["id"])).length;
  const delta = noId(asArray(next[key])) - noId(asArray(current[key]));
  if (delta > 0) out.added += delta;
  if (delta < 0) out.removed -= delta;
  return out;
}

function buildSaveAudit(
  current: AnyRecord,
  state: AnyRecord,
  clientEntries: AnyRecord[],
  role: Role,
  knownIds: Set<string>,
  transitions: { booking: AnyRecord; to: string }[],
): AnyRecord[] {
  const diffs = new Map<string, DiffCount>();
  for (const k of [...ARRAY_KEYS, "settings", "queueDisplay"] as string[]) {
    diffs.set(k, diffCount(current, state, k));
  }
  const totalOf = (d: DiffCount) => d.added + d.changed + d.removed;
  const budget = new Map<string, number>();
  for (const [moduleName, keys] of Object.entries(AUDIT_DIFF_KEYS)) {
    budget.set(moduleName, keys.reduce((sum, k) => sum + totalOf(diffs.get(k)!), 0));
  }
  const actor = role === "bidan" ? "Bidan" : "Asisten";
  const stamp = (e: AnyRecord): AnyRecord => ({
    ...e, actorRole: role, actor, receivedAt: new Date().toISOString(),
  });
  const entries: AnyRecord[] = [];
  // Ringkasan klien adalah klaim pelaku; ia tidak pernah menekan
  // entri server modul yang berubah. Server selalu menulis
  // entrinya sendiri dari perubahan nyata di bawah.
  let clientAccepted = 0;
  for (const e of clientEntries) {
    if (clientAccepted >= MAX_CLIENT_AUDIT_PER_SAVE) break;
    if (knownIds.has(str(e["id"]))) continue;
    const pair = `${str(e["module"])}|${str(e["action"])}`;
    if (pair === "Pengaturan|Ekspor Cadangan") {
      if (role !== "bidan") continue;
    } else if (str(e["module"]) === "Booking Online") {
      continue; // transisi booking diaudit server di bawah
    } else if ((budget.get(str(e["module"])) ?? 0) <= 0) {
      continue;
    }
    const clean = sanitizeClientAuditEntry(e, role, false);
    if (!clean) continue;
    if (pair !== "Pengaturan|Ekspor Cadangan") {
      budget.set(str(e["module"]), (budget.get(str(e["module"])) ?? 0) - 1);
    }
    entries.push(clean);
    clientAccepted++;
  }
  // Entri khusus yang wajib ada walau klien tidak mengirimnya:
  // selisih opname dan pelayanan KB WHO MEC kategori 3.
  {
    const beforeLogIds = new Set(asArray(current["stockOpnameLogs"]).map((l) => str(l["id"])));
    const newLogs = asArray(state["stockOpnameLogs"]).filter((l) => !beforeLogIds.has(str(l["id"])));
    if (newLogs.length) {
      const summary = newLogs.slice(0, 8).map((l) =>
        `${str(l["itemName"])} [${str(l["batchNumber"])}] ${num(l["systemQty"])} menjadi ${num(l["physicalQty"])} (${num(l["diff"]) > 0 ? "+" : ""}${num(l["diff"])})`,
      ).join("; ");
      entries.push(stamp(serverAuditEntry("Farmasi", "Stock Opname", `${newLogs.length} batch disesuaikan: ${summary}`)));
    }
    const beforeKbIds = new Set(asArray(current["kbRecords"]).map((r) => str(r["id"])));
    const newMec3 = asArray(state["kbRecords"]).filter((r) =>
      !beforeKbIds.has(str(r["id"])) && num(r["mecCategory"]) === 3
      && KB_GIVING.includes(str(r["actionType"])));
    if (newMec3.length) {
      const names = new Map(asArray(state["patients"]).map((p) => [str(p["id"]), str(p["name"])]));
      const summary = newMec3.slice(0, 8).map((r) =>
        `${names.get(str(r["patientId"])) ?? "Akseptor"}, ${str(r["method"])}, ${str(r["actionType"])}. Alasan: ${str(r["mecOverrideReason"])}`,
      ).join("; ");
      entries.push(stamp(serverAuditEntry("KB", "WHO MEC Kategori 3 Dilayani", summary)));
    }
  }
  // Entri server per modul yang berubah dan belum terwakili.
  const byModule = new Map<string, DiffCount>();
  for (const [key, moduleName] of Object.entries(AUDIT_MODULE_OF)) {
    const d = diffs.get(key)!;
    if (!totalOf(d)) continue;
    const agg = byModule.get(moduleName) ?? { added: 0, changed: 0, removed: 0, labels: [] };
    agg.added += d.added; agg.changed += d.changed; agg.removed += d.removed;
    for (const l of d.labels) if (agg.labels.length < 3) agg.labels.push(l);
    byModule.set(moduleName, agg);
  }
  for (const [moduleName, agg] of byModule) {
    const action = agg.added && !agg.changed && !agg.removed ? "Tambah"
      : agg.removed && !agg.added && !agg.changed ? "Hapus" : "Ubah";
    const parts = [
      agg.added ? `${agg.added} catatan ditambah` : "",
      agg.changed ? `${agg.changed} catatan diubah` : "",
      agg.removed ? `${agg.removed} catatan dihapus` : "",
    ].filter(Boolean).join(", ");
    const summary = agg.labels.length ? `${parts}: ${agg.labels.join(", ")}` : parts;
    entries.push(stamp(serverAuditEntry(moduleName, action, summary.slice(0, 500))));
  }
  // Transisi booking nyata, satu entri per arah keputusan.
  for (const to of ["dikonfirmasi", "ditolak"] as const) {
    const group = transitions.filter((t) => t.to === to);
    if (!group.length) continue;
    const names = group.slice(0, 8).map((t) =>
      `${str(t.booking["name"])} (${str(t.booking["date"])})`).join("; ");
    entries.push(stamp(serverAuditEntry(
      "Booking Online",
      to === "dikonfirmasi" ? "Konfirmasi" : "Tolak",
      `${group.length} booking ${to}: ${names}`.slice(0, 500),
    )));
  }
  return entries;
}

/**
 * Simpan state satu pintu atomik (akar INTI #1): state, versi,
 * bookings, audit, waktu ubah, sesi, dan auth (generasi PIN)
 * diklaim dalam satu batch bersyarat atas potret yang dibaca.
 * Syarat gagal = tidak ada kunci berubah. Bila yang berubah hanya
 * bookings/audit/sesi (booking publik masuk, login lain), simpan
 * menghitung ulang gabungan dari potret segar dan mencoba lagi;
 * bila state/versi berubah, simpan ditolak konflik 409. Generasi
 * sesi diperiksa pada potret auth yang diklaim (#2).
 */
export async function saveAppState(
  kv: Kv,
  token: string,
  stateJson: string,
  baseVersion: number,
  baseHash?: string,
): Promise<{ version: number; updatedAt: number; settingsRejected: boolean; stateHash: string }> {
  await ensureMigrated(kv);
  const { role, gen } = await requireSessionGen(kv, token);
  const tokenHash = await sha256Hex(token);
  if (stateJson.length > MAX_STATE_CHARS) {
    throw new Error("Data terlalu besar untuk disimpan sekaligus. Hubungi pengelola sebelum melanjutkan.");
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(stateJson);
  } catch {
    throw new Error("State aplikasi tidak valid (bukan JSON).");
  }
  const { state, bookings, auditLogs } = validateState(parsed);

  const versionRaw = await kv.read(KEYS.stateVersion);
  const version = Number(versionRaw || 0) || 0;
  const snap = await readStateSnapshot(kv, { forWrite: true });
  const stateRaw = snap.raw;
  if (baseVersion !== version) {
    throw new ConflictError();
  }
  if (baseHash !== undefined && baseHash !== (await sha256Hex(stateRaw))) {
    throw new ConflictError();
  }

  const current = snap.state;
  let settingsRejected = false;
  if (role === "asisten") {
    settingsRejected = enforceAssistantRules(current, state).settingsRejected;
  }
  // Secret legacy yang belum bisa dimigrasi (kunci enkripsi belum
  // dipasang) dipertahankan di tempat lamanya melewati simpan,
  // bukan hilang diam-diam dan bukan disalin plaintext ke kunci
  // baru (akar klinis #18). Begitu kunci ada, ensureMigrated
  // memindahkannya terenkripsi dan menghapusnya dari state.
  const legacySecret = str(asRecord(asRecord(current["settings"])["satusehat"])["clientSecret"]);
  if (legacySecret && (kv.secretKey ?? "").trim().length < 32
    && !(await kv.read(KEYS.secret))) {
    const settings = asRecord(state["settings"]);
    const satusehat = asRecord(settings["satusehat"]);
    satusehat["clientSecret"] = legacySecret;
    settings["satusehat"] = satusehat;
    state["settings"] = settings;
  }
  enforceClinicalRules(current, state, role);
  deriveCounters(current, state);
  sanitizeQueueDisplay(state);
  // Bentuk simpan dipilih dari ukuran: satu baris bila muat aman,
  // terpecah manifest+potongan+aset bila tidak (akar D1 #7).
  const plan = await planStateWrites(kv, snap, state);
  const nextRaw = plan.nextRaw;

  const nextPublicMeta = JSON.stringify(pickPublicMeta(state));
  const nextPublicDisplay = JSON.stringify(buildPublicDisplay(state, todayMakassar()));
  for (let attempt = 0; attempt < 30; attempt++) {
    const [bookingsRaw, auditRaw, sessionsRaw, authRaw, updatedRaw, publicMetaRaw, publicDisplayRaw] = await Promise.all([
      kv.read(KEYS.bookings), kv.read(KEYS.audit), kv.read(KEYS.sessions),
      kv.read(KEYS.auth), kv.read(KEYS.stateUpdated), kv.read(KEYS.publicMeta),
      kv.read(KEYS.publicDisplay),
    ]);
    assertGen(parseAuthRaw(authRaw), role, gen);
    if (!parseSessions(sessionsRaw).some((s) => constantTimeEqual(s.tokenHash, tokenHash))) {
      throw new Error("Sesi tidak berlaku atau sudah kedaluwarsa. Masuk lagi dengan PIN Anda.");
    }
    const { merged, transitions } = mergeBookingList(parseJsonArray(bookingsRaw), bookings);
    const existingAudit = parseJsonArray(auditRaw);
    const knownIds = new Set(existingAudit.map((e) => str(e["id"])).filter(Boolean));
    const newAudit = buildSaveAudit(current, state, auditLogs, role, knownIds, transitions)
      .filter((e) => !knownIds.has(str(e["id"])));
    const now = Date.now();
    const claimed = await claimAll(kv, [
      ...plan.writes,
      { key: KEYS.stateVersion, expected: versionRaw, value: String(version + 1) },
      { key: KEYS.bookings, expected: bookingsRaw, value: bookingsJson(merged) },
      { key: KEYS.audit, expected: auditRaw, value: auditJson([...newAudit, ...existingAudit]) },
      { key: KEYS.stateUpdated, expected: updatedRaw, value: String(now) },
      { key: KEYS.publicMeta, expected: publicMetaRaw, value: nextPublicMeta },
      { key: KEYS.publicDisplay, expected: publicDisplayRaw, value: nextPublicDisplay },
      { key: KEYS.sessions, expected: sessionsRaw, value: sessionsRaw },
      { key: KEYS.auth, expected: authRaw, value: authRaw },
    ]);
    if (claimed) {
      return {
        version: version + 1,
        updatedAt: now,
        settingsRejected,
        stateHash: await sha256Hex(nextRaw),
      };
    }
    // Kalah klaim: state/versi berubah = konflik sungguhan;
    // selain itu potret segar di putaran berikut yang menentukan.
    const [stateNow, versionNow] = await Promise.all([
      kv.read(KEYS.state), kv.read(KEYS.stateVersion),
    ]);
    if (stateNow !== stateRaw || versionNow !== versionRaw) throw new ConflictError();
    await new Promise((r) => setTimeout(r, Math.random() * 4));
  }
  throw new ConflictError();
}

/**
 * Reset seluruh data: hanya Bidan. Satu klaim atomik atas semua
 * kunci yang disentuh (akar INTI #1): simpan Asisten bersamaan
 * entah menang dulu lalu ikut ter-reset, atau kalah klaim dan
 * tidak meninggalkan pasien suntik sesudah reset. PIN tetap,
 * secret SATUSEHAT ikut terhapus, semua sesi dicabut termasuk
 * sesi Bidan yang mereset. Audit tidak ikut hilang.
 */
export async function resetData(kv: Kv, token: string): Promise<{ version: number }> {
  await ensureMigrated(kv);
  await requireBidan(kv, token, "mereset seluruh data");
  const { gen } = await requireSessionGen(kv, token);
  const tokenHash = await sha256Hex(token);
  for (let attempt = 0; attempt < 30; attempt++) {
    const snap = await readStateSnapshot(kv, { forWrite: true });
    const raws = await Promise.all([
      kv.read(KEYS.stateVersion), kv.read(KEYS.bookings),
      kv.read(KEYS.audit), kv.read(KEYS.sessions), kv.read(KEYS.auth),
      kv.read(KEYS.secret), kv.read(KEYS.secretSandbox), kv.read(KEYS.secretProduction),
      kv.read(KEYS.satusehatQueue),
      kv.read(KEYS.satusehatConfig), kv.read(KEYS.stateUpdated),
      kv.read(KEYS.publicMeta), kv.read(KEYS.publicDisplay),
    ]);
    const [versionRaw, bookingsRaw, auditRaw, sessionsRaw, authRaw,
      secretRaw, secretSandboxRaw, secretProductionRaw,
      queueRaw, configRaw, updatedRaw, publicMetaRaw, publicDisplayRaw] = raws as string[];
    const stateRaw = snap.raw;
    assertGen(parseAuthRaw(authRaw), "bidan", gen);
    if (!parseSessions(sessionsRaw).some((s) => constantTimeEqual(s.tokenHash, tokenHash))) {
      throw new Error("Sesi tidak berlaku atau sudah kedaluwarsa. Masuk lagi dengan PIN Anda.");
    }
    const version = (Number(versionRaw || 0) || 0) + 1;
    const entry = {
      ...serverAuditEntry("Pengaturan", "Reset Data", "Seluruh data klinik direset Bidan; PIN tetap, secret SATUSEHAT terhapus, semua sesi dicabut"),
      actorRole: "bidan", actor: "Bidan", receivedAt: new Date().toISOString(),
    };
    // Potongan + aset gambar ikut dikosongkan dalam klaim yang
    // sama: reset bersih, tidak ada sisa yang bisa bangkit.
    const clearWrites: ClaimWrite[] = [];
    snap.chunkValues.forEach((v, i) => {
      if (v) clearWrites.push({ key: stateChunkKey(i), expected: v, value: "" });
    });
    for (const k of IMAGE_KEYS) {
      if (snap.assetValues[k]) {
        clearWrites.push({ key: ASSET_KEY_OF[k], expected: snap.assetValues[k]!, value: "" });
      }
    }
    // Generasi PIN ikut naik: finalisasi kirim SATUSEHAT yang
    // sedang berjalan terikat generasi ini dan tidak bisa
    // menulis antrean/audit ke data sesudah reset.
    const authNext = parseAuthRaw(authRaw);
    authNext.gen = {
      bidan: (Number(authNext.gen?.bidan) || 0) + 1,
      asisten: (Number(authNext.gen?.asisten) || 0) + 1,
    };
    const claimed = await claimAll(kv, [
      { key: KEYS.state, expected: stateRaw, value: "" },
      ...clearWrites,
      { key: KEYS.stateVersion, expected: versionRaw, value: String(version) },
      { key: KEYS.bookings, expected: bookingsRaw, value: "[]" },
      { key: KEYS.audit, expected: auditRaw, value: auditJson([entry, ...parseJsonArray(auditRaw)]) },
      { key: KEYS.secret, expected: secretRaw, value: "" },
      { key: KEYS.secretSandbox, expected: secretSandboxRaw, value: "" },
      { key: KEYS.secretProduction, expected: secretProductionRaw, value: "" },
      { key: KEYS.satusehatQueue, expected: queueRaw, value: "[]" },
      { key: KEYS.satusehatConfig, expected: configRaw, value: "" },
      { key: KEYS.stateUpdated, expected: updatedRaw, value: String(Date.now()) },
      { key: KEYS.publicMeta, expected: publicMetaRaw, value: "" },
      { key: KEYS.publicDisplay, expected: publicDisplayRaw, value: "" },
      { key: KEYS.sessions, expected: sessionsRaw, value: "[]" },
      { key: KEYS.auth, expected: authRaw, value: JSON.stringify(pickAuth(authNext)) },
    ]);
    if (claimed) return { version };
    await new Promise((r) => setTimeout(r, Math.random() * 4));
  }
  throw new Error("Permintaan sedang ramai. Coba lagi sebentar.");
}

/** Booking cadangan wajib berbentuk booking publik yang sah. */
function sanitizeRestoreBookings(bookings: AnyRecord[]): AnyRecord[] {
  const seen = new Set<string>();
  return bookings.map((b) => {
    const id = str(b["id"]);
    const name = str(b["name"]).trim();
    const phone = str(b["phone"]).trim();
    const digits = phone.replace(/[^0-9]/g, "");
    const status = str(b["status"]);
    const price = b["servicePrice"] === undefined || b["servicePrice"] === null
      ? 0 : num(b["servicePrice"]);
    if (!id || seen.has(id) || name.length < 2 || name.length > 100
      || !/^(08\d{7,11}|628\d{7,11})$/.test(digits)
      || !isValidDate(str(b["date"]))
      || !["menunggu", "dikonfirmasi", "ditolak"].includes(status)
      || !(price >= 0)) {
      throw new Error("Struktur cadangan tidak sesuai: ada booking yang tidak sah.");
    }
    seen.add(id);
    return {
      id, name, phone,
      serviceName: str(b["serviceName"]).slice(0, 200),
      serviceCategory: str(b["serviceCategory"]).slice(0, 100),
      servicePrice: price,
      date: str(b["date"]),
      time: /^([01]\d|2[0-3]):[0-5]\d$/.test(str(b["time"])) ? str(b["time"]) : "",
      note: str(b["note"]).slice(0, 300),
      status,
      createdAt: !Number.isNaN(Date.parse(str(b["createdAt"])))
        ? str(b["createdAt"]) : new Date().toISOString(),
    };
  });
}

/**
 * Pulihkan cadangan: hanya Bidan, lewat validasi klinis yang sama
 * seperti simpan (akar INTI #3). Catatan cadangan yang persis sama
 * dengan data sekarang tidak dinilai ulang; catatan baru/berubah
 * dinilai keadaan akhirnya, dan invarian mutlak (NIK/No. RM
 * dobel, nama/No. RM kosong, tagihan negatif) berlaku untuk
 * seluruh cadangan. Booking/audit cadangan wajib berbentuk sah
 * dan tidak bertanggal masa depan. Satu klaim atomik atas state,
 * versi, bookings, audit, sesi, dan auth: booking publik yang
 * masuk sesudah titik baca membuat klaim gagal lalu pulihkan
 * membaca ulang dan mempertahankannya, bukan menghilangkannya.
 * Hash PIN dan secret di cadangan dibuang; PIN sekarang tetap.
 */
export async function restoreState(
  kv: Kv,
  token: string,
  stateJson: string,
): Promise<{ version: number; patients: number }> {
  await ensureMigrated(kv);
  await requireBidan(kv, token, "memulihkan cadangan");
  const { gen } = await requireSessionGen(kv, token);
  const tokenHash = await sha256Hex(token);
  if (stateJson.length > MAX_STATE_CHARS) {
    throw new Error("Berkas cadangan terlalu besar.");
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(stateJson);
  } catch {
    throw new Error("Berkas JSON tidak valid.");
  }
  const root = asRecord(parsed);
  const candidate = root["data"] && typeof root["data"] === "object" ? root["data"] : parsed;
  const cand = asRecord(candidate);
  if (!cand["settings"] || !Array.isArray(cand["patients"])) {
    throw new Error("Struktur cadangan tidak sesuai format TPMB Pribadi.");
  }
  const backupBookings = sanitizeRestoreBookings(validateState(candidate).bookings);
  const backupAuditRaw = validateState(candidate).auditLogs;

  for (let attempt = 0; attempt < 30; attempt++) {
    const { state } = validateState(candidate);
    for (const k of ARRAY_KEYS) {
      const seen = new Set<string>();
      for (const r of asArray(state[k])) {
        const id = str(r["id"]);
        if (!id || seen.has(id)) {
          throw new Error("Struktur cadangan tidak sesuai: ada catatan tanpa penanda atau berpenanda sama.");
        }
        seen.add(id);
      }
    }
    // Invarian mutlak seluruh cadangan, termasuk catatan yang
    // sama dengan data sekarang.
    const nikSeen = new Set<string>();
    const rmSeen = new Set<string>();
    for (const pat of asArray(state["patients"])) {
      if (!str(pat["name"]).trim() || !str(pat["noRM"]).trim()) {
        throw new Error("Struktur cadangan tidak sesuai: ada pasien tanpa nama atau No. RM.");
      }
      const nik = str(pat["nik"]).replace(/[\s.]/g, "");
      if (nik) {
        if (!/^\d{16}$/.test(nik) || nikSeen.has(nik)) {
          throw new Error("Struktur cadangan tidak sesuai: NIK pasien tidak sah atau dobel.");
        }
        nikSeen.add(nik);
      }
      const rm = str(pat["noRM"]).trim().toUpperCase();
      if (rmSeen.has(rm)) {
        throw new Error("Struktur cadangan tidak sesuai: No. RM pasien dobel.");
      }
      rmSeen.add(rm);
    }
    for (const inv of asArray(state["invoices"])) {
      if ((inv["total"] !== undefined
          && (!(num(inv["total"]) >= 0) || num(inv["total"]) > MAX_TOTAL))
        || (inv["paidAmount"] !== undefined
          && (!(num(inv["paidAmount"]) >= 0) || num(inv["paidAmount"]) > MAX_TOTAL))
        || asArray(inv["items"]).some((it) =>
          (it["qty"] !== undefined && (!(num(it["qty"]) >= 1) || num(it["qty"]) > MAX_QTY))
          || (it["price"] !== undefined
            && (!(num(it["price"]) >= 0) || num(it["price"]) > MAX_PRICE)))) {
        throw new Error("Struktur cadangan tidak sesuai: ada tagihan bernilai negatif atau melewati batas wajar.");
      }
    }

    const snap = await readStateSnapshot(kv, { forWrite: true });
    const [versionRaw, bookingsRaw, auditRaw, sessionsRaw, authRaw, updatedRaw, publicMetaRaw, publicDisplayRaw] =
      await Promise.all([
        kv.read(KEYS.stateVersion), kv.read(KEYS.bookings),
        kv.read(KEYS.audit), kv.read(KEYS.sessions), kv.read(KEYS.auth),
        kv.read(KEYS.stateUpdated), kv.read(KEYS.publicMeta),
        kv.read(KEYS.publicDisplay),
      ]);
    assertGen(parseAuthRaw(authRaw), "bidan", gen);
    if (!parseSessions(sessionsRaw).some((s) => constantTimeEqual(s.tokenHash, tokenHash))) {
      throw new Error("Sesi tidak berlaku atau sudah kedaluwarsa. Masuk lagi dengan PIN Anda.");
    }
    const current = snap.state;
    // Garis dasar validasi: hanya catatan yang persis sama dengan
    // data sekarang; sisanya dinilai sebagai catatan baru/berubah.
    const baseline: AnyRecord = {
      settings: JSON.stringify(asRecord(current["settings"])) === JSON.stringify(asRecord(state["settings"]))
        ? current["settings"] : {},
      counters: current["counters"] ?? {},
    };
    for (const k of ARRAY_KEYS) {
      const currentById = byId(asArray(current[k]));
      baseline[k] = asArray(state[k]).filter((r) => {
        const old = currentById.get(str(r["id"]));
        return old && JSON.stringify(old) === JSON.stringify(r);
      });
    }
    enforceClinicalRules(baseline, state, "bidan", { restore: true });
    deriveCounters(current, state, { cappedNextCounter: true });
    sanitizeQueueDisplay(state);

    const currentBookings = parseJsonArray(bookingsRaw);
    const backupIds = new Set(backupBookings.map((b) => str(b["id"])));
    const preserved = currentBookings.filter(
      (b) => b["status"] === "menunggu" && !backupIds.has(str(b["id"])),
    );
    const existingAudit = parseJsonArray(auditRaw);
    const knownIds = new Set(existingAudit.map((e) => str(e["id"])).filter(Boolean));
    const today = todayMakassar();
    const seenAuditIds = new Set<string>();
    const restoredAudit = backupAuditRaw
      .map((e) => sanitizeClientAuditEntry(e, "bidan", true))
      .filter((e): e is AnyRecord => {
        if (e === null || knownIds.has(str(e["id"]))
          || seenAuditIds.has(str(e["id"]))
          || str(e["date"]) > today
          || Date.parse(str(e["timestamp"])) > Date.now() + 5 * 60_000) return false;
        seenAuditIds.add(str(e["id"]));
        return true;
      })
      .slice(0, 5000);
    const restoredBookings = [...preserved, ...backupBookings];
    if (restoredBookings.filter((b) => b["status"] === "menunggu").length > MAX_PENDING_BOOKINGS
      || byteLen(bookingsJson(restoredBookings)) > MAX_ROW_BYTES) {
      throw new Error("Cadangan ditolak: booking yang menunggu terlalu banyak untuk disimpan aman. Selesaikan atau tolak sebagian booking menunggu dulu, lalu pulihkan lagi.");
    }
    const entry = {
      ...serverAuditEntry("Pengaturan", "Pulihkan Cadangan", `Data dipulihkan (${asArray(state["patients"]).length} pasien); PIN saat ini tetap berlaku`),
      actorRole: "bidan", actor: "Bidan", receivedAt: new Date().toISOString(),
    };
    const version = (Number(versionRaw || 0) || 0) + 1;
    const plan = await planStateWrites(kv, snap, state);
    const claimed = await claimAll(kv, [
      ...plan.writes,
      { key: KEYS.stateVersion, expected: versionRaw, value: String(version) },
      { key: KEYS.bookings, expected: bookingsRaw, value: bookingsJson(restoredBookings) },
      { key: KEYS.audit, expected: auditRaw, value: auditJson([entry, ...restoredAudit, ...existingAudit]) },
      { key: KEYS.stateUpdated, expected: updatedRaw, value: String(Date.now()) },
      { key: KEYS.publicMeta, expected: publicMetaRaw, value: JSON.stringify(pickPublicMeta(state)) },
      { key: KEYS.publicDisplay, expected: publicDisplayRaw, value: JSON.stringify(buildPublicDisplay(state, todayMakassar())) },
      { key: KEYS.sessions, expected: sessionsRaw, value: sessionsRaw },
      { key: KEYS.auth, expected: authRaw, value: authRaw },
    ]);
    if (claimed) return { version, patients: asArray(state["patients"]).length };
    await new Promise((r) => setTimeout(r, Math.random() * 4));
  }
  throw new Error("Permintaan sedang ramai. Coba lagi sebentar.");
}


// ------------------------------------------------- enkripsi secret SATUSEHAT
// Tahap 2 audit Cloudflare: secret SATUSEHAT tidak plaintext di D1.
// AES-GCM, kunci diturunkan SHA-256 dari Workers Secret
// SATUSEHAT_SECRET_KEY (di luar D1). Format: enc:v1:<iv b64>:<ct b64>.
// Dekripsi hanya saat kirim (accessToken) dan penyapuan pesan galat.
const SECRET_ENC_PREFIX = "enc:v1:";
function b64encode(bytes: Uint8Array): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}
function b64decode(text: string): Uint8Array {
  const bin = atob(text);
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}
async function secretCryptoKey(kv: Kv): Promise<CryptoKey> {
  const material = (kv.secretKey ?? "").trim();
  if (material.length < 32) {
    throw new Error("Pengaman secret SATUSEHAT belum siap, jadi secret baru belum bisa disimpan. Hubungi pengelola aplikasi; secret tidak disimpan apa adanya.");
  }
  const digest = await crypto.subtle.digest("SHA-256", enc.encode(material));
  return crypto.subtle.importKey("raw", digest, "AES-GCM", false, ["encrypt", "decrypt"]);
}
export async function encryptSatusehatSecret(kv: Kv, plain: string): Promise<string> {
  const key = await secretCryptoKey(kv);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, enc.encode(plain));
  return `${SECRET_ENC_PREFIX}${b64encode(iv)}:${b64encode(new Uint8Array(ct))}`;
}
export function secretKeyForEnv(env?: "sandbox" | "production"): string {
  if (env === "sandbox") return KEYS.secretSandbox;
  if (env === "production") return KEYS.secretProduction;
  return KEYS.secret;
}

export async function hasSatusehatSecret(
  kv: Kv,
  env?: "sandbox" | "production",
): Promise<boolean> {
  if (env === "sandbox" || env === "production") {
    const other: "sandbox" | "production" = env === "sandbox" ? "production" : "sandbox";
    const [cur, oth, legacy] = await Promise.all([
      kv.read(secretKeyForEnv(env)),
      kv.read(secretKeyForEnv(other)),
      kv.read(KEYS.secret),
    ]);
    if (cur) return true;
    if (oth) return false;
    return Boolean(legacy);
  }
  const [leg, sb, pr] = await Promise.all([
    kv.read(KEYS.secret),
    kv.read(KEYS.secretSandbox),
    kv.read(KEYS.secretProduction),
  ]);
  return Boolean(leg || sb || pr);
}

/** Baca secret terdekripsi. Plaintext lama dimigrasi terenkripsi
 *  hanya bila kunci tersedia (fail-closed tanpa kunci); kunci salah = galat jelas. */
export async function readSatusehatSecret(
  kv: Kv,
  env?: "sandbox" | "production",
): Promise<string> {
  let targetKey: string = KEYS.secret;
  let stored = "";
  if (env === "sandbox" || env === "production") {
    const other: "sandbox" | "production" = env === "sandbox" ? "production" : "sandbox";
    const envKey = secretKeyForEnv(env);
    const [cur, oth, legacy] = await Promise.all([
      kv.read(envKey),
      kv.read(secretKeyForEnv(other)),
      kv.read(KEYS.secret),
    ]);
    if (cur) {
      targetKey = envKey;
      stored = cur;
    } else if (oth) {
      return "";
    } else if (legacy) {
      targetKey = KEYS.secret;
      stored = legacy;
    } else {
      return "";
    }
  } else {
    stored = await kv.read(KEYS.secret);
    if (!stored) return "";
  }
  if (!stored.startsWith(SECRET_ENC_PREFIX)) {
    // Blokir pemakaian plaintext tanpa kunci enkripsi yang siap.
    await secretCryptoKey(kv);
    const encrypted = await encryptSatusehatSecret(kv, stored);
    if (kv.writeIfUnchanged) {
      await kv.writeIfUnchanged(targetKey, stored, encrypted);
    } else {
      await kv.write(targetKey, encrypted);
    }
    return stored;
  }
  const key = await secretCryptoKey(kv);
  const [, , ivB64, ctB64] = stored.split(":");
  try {
    const pt = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: b64decode(ivB64 ?? "") }, key, b64decode(ctB64 ?? ""),
    );
    return new TextDecoder().decode(pt);
  } catch {
    throw new Error("Pengaman secret SATUSEHAT tidak cocok dengan secret tersimpan, jadi secret tidak bisa dibaca dan tidak dikirim. Hubungi pengelola aplikasi.");
  }
}

export async function setSatusehatSecret(
  kv: Kv,
  token: string,
  secret: string,
  env?: "sandbox" | "production",
): Promise<{ secretSet: boolean; masked: string }> {
  await ensureMigrated(kv);
  await requireBidan(kv, token, "mengubah client secret SATUSEHAT");
  const { gen } = await requireSessionGen(kv, token);
  const clean = secret.trim();
  if (clean.length > 1024) {
    throw new Error("Client secret terlalu panjang. Periksa lagi salinannya dari Kemenkes, lalu simpan ulang.");
  }
  const targetKey = secretKeyForEnv(env);
  const envSuffix = env ? ` (${env})` : "";
  // Fail-closed: tanpa kunci enkripsi, secret baru ditolak. Hapus
  // (kosong) selalu boleh. Klaim secret+audit dengan generasi sesi
  // diperiksa di potret yang diklaim (akar INTI #2).
  const stored = clean ? await encryptSatusehatSecret(kv, clean) : "";
  for (let attempt = 0; attempt < 30; attempt++) {
    const [secretRaw, auditRaw, authRaw] = await Promise.all([
      kv.read(targetKey), kv.read(KEYS.audit), kv.read(KEYS.auth),
    ]);
    assertGen(parseAuthRaw(authRaw), "bidan", gen);
    const entry = {
      ...serverAuditEntry(
        "Bridging",
        clean ? "Simpan Secret SATUSEHAT" : "Hapus Secret SATUSEHAT",
        clean ? `Client secret diperbarui${envSuffix}` : `Client secret dihapus${envSuffix}`,
      ),
      actorRole: "bidan", actor: "Bidan", receivedAt: new Date().toISOString(),
    };
    const claimed = await claimAll(kv, [
      { key: targetKey, expected: secretRaw, value: stored },
      { key: KEYS.audit, expected: auditRaw, value: auditJson([entry, ...parseJsonArray(auditRaw)]) },
      { key: KEYS.auth, expected: authRaw, value: authRaw },
    ]);
    if (claimed) break;
    if (attempt === 29) throw new Error("Permintaan sedang ramai. Coba lagi sebentar.");
  }
  return {
    secretSet: Boolean(clean),
    masked: clean ? "••••••••••••" : "",
  };
}

// ------------------------------------------------------- publik: booking

function todayMakassar(): string {
  // Praktiknya di WITA; tanggal "hari ini" untuk validasi booking tidak
  // boleh mengikuti zona server.
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Makassar" }).format(new Date());
}
function publicSettings(state: AnyRecord): AnyRecord {
  return asRecord(state["settings"]);
}

export async function getPublicBooking(kv: Kv, date: string) {
  await ensureMigrated(kv);
  const meta = await loadPublicMeta(kv);
  const today = todayMakassar();
  const wanted = isValidDate(date) ? date : today;
  return {
    today,
    date: wanted,
    practiceName: meta.practiceName || "TPMB Mandiri",
    bidanName: meta.bidanName,
    sipb: meta.sipb,
    address: cleanPracticeAddress(meta.address),
    schedule: meta.schedule,
    phone: meta.phone,
  };
}

export interface BookingInput {
  name: string;
  phone: string;
  date: string;
  // Jam tidak dipilih pasien (keputusan pemilik 21 Des 2026): bidan
  // menghubungi nomor HP pasien untuk mengatur jamnya.
  time?: string;
  note: string;
  website: string; // perangkap spam: manusia tidak melihat kolom ini
}

export async function submitPublicBooking(kv: Kv, input: BookingInput, ip = "") {
  await ensureMigrated(kv);
  if (input.website.trim()) {
    throw new Error("Permintaan tidak bisa diproses.");
  }
  const name = input.name.trim();
  const phone = input.phone.trim();
  const digits = phone.replace(/[^0-9]/g, "");
  if (name.length < 2 || name.length > 100) throw new Error("Nama lengkap wajib diisi (2-100 karakter).");
  if (!/^(08\d{7,11}|628\d{7,11})$/.test(digits)) {
    throw new Error("Nomor HP/WhatsApp tidak valid. Gunakan format 08xxxxxxxxxx.");
  }
  const today = todayMakassar();
  if (!isValidDate(input.date) || input.date < today) {
    throw new Error("Tanggal kunjungan tidak valid atau sudah lewat.");
  }
  // Satu nomor satu kuota (akar klinis #14): 08xx dan 628xx adalah
  // nomor yang sama, jadi anti-spam menghitung bentuk kanonisnya.
  const canonPhone = digits.startsWith("62") ? `0${digits.slice(2)}` : digits;
  const maxDate = new Date(`${today}T00:00:00Z`);
  maxDate.setUTCDate(maxDate.getUTCDate() + 90);
  if (input.date > maxDate.toISOString().slice(0, 10)) {
    throw new Error("Booking hanya dibuka sampai 90 hari ke depan.");
  }

  const meta = await loadPublicMeta(kv);
  // Booking publik hanya halaman daftar (keputusan pemilik 20 Des 2026):
  // pasien tidak memilih layanan dan tidak melihat biaya. Layanan dan
  // tarif ditentukan bidan di dalam aplikasi saat konfirmasi/periksa,
  // jadi tidak ada layanan/biaya karangan yang tersimpan dari publik.

  // Batas anti-spam diklaim atomik di catatan kiriman (audit
  // pra-deploy #7): kiriman bersamaan nomor berbeda tidak bisa
  // sama-sama lolos batas keseluruhan, karena yang kalah klaim
  // membaca ulang catatan yang sudah memuat kiriman pemenang.
  const now = Date.now();
  const claimId = randomHex(8);
  const ipHash = (await sha256Hex(normalizeIpBucket(ip || "tanpa-ip"))).slice(0, 16);
  await mutateKey(kv, KEYS.bookingLog, (raw) => {
    let log: { at: number; phone: string; ipHash?: string; id?: string }[] = [];
    try { log = JSON.parse(raw || "[]"); } catch { log = []; }
    log = (Array.isArray(log) ? log : [])
      .filter((x) => x && now - x.at < 24 * 60 * 60 * 1000);
    const lastHour = log.filter((x) => now - x.at < 60 * 60 * 1000);
    const canonOf = (p: string) => {
      const d = String(p || "").replace(/[^0-9]/g, "");
      return d.startsWith("62") ? `0${d.slice(2)}` : d;
    };
    if (lastHour.filter((x) => canonOf(x.phone) === canonPhone).length >= 3) {
      throw new Error("Nomor ini sudah mengirim beberapa booking dalam sejam terakhir. Tunggu sebentar atau hubungi praktik lewat WhatsApp.");
    }
    if (lastHour.filter((x) => x.ipHash === ipHash).length >= 5) {
      throw new Error("Terlalu banyak booking dari jaringan ini dalam sejam terakhir. Tunggu sebentar atau hubungi praktik lewat WhatsApp.");
    }
    if (lastHour.length >= 30) {
      throw new Error("Booking sedang sangat ramai. Coba lagi beberapa menit lagi.");
    }
    log.push({ at: now, phone: canonPhone, ipHash, id: claimId });
    return { next: JSON.stringify(log), result: null };
  });
  const releaseClaim = async () => {
    await mutateKey(kv, KEYS.bookingLog, (raw) => {
      let log: { id?: string }[] = [];
      try { log = JSON.parse(raw || "[]"); } catch { log = []; }
      const kept = (Array.isArray(log) ? log : []).filter((x) => x.id !== claimId);
      return { next: JSON.stringify(kept), result: null };
    }).catch(() => undefined);
  };

  const booking: AnyRecord = {
    id: `bkg_${randomHex(8)}`,
    name,
    phone,
    serviceName: "",
    serviceCategory: "",
    servicePrice: 0,
    date: input.date,
    time: "",
    note: input.note.trim().slice(0, 300),
    status: "menunggu",
    createdAt: new Date().toISOString(),
  };
  // Tulis booking bersyarat (anti hilang saat kiriman bersamaan):
  // hanya bila daftar belum berubah sejak dibaca, yang kalah membaca
  // ulang lalu menulis lagi, jadi tidak ada booking hilang diam-diam.
  let claimed = false;
  for (let attempt = 0; attempt < 10 && !claimed; attempt++) {
    const bookingsRaw = await kv.read(KEYS.bookings);
    let bookings: AnyRecord[] = [];
    try { bookings = asArray(JSON.parse(bookingsRaw || "[]")); } catch { bookings = []; }
    const pendingForPhone = bookings.filter((b) => {
      const d = str(b["phone"]).replace(/[^0-9]/g, "");
      const canon = d.startsWith("62") ? `0${d.slice(2)}` : d;
      if (canon !== canonPhone || b["status"] !== "menunggu" || str(b["date"]) < today) return false;
      const createdMs = Date.parse(str(b["createdAt"]));
      if (Number.isFinite(createdMs) && now - createdMs > 7 * 24 * 60 * 60 * 1000) return false;
      return true;
    });
    if (pendingForPhone.length >= 3) {
      await releaseClaim();
      throw new Error("Nomor ini masih punya 3 booking yang menunggu konfirmasi. Tunggu konfirmasi bidan dulu.");
    }
    if (bookings.filter((b) => b["status"] === "menunggu").length >= MAX_PENDING_BOOKINGS) {
      await releaseClaim();
      throw new Error("Antrean booking sedang penuh. Hubungi praktik lewat WhatsApp untuk dibantu mendaftar.");
    }
    bookings.unshift(booking);
    // Retensi booking: yang menunggu tidak pernah dipangkas;
    // riwayat lain disimpan 5.000 terbaru.
    const next = bookingsJson([...bookings]
      .sort((a, b) => str(b["createdAt"]).localeCompare(str(a["createdAt"]))));
    if (byteLen(next) > MAX_ROW_BYTES) {
      await releaseClaim();
      throw new Error("Antrean booking sedang penuh. Hubungi praktik lewat WhatsApp untuk dibantu mendaftar.");
    }
    claimed = kv.writeIfUnchanged
      ? await kv.writeIfUnchanged(KEYS.bookings, bookingsRaw, next)
      : (await kv.write(KEYS.bookings, next), true);
  }
  if (!claimed) {
    await releaseClaim();
    throw new Error("Booking sedang ramai. Coba kirim lagi sebentar.");
  }
  await appendAudit(
    kv,
    [serverAuditEntry("Booking Online", "Permintaan Baru", `${name} (${phone}) pada ${input.date}`)],
    "publik",
  );
  return {
    name,
    date: input.date,
    practicePhone: meta.phone,
    practiceName: meta.practiceName || "TPMB Mandiri",
  };
}

// ------------------------------------------------------- publik: display

function initials(name: string): string {
  // Hanya huruf pertama tiap kata: nama karangan berisi nomor HP/
  // diagnosis tidak bisa menyelundupkan angka/teks ke display.
  const letters = name.trim().split(/\s+/)
    .map((p) => p.match(/[A-Za-z]/)?.[0]?.toUpperCase() ?? "")
    .filter(Boolean);
  if (!letters.length) return "P.";
  return letters.slice(0, 3).map((c) => `${c}.`).join(" ");
}

/**
 * Layar ruang tunggu hanya menerima nomor antrean, inisial, ruangan, dan
 * status. Nama lengkap, layanan, dan data klinik lain tidak keluar server.
 */
export async function getPublicDisplay(kv: Kv, date: string) {
  await ensureMigrated(kv);
  void date; // display hanya hari ini, tanggal kiriman diabaikan
  const today = todayMakassar();
  const raw = await kv.read(KEYS.publicDisplay);
  if (raw) {
    try {
      const cached = asRecord(JSON.parse(raw));
      if (str(cached["date"]) === today && Array.isArray(cached["waiting"])
        && Array.isArray(cached["history"])) return cached;
    } catch { /* proyeksi rusak: bangun ulang dari state */ }
  }
  // Kosong / ganti hari / rusak: fallback state lalu perbarui bersyarat.
  const state = await loadState(kv, { assets: [] });
  const display = buildPublicDisplay(state, today);
  const serialized = JSON.stringify(display);
  if (kv.writeIfUnchanged) {
    await kv.writeIfUnchanged(KEYS.publicDisplay, raw, serialized).catch(() => false);
  } else {
    await kv.write(KEYS.publicDisplay, serialized).catch(() => undefined);
  }
  return display;
}

function buildPublicDisplay(state: AnyRecord, today: string) {
  const settings = publicSettings(state);
  const disp = asRecord(state["queueDisplay"]);
  const curRaw = asRecord(disp["currentCall"]);
  const patients = new Map(asArray(state["patients"]).map((p) => [str(p["id"]), p]));
  const queuesById = new Map(asArray(state["queues"]).map((q) => [str(q["id"]), q]));
  // Panggilan diturunkan dari antrean nyata (audit #7): nomor,
  // ruangan, dan inisial diambil dari catatan antrean/pasien,
  // bukan dari queueDisplay kiriman, dan rujukan ke antrean yang
  // tidak ada tidak ditampilkan sama sekali.
  const call = (c: AnyRecord) => {
    const q = queuesById.get(str(c["queueId"]));
    if (!q || str(q["date"]) !== today) return null;
    return {
      number: Number(q["number"] || 0) || 0,
      initials: initials(str(patients.get(str(q["patientId"]))?.["name"])),
      room: safeRoom(q["room"]),
      calledAt: /^\d{2}:\d{2}$/.test(str(c["calledAt"])) ? str(c["calledAt"]) : "",
      calledTimestamp: Number(c["calledTimestamp"] || 0) || 0,
      queueId: str(q["id"]),
    };
  };
  const currentCall = call(curRaw);
  // Nomor yang sedang dipanggil tidak boleh muncul lagi di daftar
  // menunggu (duplikasi yang membingungkan pasien di ruang tunggu).
  const waitingAll = asArray(state["queues"]).filter(
    (q) => q["date"] === today && q["status"] === "menunggu"
      && !(currentCall && (str(q["id"]) === currentCall.queueId
        || (currentCall.queueId === "" && Number(q["number"] || 0) === currentCall.number))),
  );
  return {
    practiceName: str(settings["practiceName"]) || "TPMB Mandiri",
    bidanName: str(settings["bidanName"]),
    address: cleanPracticeAddress(settings["address"]),
    schedule: str(settings["schedule"]),
    date: today,
    currentCall,
    waiting: [...waitingAll]
      .sort((a, b) => (Number(a["number"]) || 0) - (Number(b["number"]) || 0))
      .slice(0, 8)
      .map((q) => ({
        number: Number(q["number"] || 0) || 0,
        initials: initials(str(patients.get(str(q["patientId"]))?.["name"])),
        room: safeRoom(q["room"]),
        status: str(q["status"]),
      })),
    waitingCount: waitingAll.length,
    history: asArray(disp["history"]).map(call).filter((h) => h !== null).slice(0, 5),
  };
}


// Jembatan sempit untuk mesin SATUSEHAT server. Modul itu tidak menerima
// token mentah dari tempat lain dan tidak meniru aturan sesi: ia memakai
// pemeriksaan Bidan, pembacaan state, dan audit append-only yang sama.
export async function requireBidanSession(kv: Kv, token: string, what: string): Promise<Role> {
  await ensureMigrated(kv);
  return requireBidan(kv, token, what);
}
/** Sesi Bidan + generasi PIN + potret auth persis yang membuktikan
 *  generasi itu. Mutasi SATUSEHAT mengikat penulisannya ke potret
 *  ini (claimWrites dengan KEYS.auth sebagai penjaga), jadi sesi
 *  yang dicabut ganti PIN di tengah jalan tidak bisa menimpa
 *  konfigurasi/antrean. */
export async function requireBidanSessionGen(
  kv: Kv, token: string, what: string,
): Promise<{ gen: number; authRaw: string }> {
  await ensureMigrated(kv);
  await requireBidan(kv, token, what);
  const { gen } = await requireSessionGen(kv, token);
  const authRaw = await kv.read(KEYS.auth);
  assertGen(parseAuthRaw(authRaw), "bidan", gen);
  return { gen, authRaw };
}
/** Generasi Bidan pada potret auth ini wajib masih gen sesi. */
export function assertBidanAuthGen(authRaw: string, gen: number): void {
  assertGen(parseAuthRaw(authRaw), "bidan", gen);
}
export async function loadClinicState(kv: Kv): Promise<AnyRecord> {
  await ensureMigrated(kv);
  return loadState(kv, { assets: [] });
}
export async function appendServerAudit(
  kv: Kv,
  moduleName: string,
  action: string,
  summary: string,
): Promise<void> {
  await appendAudit(kv, [serverAuditEntry(moduleName, action, summary)], "bidan");
}
/** Klaim bersyarat banyak kunci untuk mesin SATUSEHAT (finalisasi
 *  kirim terikat generasi auth). Semantik sama claimAll. */
export async function claimWrites(
  kv: Kv,
  writes: { key: string; expected: string; value: string }[],
): Promise<boolean> {
  return claimAll(kv, writes);
}
/**
 * Audit server yang hanya tertulis bila kunci penjaga masih persis
 * expected pada klaim yang sama (generasi auth saat kirim mulai).
 * Reset/ganti PIN di tengah kirim mengubah penjaga, audit kirim
 * tidak masuk ke data baru. false = penjaga sudah berubah.
 */
export async function appendServerAuditGuarded(
  kv: Kv,
  moduleName: string,
  action: string,
  summary: string,
  guards: { key: string; expected: string }[],
): Promise<boolean> {
  const entry = {
    ...serverAuditEntry(moduleName, action, summary),
    actorRole: "bidan", actor: "Bidan", receivedAt: new Date().toISOString(),
  };
  for (let attempt = 0; attempt < 30; attempt++) {
    const auditRaw = await kv.read(KEYS.audit);
    const claimed = await claimAll(kv, [
      { key: KEYS.audit, expected: auditRaw, value: auditJson([entry, ...parseJsonArray(auditRaw)]) },
      ...guards.map((g) => ({ key: g.key, expected: g.expected, value: g.expected })),
    ]);
    if (claimed) return true;
    for (const g of guards) {
      if ((await kv.read(g.key)) !== g.expected) return false;
    }
    await new Promise((r) => setTimeout(r, Math.random() * 4));
  }
  return false;
}
export type ClinicRecord = AnyRecord;
