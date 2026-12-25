// Kesiapan bridging SATUSEHAT yang benar-benar opsional (20 Des 2026).
//
// Keputusan pemilik adalah kredensial belakangan. Karena itu modul ini tidak
// pernah menjadi syarat pencatatan harian: kunjungan tanpa ICD-10 tetap
// tersimpan di menu klinis, lalu baru di sini Bidan melihat kekurangan,
// melengkapinya, dan secara sadar memasukkannya ke antrean. Tanpa
// kredensial lengkap antreannya berhenti jujur pada "menunggu kredensial"
// dan tidak ada satu pun permintaan jaringan. Pengiriman sungguhan juga
// tidak punya jadwal atau pemicu diam-diam; hanya tombol kirim Bidan yang
// bisa menjalankannya.
//
// Acuan resmi yang dibaca sebelum modul ini dibangun:
// - Condition: satu payload hanya satu ICD-10, subject dan encounter wajib
//   https://satusehat.kemkes.go.id/platform/docs/id/fhir/resources/condition/
// - ANC dan INC: Encounter, Observation, Condition, Procedure, farmasi,
//   organisasi, lokasi, dan IHS praktisi sebagai prasyarat
//   https://satusehat.kemkes.go.id/platform/docs/id/interoperability/anc/
//   https://satusehat.kemkes.go.id/platform/docs/id/interoperability/inc/
// - Terminologi ANC per trimester
//   https://satusehat.kemkes.go.id/platform/docs/id/terminology/lampiran-terminologi/anc/
// - OAuth2 client_credentials serta endpoint Sandbox/Production
//   https://satusehat.kemkes.go.id/platform/docs/id/api-catalogue/authentication/
//   https://satusehat.kemkes.go.id/platform/docs/id/postman-workshop/endpoint-information/
//
// Batasnya juga perlu terang. Uji lokal membuktikan struktur FHIR dan
// perilaku antrean terhadap server tiruan, bukan penerimaan Kemenkes.
// Terminologi tindakan, obat, dan vaksin TPMB saat ini masih berupa nama
// klinis yang dicatat bidan, bukan kode KFA/SNOMED karangan. Pemetaan itu,
// registrasi Location, pencarian IHS sungguhan, serta episode kehamilan dan
// registrasi bayi baru lahir wajib divalidasi di Sandbox ketika kredensial
// resmi tersedia. Data bayi sengaja tidak dicampur ke Encounter ibu.

import * as sec from "./security";
import type { ClinicRecord, Kv } from "./security";

export type SatusehatEnvironment = "sandbox" | "production";
export type SatusehatService = "soap" | "anc" | "persalinan" | "nifas" | "kb" | "imunisasi";
export type SatusehatStatus =
  | "not_ready"
  | "ready"
  | "waiting_credentials"
  | "queued"
  | "sent"
  | "failed"
  // Isi kunjungan berubah sesudah terkirim (atau terkirim sebagian)
  // di lingkungan yang sedang dibuka: perlu antre + kirim ulang.
  | "changed";

export interface IcdDiagnosis {
  code: string;
  name: string;
  primary: boolean;
}
export interface SatusehatConfig {
  environment: SatusehatEnvironment;
  organizationId: string;
  clientId: string;
  practitionerIhs: string;
  locationId: string;
  secretSet: boolean;
  secretMasked: string;
  credentialsComplete: boolean;
  missing: string[];
}
export interface QueueHistory {
  at: string;
  status: string;
  message: string;
}
export interface SatusehatItem {
  key: string;
  service: SatusehatService;
  serviceLabel: string;
  recordId: string;
  date: string;
  time: string;
  patientName: string;
  noRM: string;
  icd10: IcdDiagnosis[];
  issues: string[];
  notes: string[];
  status: SatusehatStatus;
  attempts: number;
  lastError: string;
  queuedAt: string;
  updatedAt: string;
  environment: string;
  resourceIds: Record<string, string>;
  history: QueueHistory[];
  // Klaim kirim atomik lintas isolate (audit Cloudflare #5): terisi
  // selama satu pengiriman berjalan, dikosongkan saat selesai/gagal.
  // Klaim basi >10 menit boleh diambil alih (proses mati di tengah).
  sendingAt?: string;
  // Status ini khusus lingkungan pada `environment` (konfigurasi yang
  // sedang dibuka). Terkirim di Sandbox tidak pernah tampil terkirim
  // di Production; `changed` true bila isi berubah sesudah terkirim.
  changed: boolean;
}

interface EnvStoredConfig {
  organizationId?: string;
  clientId?: string;
  practitionerIhs?: string;
  locationId?: string;
}
interface StoredConfig {
  environment?: string;
  organizationId?: string;
  clientId?: string;
  practitionerIhs?: string;
  locationId?: string;
  envs?: Partial<Record<SatusehatEnvironment, EnvStoredConfig>>;
}
type EnvState = "draft" | "waiting_credentials" | "queued" | "sent" | "failed";
/** Keadaan kirim satu kunjungan di SATU lingkungan. Sandbox dan
 *  Production tidak pernah berbagi status, Encounter, antrean, klaim,
 *  atau sidik isi (temuan 5 audit pra-deploy). */
interface EnvQueueEntry {
  state: EnvState;
  attempts: number;
  lastError: string;
  queuedAt: string;
  updatedAt: string;
  resourceIds: Record<string, string>;
  history: QueueHistory[];
  sendingAt?: string;
  // Sidik isi persis yang diterima lingkungan ini; beda dengan isi
  // sekarang = berubah sesudah terkirim. attemptFingerprint = sidik
  // percobaan yang sedang/terakhir berjalan (terkirim sebagian).
  sentFingerprint?: string;
  attemptFingerprint?: string;
  // Antre kirim-ulang atas isi yang berubah; dibersihkan saat klaim
  // kirim ulang berjalan atau dikeluarkan dari antrean.
  resendPending?: boolean;
}
interface QueueEntry {
  key: string;
  service: SatusehatService;
  recordId: string;
  // Cermin slice lingkungan terakhir disentuh, hanya untuk pembaca
  // lama. Sumber kebenaran adalah `envs`; jangan putuskan status
  // dari cermin ini.
  state: EnvState;
  timeOverride?: string;
  icd10Override?: IcdDiagnosis[];
  attempts: number;
  lastError: string;
  queuedAt: string;
  updatedAt: string;
  environment: string;
  resourceIds: Record<string, string>;
  history: QueueHistory[];
  sendingAt?: string;
  envs?: Partial<Record<SatusehatEnvironment, EnvQueueEntry>>;
  // Entri lama tanpa lingkungan yang jelas: ID-nya tidak dipercaya
  // untuk lingkungan mana pun, disimpan di sini agar tidak hilang
  // diam-diam saat slice lingkungan pertama ditulis.
  legacyUnknown?: { state: string; resourceIds: Record<string, string> };
}
interface Candidate {
  service: SatusehatService;
  record: ClinicRecord;
  patient: ClinicRecord | undefined;
  date: string;
  time: string;
  icd10: IcdDiagnosis[];
  issues: string[];
  notes: string[];
  entry: QueueEntry | undefined;
  // Diisi hanya bila ada sidik terkirim/percobaan yang perlu
  // dibandingkan; menghitung payload semua kunjungan itu boros.
  fingerprint?: string;
}

export const ENDPOINTS: Record<SatusehatEnvironment, { oauth: string; fhir: string }> = {
  sandbox: {
    oauth: "https://api-satusehat-stg.dto.kemkes.go.id/oauth2/v1",
    fhir: "https://api-satusehat-stg.dto.kemkes.go.id/fhir-r4/v1",
  },
  production: {
    oauth: "https://api-satusehat.kemkes.go.id/oauth2/v1",
    fhir: "https://api-satusehat.kemkes.go.id/fhir-r4/v1",
  },
};

const SERVICE_LABELS: Record<SatusehatService, string> = {
  soap: "Workstation SOAP",
  anc: "ANC",
  persalinan: "Persalinan",
  nifas: "Nifas",
  kb: "KB",
  imunisasi: "Imunisasi",
};
const SERVICE_ARRAYS: Record<SatusehatService, string> = {
  soap: "visits",
  anc: "ancRecords",
  persalinan: "deliveries",
  nifas: "nifasRecords",
  kb: "kbRecords",
  imunisasi: "immunizations",
};

function rec(v: unknown): ClinicRecord {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as ClinicRecord) : {};
}
function list(v: unknown): ClinicRecord[] {
  return Array.isArray(v) ? v.filter((x) => x && typeof x === "object" && !Array.isArray(x)) as ClinicRecord[] : [];
}
function s(v: unknown): string {
  return typeof v === "string" ? v : v === null || v === undefined ? "" : String(v);
}
function num(v: unknown): number | null {
  if (v === "" || v === null || v === undefined) return null;
  const n = Number(String(v).replace(",", "."));
  return Number.isFinite(n) ? n : null;
}
/** Sapu NIK/token/secret dari teks diagnostik Kemenkes sebelum
 *  masuk lastError/history/audit. Detail galat server bisa
 *  memantulkan kiriman; yang disimpan hanya bentuk tersamarnya. */
function scrubDiagnostics(text: string, secrets: string[] = []): string {
  let out = text;
  for (const secret of secrets) {
    if (secret) out = out.split(secret).join("••••");
  }
  return out
    .replace(/\b\d{16}\b/g, "••••")
    .replace(/(Bearer\s+)[A-Za-z0-9._~+/=-]+/gi, "$1••••")
    .replace(/((?:access_token|client_secret)["']?\s*[:=]\s*["']?)[^"'\s,;}]+/gi, "$1••••");
}
async function readJson<T>(kv: Kv, key: string, fallback: T): Promise<T> {
  const raw = await kv.read(key);
  if (!raw) return fallback;
  try { return JSON.parse(raw) as T; } catch { return fallback; }
}
function nowIso(): string { return new Date().toISOString(); }
function keyFor(service: SatusehatService, recordId: string): string { return `${service}:${recordId}`; }
function envLabel(env: SatusehatEnvironment): string { return env === "sandbox" ? "Sandbox" : "Production"; }
function otherEnv(env: SatusehatEnvironment): SatusehatEnvironment {
  return env === "sandbox" ? "production" : "sandbox";
}

function blankSlice(): EnvQueueEntry {
  return {
    state: "draft", attempts: 0, lastError: "", queuedAt: "",
    updatedAt: nowIso(), resourceIds: {}, history: [],
  };
}
function cleanSlice(raw: unknown): EnvQueueEntry {
  const r = rec(raw);
  const state = s(r["state"]);
  const slice: EnvQueueEntry = {
    state: (["draft", "waiting_credentials", "queued", "sent", "failed"].includes(state)
      ? state : "draft") as EnvState,
    attempts: Math.max(0, Math.floor(num(r["attempts"]) ?? 0)),
    lastError: scrubDiagnostics(s(r["lastError"])),
    queuedAt: s(r["queuedAt"]),
    updatedAt: s(r["updatedAt"]),
    resourceIds: Object.fromEntries(
      Object.entries(rec(r["resourceIds"])).filter(([, v]) => typeof v === "string" && v),
    ) as Record<string, string>,
    history: list(r["history"]).slice(0, 30).map((h) => ({
      at: s(h["at"]), status: s(h["status"]), message: scrubDiagnostics(s(h["message"])),
    })),
  };
  if (s(r["sendingAt"])) slice.sendingAt = s(r["sendingAt"]);
  if (s(r["sentFingerprint"])) slice.sentFingerprint = s(r["sentFingerprint"]);
  if (s(r["attemptFingerprint"])) slice.attemptFingerprint = s(r["attemptFingerprint"]);
  if (r["resendPending"] === true) slice.resendPending = true;
  return slice;
}
/** Normalisasi antrean tersimpan, termasuk migrasi bentuk lama.
 *  Entri lama hanya dipercaya untuk lingkungan yang tertulis di
 *  dalamnya; tanpa lingkungan jelas status/ID-nya tidak dipakai
 *  lingkungan mana pun (itulah pencemaran Sandbox-Production). */
function normalizeEntries(raw: unknown): QueueEntry[] {
  const byKey = new Map<string, QueueEntry>();
  for (const item of list(raw)) {
    const service = s(item["service"]) as SatusehatService;
    const recordId = s(item["recordId"]);
    if (!Object.hasOwn(SERVICE_ARRAYS, service) || !recordId) continue;
    const key = keyFor(service, recordId);
    const envs: Partial<Record<SatusehatEnvironment, EnvQueueEntry>> = {};
    const rawEnvs = rec(item["envs"]);
    for (const env of ["sandbox", "production"] as const) {
      if (rawEnvs[env]) envs[env] = cleanSlice(rawEnvs[env]);
    }
    let legacyUnknown: QueueEntry["legacyUnknown"];
    const legacy = rec(item["legacyUnknown"]);
    if (Object.keys(rec(legacy["resourceIds"])).length) {
      legacyUnknown = {
        state: s(legacy["state"]),
        resourceIds: cleanSlice(legacy).resourceIds,
      };
    }
    if (!Object.keys(envs).length) {
      const legacyEnv = s(item["environment"]);
      if (legacyEnv === "sandbox" || legacyEnv === "production") {
        envs[legacyEnv] = cleanSlice(item);
      } else if (Object.keys(rec(item["resourceIds"])).length || s(item["state"]) === "sent") {
        legacyUnknown = {
          state: s(item["state"]),
          resourceIds: cleanSlice(item).resourceIds,
        };
      }
    }
    const entry: QueueEntry = {
      key, service, recordId,
      state: "draft", attempts: 0, lastError: "", queuedAt: "",
      updatedAt: s(item["updatedAt"]), environment: s(item["environment"]),
      resourceIds: {}, history: [], envs,
      ...(legacyUnknown ? { legacyUnknown } : {}),
    };
    if (s(item["timeOverride"])) entry.timeOverride = s(item["timeOverride"]);
    if (Array.isArray(item["icd10Override"])) {
      entry.icd10Override = normalizeIcd(item["icd10Override"]);
    }
    const prev = byKey.get(key);
    if (!prev) { byKey.set(key, entry); continue; }
    // Duplikat kunci dari penulisan lama: gabung slice per
    // lingkungan (yang lebih baru menang), persiapan dari yang
    // lebih baru. Tidak ada slice yang dibuang diam-diam.
    for (const env of ["sandbox", "production"] as const) {
      const incoming = entry.envs?.[env];
      if (!incoming) continue;
      const existing = prev.envs?.[env];
      if (!existing || incoming.updatedAt >= existing.updatedAt) {
        (prev.envs ??= {})[env] = incoming;
      }
    }
    if (entry.updatedAt >= prev.updatedAt) {
      prev.timeOverride = entry.timeOverride;
      prev.icd10Override = entry.icd10Override;
      prev.updatedAt = entry.updatedAt;
    }
    if (!prev.legacyUnknown && entry.legacyUnknown) prev.legacyUnknown = entry.legacyUnknown;
  }
  return [...byKey.values()];
}
function envSlice(
  entry: QueueEntry, env: SatusehatEnvironment, create = false,
): EnvQueueEntry | undefined {
  entry.envs ??= {};
  if (!entry.envs[env] && create) entry.envs[env] = blankSlice();
  return entry.envs[env];
}
/** Cermin slice ke field lama sesudah slice disentuh. */
function mirror(entry: QueueEntry, env: SatusehatEnvironment): void {
  const slice = envSlice(entry, env);
  if (!slice) return;
  entry.state = slice.state;
  entry.attempts = slice.attempts;
  entry.lastError = slice.lastError;
  entry.queuedAt = slice.queuedAt;
  entry.updatedAt = slice.updatedAt;
  entry.environment = env;
  entry.resourceIds = { ...slice.resourceIds };
  entry.history = slice.history;
  entry.sendingAt = slice.sendingAt;
}
function addHistory(slice: EnvQueueEntry, status: string, message: string): void {
  slice.updatedAt = nowIso();
  slice.history = [{ at: slice.updatedAt, status, message }, ...(slice.history || [])].slice(0, 30);
}

/** Sidik isi yang akan terkirim: payload FHIR persis (placeholder
 *  IHS/Encounter tetap) + identitas pasien. Dua hash cyrb53 beda
 *  benih cukup untuk deteksi edit; ini bukan pengaman kriptografi. */
function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.entries(value as ClinicRecord).sort(([a], [b]) => a.localeCompare(b))
      .map(([k, v]) => `${JSON.stringify(k)}:${stableJson(v)}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}
function cyrb53(text: string, seed: number): string {
  let h1 = 0xdeadbeef ^ seed;
  let h2 = 0x41c6ce57 ^ seed;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (h2 >>> 0).toString(16).padStart(8, "0") + (h1 >>> 0).toString(16).padStart(8, "0");
}
const EMPTY_CONFIG: SatusehatConfig = {
  environment: "sandbox", organizationId: "", clientId: "",
  practitionerIhs: "", locationId: "", secretSet: false,
  secretMasked: "", credentialsComplete: false, missing: [],
};
function fingerprintOf(state: ClinicRecord, c: Candidate, config: SatusehatConfig): string {
  // Kredensial/identitas organisasi bukan isi kunjungan: mengganti
  // konfigurasi Sandbox-Production tidak boleh menandai berubah.
  const payload = buildFhirPayload(state, c, {
    ...config, organizationId: "", locationId: "", practitionerIhs: "",
  });
  const text = stableJson({
    service: c.service, recordId: s(c.record["id"]), date: c.date, time: c.time,
    icd10: c.icd10,
    patient: {
      id: s(c.patient?.["id"]),
      nik: s(c.patient?.["nik"]).replace(/[\s.]/g, ""),
      dob: s(c.patient?.["dob"]), name: s(c.patient?.["name"]),
    },
    encounter: payload.encounter.resource,
    resources: payload.resources.map((x) => x.resource),
  });
  return `${cyrb53(text, 1)}${cyrb53(text, 2)}`;
}
/** Isi sekarang beda dari yang sudah diterima lingkungan ini
 *  (terkirim penuh, terkirim sebagian, atau warisan lama tanpa
 *  sidik sehingga tidak bisa dibuktikan sama). */
function changedSinceSent(slice: EnvQueueEntry | undefined, fingerprint: string): boolean {
  if (!slice || !fingerprint) return false;
  if (slice.sentFingerprint) return slice.sentFingerprint !== fingerprint;
  if (slice.state === "sent") return true;
  return Boolean(
    slice.attemptFingerprint
    && slice.attemptFingerprint !== fingerprint
    && Object.keys(slice.resourceIds).length,
  );
}
function derivedStatus(
  slice: EnvQueueEntry | undefined, config: SatusehatConfig,
  fingerprint: string, issues: string[],
): SatusehatStatus {
  const changed = changedSinceSent(slice, fingerprint);
  if (slice?.sentFingerprint && !changed) return "sent";
  if (changed && slice?.state !== "queued" && slice?.state !== "waiting_credentials") {
    return "changed";
  }
  if (slice?.state === "failed" && !issues.length) return "failed";
  if (issues.length) return "not_ready";
  if (slice?.state === "queued" || slice?.state === "waiting_credentials" || slice?.state === "failed") {
    return config.credentialsComplete ? "queued" : "waiting_credentials";
  }
  return "ready";
}

export function normalizeIcd(value: unknown): IcdDiagnosis[] {
  const out: IcdDiagnosis[] = [];
  for (const raw of list(value)) {
    const code = s(raw["code"]).trim().toUpperCase();
    const name = s(raw["name"]).trim();
    if (!code || out.some((x) => x.code === code)) continue;
    out.push({ code, name: name || code, primary: Boolean(raw["primary"]) });
  }
  if (out.length && !out.some((x) => x.primary)) {
    const first = out[0];
    if (first) first.primary = true;
  }
  let seen = false;
  for (const item of out) {
    if (item.primary && seen) item.primary = false;
    if (item.primary) seen = true;
  }
  // Urutan payload selalu utama dulu, lalu tambahan sesuai pilihan bidan.
  return [...out.filter((x) => x.primary), ...out.filter((x) => !x.primary)];
}

function extractEnvConfig(c: StoredConfig, env: SatusehatEnvironment): EnvStoredConfig {
  const fromMap = c.envs?.[env];
  if (fromMap) return fromMap;
  const legacyEnv: SatusehatEnvironment = c.environment === "production" ? "production" : "sandbox";
  if (legacyEnv === env && !c.envs) {
    return {
      organizationId: c.organizationId,
      clientId: c.clientId,
      practitionerIhs: c.practitionerIhs,
      locationId: c.locationId,
    };
  }
  return {};
}

async function storedConfig(kv: Kv, state: ClinicRecord): Promise<StoredConfig> {
  const current = await readJson<StoredConfig | null>(kv, sec.KEYS.satusehatConfig, null);
  if (current) return current;
  // Konfigurasi lama hanya punya Organization ID dan Client ID di settings.
  // Ia dibaca sekali sebagai titik awal, sedangkan penyimpanan baru berada
  // di kunci server tersendiri agar simpan state klien tidak bisa menimpanya.
  const old = rec(rec(state["settings"])["satusehat"]);
  const env: SatusehatEnvironment = s(old["environment"]) === "production" ? "production" : "sandbox";
  const entry: EnvStoredConfig = {
    organizationId: s(old["organizationId"]),
    clientId: s(old["clientId"]),
    practitionerIhs: s(old["practitionerIhs"]),
    locationId: s(old["locationId"]),
  };
  return { environment: env, ...entry, envs: { [env]: entry } };
}

async function buildConfigForEnv(
  kv: Kv,
  c: StoredConfig,
  environment: SatusehatEnvironment,
): Promise<SatusehatConfig> {
  const e = extractEnvConfig(c, environment);
  const secretSet = await sec.hasSatusehatSecret(kv, environment);
  const config: SatusehatConfig = {
    environment,
    organizationId: s(e.organizationId).trim(),
    clientId: s(e.clientId).trim(),
    practitionerIhs: s(e.practitionerIhs).trim(),
    locationId: s(e.locationId).trim(),
    secretSet,
    secretMasked: secretSet ? "••••••••••••" : "",
    credentialsComplete: false,
    missing: [],
  };
  if (!config.organizationId) config.missing.push("Organization ID");
  if (!config.clientId) config.missing.push("Client ID");
  if (!secretSet) config.missing.push("Client Secret");
  if (!config.practitionerIhs) config.missing.push("Nomor IHS bidan/praktisi");
  if (!config.locationId) config.missing.push("Location ID ruangan TPMB");
  config.credentialsComplete = config.missing.length === 0;
  return config;
}

export async function configFor(kv: Kv, state: ClinicRecord): Promise<SatusehatConfig> {
  const c = await storedConfig(kv, state);
  const environment: SatusehatEnvironment = c.environment === "production" ? "production" : "sandbox";
  return buildConfigForEnv(kv, c, environment);
}

function validDate(date: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const d = new Date(`${date}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === date;
}
function todayWita(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Makassar" }).format(new Date());
}

function candidates(
  state: ClinicRecord, entries: QueueEntry[], config: SatusehatConfig = EMPTY_CONFIG,
): Candidate[] {
  const settings = rec(state["settings"]);
  const patients = new Map(list(state["patients"]).map((p) => [s(p["id"]), p]));
  const entryMap = new Map(entries.map((e) => [e.key, e]));
  const out: Candidate[] = [];
  for (const service of Object.keys(SERVICE_ARRAYS) as SatusehatService[]) {
    for (const record of list(state[SERVICE_ARRAYS[service]])) {
      const recordId = s(record["id"]);
      if (!recordId) continue;
      const entry = entryMap.get(keyFor(service, recordId));
      const patient = patients.get(s(record["patientId"]));
      const date = s(record["date"]);
      const time = entry?.timeOverride || s(record["time"]);
      const icd10 = entry?.icd10Override ? normalizeIcd(entry.icd10Override) : normalizeIcd(record["icd10"]);
      const issues: string[] = [];
      const notes: string[] = [];
      if (!patient) issues.push("Pasien pemilik kunjungan tidak ditemukan");
      else {
        if (!s(patient["name"]).trim()) issues.push("Nama pasien belum ada");
        if (!/^\d{16}$/.test(s(patient["nik"]).replace(/[\s.]/g, ""))) {
          issues.push("NIK pasien harus persis 16 digit untuk mencari nomor IHS");
        }
        if (!validDate(s(patient["dob"]))) issues.push("Tanggal lahir pasien belum valid");
      }
      if (!validDate(date)) issues.push("Tanggal kunjungan belum valid");
      else if (date < "2014-06-03") issues.push("SATUSEHAT tidak menerima tanggal sebelum 3 Juni 2014");
      else if (date > todayWita()) issues.push("Tanggal kunjungan masih di masa depan");
      if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) issues.push("Jam kunjungan belum diisi");
      if (!icd10.some((x) => x.primary)) issues.push("Diagnosis ICD-10 utama belum dipilih");
      for (const d of icd10) {
        if (!Object.hasOwn(sec.ICD10_NAMES, d.code)) issues.push(`Kode ICD-10 ${d.code} tidak ada di daftar 164 kode layar`);
        else if (d.name !== sec.ICD10_NAMES[d.code]) issues.push(`Nama diagnosis ${d.code} tidak cocok daftar layar`);
      }
      if (!s(settings["practiceName"]).trim()) issues.push("Nama praktik di Pengaturan belum diisi");
      if (!s(settings["bidanName"]).trim()) issues.push("Nama bidan di Pengaturan belum diisi");
      if (!s(settings["sipb"]).trim()) issues.push("Nomor SIPB di Pengaturan belum diisi");
      if (service === "imunisasi" && !list(record["vaccines"]).length) issues.push("Nama vaksin belum ada");
      if (service === "persalinan" || service === "nifas") {
        notes.push("Payload ini untuk ibu. Bayi memerlukan identitas/IHS dan kunjungan sendiri, jadi antropometri BBL tidak dicampur ke Encounter ibu.");
      }
      if (service === "anc") {
        notes.push("EpisodeOfCare kehamilan dan penerimaan terminologi ANC perlu dibuktikan di Sandbox sebelum Production.");
      }
      const candidate: Candidate = {
        service, record, patient, date, time, icd10,
        issues: [...new Set(issues)], notes, entry,
      };
      const slices = Object.values(entry?.envs ?? {});
      if (slices.some((x) => x.sentFingerprint || x.attemptFingerprint || x.state === "sent")) {
        candidate.fingerprint = fingerprintOf(state, candidate, config);
      }
      out.push(candidate);
    }
  }
  return out.sort((a, b) => `${b.date} ${b.time}`.localeCompare(`${a.date} ${a.time}`));
}

function itemFor(c: Candidate, config: SatusehatConfig): SatusehatItem {
  const entry = c.entry;
  const env = config.environment;
  const slice = entry ? envSlice(entry, env) : undefined;
  const fingerprint = c.fingerprint ?? "";
  const changed = changedSinceSent(slice, fingerprint);
  const notes = [...c.notes];
  if (changed) {
    notes.push(
      `Isi kunjungan berubah sesudah terkirim ke ${envLabel(env)}; status ${envLabel(env)} perlu masuk antrean dan kirim ulang. Encounter lama tidak otomatis dibatalkan di Kemenkes.`,
    );
  }
  const other = entry ? envSlice(entry, otherEnv(env)) : undefined;
  if (other && (other.sentFingerprint || other.state === "sent")
    && !changedSinceSent(other, fingerprint)) {
    notes.push(
      `Sudah terkirim ke ${envLabel(otherEnv(env))}; status ini khusus ${envLabel(env)} dan belum terkirim ke ${envLabel(env)}.`,
    );
  }
  return {
    key: keyFor(c.service, s(c.record["id"])),
    service: c.service,
    serviceLabel: SERVICE_LABELS[c.service],
    recordId: s(c.record["id"]),
    date: c.date,
    time: c.time,
    patientName: s(c.patient?.["name"]) || "Pasien tidak ditemukan",
    noRM: s(c.patient?.["noRM"]),
    icd10: c.icd10,
    issues: c.issues,
    notes,
    status: derivedStatus(slice, config, fingerprint, c.issues),
    attempts: slice?.attempts ?? 0,
    lastError: slice?.lastError ?? "",
    queuedAt: slice?.queuedAt ?? "",
    updatedAt: slice?.updatedAt ?? "",
    environment: env,
    resourceIds: slice ? { ...slice.resourceIds } : {},
    history: slice?.history ?? [],
    sendingAt: slice?.sendingAt,
    changed,
  };
}

async function loadAll(kv: Kv) {
  const state = await sec.loadClinicState(kv);
  const raw = await kv.read(sec.KEYS.satusehatQueue);
  let parsed: unknown = [];
  try { parsed = raw ? JSON.parse(raw) : []; } catch { parsed = []; }
  const config = await configFor(kv, state);
  return { state, entries: normalizeEntries(parsed), config };
}
function ensureEntry(
  entries: QueueEntry[], service: SatusehatService, recordId: string,
): QueueEntry {
  const key = keyFor(service, recordId);
  let entry = entries.find((e) => e.key === key);
  if (!entry) {
    entry = {
      key, service, recordId, state: "draft",
      attempts: 0, lastError: "", queuedAt: "", updatedAt: nowIso(),
      environment: "", resourceIds: {}, history: [], envs: {},
    };
    entries.push(entry);
  }
  entry.envs ??= {};
  return entry;
}
/** Baca-ubah-tulis sempit satu kunjungan: perubahan dihitung dari
 *  isi antrean persis yang dibaca dan hanya ditulis bila isi itu
 *  belum berubah; yang kalah membaca ulang lalu menghitung lagi
 *  dari keadaan terbaru. Kirim dua kunjungan bersamaan (atau dua
 *  lingkungan kunjungan yang sama) tidak saling menimpa status,
 *  karena delta hanya menyentuh entry/slice kunjungan ini.
 *  `fn` tidak boleh punya efek samping di luar entry: ia bisa
 *  dipanggil ulang atas salinan segar sesudah kalah CAS. */
/** Kirim dibatalkan pencatatannya: reset/ganti PIN di tengah
 *  kirim mengubah generasi auth atau menghapus entri antrean. */
class SendAborted extends Error {
  constructor(message = "Data direset atau PIN diganti di tengah kirim, jadi hasil kirim ini tidak dicatat ke data baru. Periksa status kunjungan di Kemenkes sebelum mengirim ulang.") {
    super(message);
    this.name = "SendAborted";
  }
}
const MUTATION_ABORTED =
  "Sesi tidak berlaku lagi karena PIN diganti atau data direset di tengah proses, jadi perubahan SATUSEHAT ini tidak dicatat. Masuk lagi lalu ulangi.";
async function mutateEntry<T>(
  kv: Kv, key: string,
  create: { service: SatusehatService; recordId: string } | null,
  env: SatusehatEnvironment | null,
  fn: (entry: QueueEntry) => T,
  guardAuthRaw?: string,
  guardMessage?: string,
): Promise<T> {
  for (let attempt = 0; attempt < 40; attempt++) {
    if (guardAuthRaw !== undefined
      && (await kv.read(sec.KEYS.auth)) !== guardAuthRaw) throw new SendAborted(guardMessage);
    const raw = await kv.read(sec.KEYS.satusehatQueue);
    let parsed: unknown = [];
    try { parsed = raw ? JSON.parse(raw) : []; } catch { parsed = []; }
    const entries = normalizeEntries(parsed);
    let entry = entries.find((e) => e.key === key);
    if (!entry) {
      if (!create) throw new Error("Kunjungan tidak ditemukan lagi. Muat ulang menu Bridging.");
      entry = ensureEntry(entries, create.service, create.recordId);
    }
    const result = fn(entry);
    if (env) mirror(entry, env);
    const next = JSON.stringify(entries);
    if (next === raw) return result;
    // Finalisasi kirim terikat generasi auth pada klaim yang
    // sama: reset/ganti PIN yang menang di tengah membuat klaim
    // ini gagal dan antrean tidak bangkit di data baru.
    const claimed = guardAuthRaw !== undefined
      ? await sec.claimWrites(kv, [
          { key: sec.KEYS.satusehatQueue, expected: raw, value: next },
          { key: sec.KEYS.auth, expected: guardAuthRaw, value: guardAuthRaw },
        ])
      : kv.writeIfUnchanged
        ? await kv.writeIfUnchanged(sec.KEYS.satusehatQueue, raw, next)
        : (await kv.write(sec.KEYS.satusehatQueue, next), true);
    if (claimed) return result;
    if (guardAuthRaw !== undefined
      && (await kv.read(sec.KEYS.auth)) !== guardAuthRaw) throw new SendAborted(guardMessage);
    await new Promise((r) => setTimeout(r, Math.random() * 4));
  }
  throw new Error("Antrean SATUSEHAT sedang diubah bersamaan. Coba lagi sebentar.");
}
function findCandidate(
  state: ClinicRecord, entries: QueueEntry[], key: string,
  config: SatusehatConfig = EMPTY_CONFIG,
): Candidate {
  const c = candidates(state, entries, config)
    .find((x) => keyFor(x.service, s(x.record["id"])) === key);
  if (!c) throw new Error("Kunjungan tidak ditemukan lagi. Muat ulang menu Bridging.");
  return c;
}
async function freshItem(
  kv: Kv, key: string, configSnapshot?: SatusehatConfig,
): Promise<SatusehatItem> {
  const { state, entries, config } = await loadAll(kv);
  const used = configSnapshot ?? config;
  return itemFor(findCandidate(state, entries, key, used), used);
}

export async function getSatusehatStatus(kv: Kv, token: string) {
  await sec.requireBidanSession(kv, token, "membuka antrean SATUSEHAT");
  const { state, entries, config } = await loadAll(kv);
  const stored = await storedConfig(kv, state);
  const [sandboxCfg, productionCfg] = await Promise.all([
    buildConfigForEnv(kv, stored, "sandbox"),
    buildConfigForEnv(kv, stored, "production"),
  ]);
  const items = candidates(state, entries, config).map((c) => itemFor(c, config));
  const counts = { total: items.length, notReady: 0, ready: 0, waitingCredentials: 0, queued: 0, sent: 0, failed: 0, changed: 0 };
  for (const item of items) {
    if (item.status === "not_ready") counts.notReady++;
    else if (item.status === "ready") counts.ready++;
    else if (item.status === "waiting_credentials") counts.waitingCredentials++;
    else if (item.status === "queued") counts.queued++;
    else if (item.status === "sent") counts.sent++;
    else if (item.status === "changed") counts.changed++;
    else counts.failed++;
  }
  return {
    config,
    configs: { sandbox: sandboxCfg, production: productionCfg },
    counts,
    items: items.slice(0, 300),
    truncated: items.length > 300,
  };
}

export async function saveSatusehatConfig(
  kv: Kv,
  token: string,
  input: { environment: SatusehatEnvironment; organizationId: string; clientId: string; practitionerIhs: string; locationId: string },
) {
  const { gen } = await sec.requireBidanSessionGen(kv, token, "mengatur kredensial SATUSEHAT");
  for (const [label, value] of [
    ["Organization ID", input.organizationId], ["Client ID", input.clientId],
    ["Nomor IHS bidan/praktisi", input.practitionerIhs],
    ["Location ID ruangan TPMB", input.locationId],
  ] as const) {
    if (value.trim().length > 512) {
      throw new Error(`${label} terlalu panjang. Periksa lagi salinannya dari Kemenkes, lalu simpan ulang.`);
    }
  }
  const envEntry: EnvStoredConfig = {
    organizationId: input.organizationId.trim(),
    clientId: input.clientId.trim(),
    practitionerIhs: input.practitionerIhs.trim(),
    locationId: input.locationId.trim(),
  };
  // Penulisan terikat KEYS.auth pada klaim yang sama (TOCTOU):
  // ganti PIN yang mencabut sesi ini di tengah jalan membuat
  // klaim gagal dan konfigurasi tidak tertimpa sesi mati.
  let claimedAuthRaw: string | null = null;
  for (let attempt = 0; attempt < 30 && claimedAuthRaw === null; attempt++) {
    const [configRaw, authRaw] = await Promise.all([
      kv.read(sec.KEYS.satusehatConfig), kv.read(sec.KEYS.auth),
    ]);
    sec.assertBidanAuthGen(authRaw, gen);
    let prev: StoredConfig = {};
    try { prev = JSON.parse(configRaw || "{}") as StoredConfig; } catch { prev = {}; }
    const otherEnv: SatusehatEnvironment = input.environment === "production" ? "sandbox" : "production";
    const clean: StoredConfig = {
      environment: input.environment,
      envs: {
        [otherEnv]: extractEnvConfig(prev, otherEnv),
        [input.environment]: envEntry,
      },
    };
    const claimed = await sec.claimWrites(kv, [
      { key: sec.KEYS.satusehatConfig, expected: configRaw, value: JSON.stringify(clean) },
      { key: sec.KEYS.auth, expected: authRaw, value: authRaw },
    ]);
    if (claimed) claimedAuthRaw = authRaw;
    else await new Promise((r) => setTimeout(r, Math.random() * 4));
  }
  if (claimedAuthRaw === null) throw new Error("Permintaan sedang ramai. Coba lagi sebentar.");
  tokenCache.clear();
  await sec.appendServerAuditGuarded(
    kv, "Bridging", "Atur SATUSEHAT",
    `Lingkungan ${input.environment}; Organization ID ${envEntry.organizationId ? "terisi" : "kosong"}, Client ID ${envEntry.clientId ? "terisi" : "kosong"}, IHS praktisi ${envEntry.practitionerIhs ? "terisi" : "kosong"}, Location ID ${envEntry.locationId ? "terisi" : "kosong"}. Secret tidak dicatat.`,
    [{ key: sec.KEYS.auth, expected: claimedAuthRaw }],
  );
  const { state } = await loadAll(kv);
  return configFor(kv, state);
}

export async function saveSatusehatPreparation(
  kv: Kv,
  token: string,
  key: string,
  time: string,
  icd10: IcdDiagnosis[],
) {
  const { authRaw: guardAuthRaw } = await sec.requireBidanSessionGen(kv, token, "melengkapi persiapan SATUSEHAT");
  const { state, entries, config } = await loadAll(kv);
  const c = findCandidate(state, entries, key, config);
  if (time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) throw new Error("Jam kunjungan tidak valid.");
  const diagnoses = normalizeIcd(icd10);
  for (const d of diagnoses) {
    if (!Object.hasOwn(sec.ICD10_NAMES, d.code) || d.name !== sec.ICD10_NAMES[d.code]) {
      throw new Error(`Diagnosis ICD-10 ${d.code} tidak ada di daftar 164 kode layar atau namanya tidak cocok.`);
    }
  }
  // Persiapan boleh diubah sesudah terkirim: sidik isi membuat
  // perubahan itu tampil "changed" di lingkungan yang sudah
  // menerima, bukan terkirim diam-diam dengan isi lama.
  await mutateEntry(kv, key,
    { service: c.service, recordId: s(c.record["id"]) }, config.environment,
    (entry) => {
      entry.timeOverride = time || undefined;
      entry.icd10Override = diagnoses;
      const slice = envSlice(entry, config.environment, true)!;
      if (slice.state === "failed" && !Object.keys(slice.resourceIds).length
        && !slice.sentFingerprint) {
        slice.state = "draft";
        slice.lastError = "";
      }
      addHistory(slice, "draft", "Jam dan diagnosis persiapan diperbarui Bidan; catatan klinis asal tidak ditimpa.");
    }, guardAuthRaw, MUTATION_ABORTED);
  await sec.appendServerAuditGuarded(kv, "Bridging", "Lengkapi Persiapan SATUSEHAT", `${SERVICE_LABELS[c.service]} ${s(c.record["id"])}: jam ${time || "tetap"}, ICD-10 ${diagnoses.map((x) => x.code).join(", ") || "kosong"}`, [{ key: sec.KEYS.auth, expected: guardAuthRaw }]);
  return freshItem(kv, key, config);
}

export async function queueSatusehat(kv: Kv, token: string, key: string) {
  const { authRaw: guardAuthRaw } = await sec.requireBidanSessionGen(kv, token, "memasukkan kunjungan ke antrean SATUSEHAT");
  const { state, entries, config } = await loadAll(kv);
  const c = findCandidate(state, entries, key, config);
  if (c.issues.length) throw new Error(`Belum bisa masuk antrean: ${c.issues.join("; ")}.`);
  const fingerprint = fingerprintOf(state, c, config);
  const queuedState = await mutateEntry(kv, key,
    { service: c.service, recordId: s(c.record["id"]) }, config.environment,
    (entry) => {
      const slice = envSlice(entry, config.environment, true)!;
      // Terkirim di lingkungan INI dengan isi yang sama: selesai.
      // Terkirim di lingkungan lain tidak mengunci antrean ini.
      if (derivedStatus(slice, config, fingerprint, []) === "sent") return "sent";
      const changed = changedSinceSent(slice, fingerprint);
      slice.state = config.credentialsComplete ? "queued" : "waiting_credentials";
      slice.resendPending = changed || undefined;
      slice.queuedAt = nowIso();
      slice.lastError = "";
      addHistory(slice, slice.state, changed
        ? `Masuk antrean kirim ulang ke ${envLabel(config.environment)} karena isi berubah sesudah terkirim.`
        : config.credentialsComplete
          ? `Masuk antrean kirim manual ke ${envLabel(config.environment)}.`
          : `Siap secara klinis, menunggu ${config.missing.join(", ")}. Tidak ada permintaan jaringan.`);
      return slice.state;
    }, guardAuthRaw, MUTATION_ABORTED);
  await sec.appendServerAuditGuarded(kv, "Bridging", "Antre SATUSEHAT", `${SERVICE_LABELS[c.service]} ${s(c.patient?.["noRM"])} ${c.date} masuk antrean ${envLabel(config.environment)} (${queuedState})`, [{ key: sec.KEYS.auth, expected: guardAuthRaw }]);
  return freshItem(kv, key, config);
}

export async function unqueueSatusehat(kv: Kv, token: string, key: string) {
  const { authRaw: guardAuthRaw } = await sec.requireBidanSessionGen(kv, token, "mengeluarkan kunjungan dari antrean SATUSEHAT");
  const { state, entries, config } = await loadAll(kv);
  const c = findCandidate(state, entries, key, config);
  const fingerprint = fingerprintOf(state, c, config);
  await mutateEntry(kv, key,
    { service: c.service, recordId: s(c.record["id"]) }, config.environment,
    (entry) => {
      const slice = envSlice(entry, config.environment, true)!;
      if (derivedStatus(slice, config, fingerprint, c.issues) === "sent") {
        throw new Error(`Kunjungan yang sudah terkirim ke ${envLabel(config.environment)} tidak bisa dikeluarkan dari riwayat.`);
      }
      // Keluar antrean kirim-ulang kembali ke "changed", bukan
      // menghapus bukti pernah terkirim di lingkungan ini.
      slice.state = slice.resendPending || slice.sentFingerprint ? "sent" : "draft";
      slice.resendPending = undefined;
      slice.queuedAt = "";
      slice.lastError = "";
      addHistory(slice, "draft", `Dikeluarkan dari antrean ${envLabel(config.environment)} oleh Bidan.`);
    }, guardAuthRaw, MUTATION_ABORTED);
  return freshItem(kv, key, config);
}

// ------------------------------------------------------------- payload FHIR

export function witaToUtc(date: string, time: string): string {
  // Rekam lama bisa punya tanggal/jam kosong atau rusak (mis.
  // 31 Februari yang diam-diam bergeser di Date): kembalikan
  // kosong, jangan RangeError. Candidate sudah menandai tanggal/
  // jam tidak valid sebagai issues, jadi preview/fingerprint
  // tetap jalan dan kirim tetap berhenti di issues itu.
  const t = time || "00:00";
  if (!validDate(date) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(t)) return "";
  const d = new Date(`${date}T${t}:00+08:00`);
  if (Number.isNaN(d.getTime())) return "";
  return d.toISOString().replace(/\.\d{3}Z$/, "+00:00");
}
function identifier(kind: string, org: string, value: string) {
  return [{ use: "official", system: `http://sys-ids.kemkes.go.id/${kind}/${org || "{organization-id}"}`, value }];
}
function coding(system: string, code: string, display: string) { return { coding: [{ system, code, display }], text: display }; }
function category(code: string, display: string) {
  return [{ coding: [{ system: "http://terminology.hl7.org/CodeSystem/observation-category", code, display }] }];
}
function textConcept(text: string) { return { text }; }

interface BuildContext {
  state: ClinicRecord;
  config: SatusehatConfig;
  patientIhs: string;
  encounterId: string;
}
export interface FhirResource { key: string; resource: ClinicRecord }

function refs(c: Candidate, ctx: BuildContext) {
  return {
    subject: { reference: `Patient/${ctx.patientIhs}`, display: s(c.patient?.["name"]) },
    encounter: { reference: `Encounter/${ctx.encounterId}` },
    practitioner: {
      reference: `Practitioner/${ctx.config.practitionerIhs || "{practitioner-ihs}"}`,
      display: s(rec(ctx.state["settings"])["bidanName"]),
    },
    at: witaToUtc(c.date, c.time),
    org: ctx.config.organizationId,
  };
}
function observation(
  c: Candidate, ctx: BuildContext, key: string, label: string,
  value: ClinicRecord, code?: ClinicRecord, cat = "exam",
): FhirResource {
  const r = refs(c, ctx);
  return { key: `Observation:${key}`, resource: {
    resourceType: "Observation",
    identifier: identifier("observation", r.org, `${s(c.record["id"])}-${key}`),
    status: "final",
    category: category(cat, cat === "vital-signs" ? "Vital Signs" : cat === "laboratory" ? "Laboratory" : "Exam"),
    code: code || textConcept(label),
    subject: r.subject, encounter: r.encounter, effectiveDateTime: r.at,
    performer: [r.practitioner], ...value,
  }};
}
function quantity(value: number, unit: string, code = unit) {
  return { valueQuantity: { value, unit, system: "http://unitsofmeasure.org", code } };
}
function loinc(code: string, display: string) { return coding("http://loinc.org", code, display); }
function addBp(out: FhirResource[], c: Candidate, ctx: BuildContext, raw: string, prefix = "bp") {
  const m = raw.match(/(\d+(?:[.,]\d+)?)\s*\/\s*(\d+(?:[.,]\d+)?)/);
  if (!m) return;
  const sys = num(m[1]); const dia = num(m[2]);
  if (sys !== null) out.push(observation(c, ctx, `${prefix}-sistolik`, "Tekanan darah sistolik", quantity(sys, "mm[Hg]"), loinc("8480-6", "Systolic blood pressure"), "vital-signs"));
  if (dia !== null) out.push(observation(c, ctx, `${prefix}-diastolik`, "Tekanan darah diastolik", quantity(dia, "mm[Hg]"), loinc("8462-4", "Diastolic blood pressure"), "vital-signs"));
}
function addNum(out: FhirResource[], c: Candidate, ctx: BuildContext, key: string, label: string, raw: unknown, unit: string, code?: ClinicRecord, cat = "exam", unitCode = unit) {
  const value = num(raw);
  if (value !== null) out.push(observation(c, ctx, key, label, quantity(value, unit, unitCode), code, cat));
}
function addText(out: FhirResource[], c: Candidate, ctx: BuildContext, key: string, label: string, raw: unknown, cat = "exam") {
  const value = s(raw).trim();
  if (value) out.push(observation(c, ctx, key, label, { valueString: value }, undefined, cat));
}
function procedure(c: Candidate, ctx: BuildContext, key: string, label: string, note = ""): FhirResource {
  const r = refs(c, ctx);
  return { key: `Procedure:${key}`, resource: {
    resourceType: "Procedure",
    identifier: identifier("procedure", r.org, `${s(c.record["id"])}-${key}`),
    status: "completed", code: textConcept(label), subject: r.subject,
    encounter: r.encounter, performedDateTime: r.at,
    performer: [{ actor: r.practitioner }],
    ...(note ? { note: [{ text: note }] } : {}),
  }};
}
function medication(
  c: Candidate, ctx: BuildContext, key: string, name: string, dose: string,
  qty: number | null, dispensed: boolean,
): FhirResource[] {
  const r = refs(c, ctx);
  const request: FhirResource = { key: `MedicationRequest:${key}`, resource: {
    resourceType: "MedicationRequest",
    identifier: identifier("prescription", r.org, `${s(c.record["id"])}-${key}`),
    status: "active", intent: "order",
    medicationCodeableConcept: textConcept(name),
    subject: r.subject, encounter: r.encounter, authoredOn: r.at, requester: r.practitioner,
    ...(dose ? { dosageInstruction: [{ text: dose }] } : {}),
    ...(qty !== null ? { dispenseRequest: { quantity: { value: qty } } } : {}),
  }};
  if (!dispensed) return [request];
  return [request, { key: `MedicationDispense:${key}`, resource: {
    resourceType: "MedicationDispense",
    identifier: identifier("medicationdispense", r.org, `${s(c.record["id"])}-${key}`),
    status: "completed", medicationCodeableConcept: textConcept(name),
    subject: r.subject, context: r.encounter,
    // Referensi resep diisi pengirim sesudah MedicationRequest diterima.
    authorizingPrescription: [{ reference: `MedicationRequest/{lokal:${key}}` }],
    whenHandedOver: r.at,
    ...(qty !== null ? { quantity: { value: qty } } : {}),
    ...(dose ? { dosageInstruction: [{ text: dose }] } : {}),
  }}];
}
function immunization(c: Candidate, ctx: BuildContext, key: string, name: string, batch = ""): FhirResource {
  const r = refs(c, ctx);
  return { key: `Immunization:${key}`, resource: {
    resourceType: "Immunization",
    identifier: identifier("immunization", r.org, `${s(c.record["id"])}-${key}`),
    status: "completed", vaccineCode: textConcept(name),
    patient: r.subject, encounter: r.encounter, occurrenceDateTime: r.at,
    primarySource: true, performer: [{ actor: r.practitioner }],
    ...(batch ? { lotNumber: batch } : {}),
  }};
}

function clinicalResources(c: Candidate, ctx: BuildContext): FhirResource[] {
  const r = c.record;
  const out: FhirResource[] = [];
  if (c.service === "soap") {
    const t = rec(r["ttv"]);
    addNum(out,c,ctx,"sistolik","Tekanan darah sistolik",t["sys"],"mm[Hg]",loinc("8480-6","Systolic blood pressure"),"vital-signs");
    addNum(out,c,ctx,"diastolik","Tekanan darah diastolik",t["dia"],"mm[Hg]",loinc("8462-4","Diastolic blood pressure"),"vital-signs");
    addNum(out,c,ctx,"nadi","Nadi",t["hr"],"{beats}/min",loinc("8867-4","Heart rate"),"vital-signs");
    addNum(out,c,ctx,"napas","Laju napas",t["rr"],"/min",loinc("9279-1","Respiratory rate"),"vital-signs");
    addNum(out,c,ctx,"suhu","Suhu tubuh",t["temp"],"C",loinc("8310-5","Body temperature"),"vital-signs","Cel");
    addNum(out,c,ctx,"spo2","Saturasi oksigen",t["spo2"],"%",loinc("2708-6","Oxygen saturation in Arterial blood"),"vital-signs");
    addNum(out,c,ctx,"bb","Berat badan",t["bb"],"kg",loinc("29463-7","Body weight"),"vital-signs");
    addNum(out,c,ctx,"tb","Tinggi badan",t["tb"],"cm",loinc("8302-2","Body height"),"vital-signs");
    addNum(out,c,ctx,"lila","Lingkar lengan atas",t["lila"],"cm",coding("http://snomed.info/sct","284473002","Mid upper arm circumference"));
    addText(out,c,ctx,"keluhan","Keluhan utama dan riwayat",r["subjective"]);
    addText(out,c,ctx,"objektif","Pemeriksaan fisik",r["objective"]);
    const erx = list(ctx.state["ePrescriptions"]).find((x) => s(x["visitId"]) === s(r["id"]));
    list(r["rxItems"]).forEach((rx, i) => {
      out.push(...medication(c,ctx,`resep-${i+1}`,s(rx["name"]),s(rx["dose"]),num(rx["qty"]),s(erx?.["status"]) === "diserahkan"));
    });
  } else if (c.service === "anc") {
    addBp(out,c,ctx,s(r["td"]));
    const bbtb = s(r["bbtb"]).match(/(\d+(?:[.,]\d+)?)\s*\/\s*(\d+(?:[.,]\d+)?)/);
    if (bbtb) {
      addNum(out,c,ctx,"bb","Berat badan",bbtb[1],"kg",loinc("29463-7","Body weight"),"vital-signs");
      addNum(out,c,ctx,"tb","Tinggi badan",bbtb[2],"cm",loinc("8302-2","Body height"),"vital-signs");
    }
    addNum(out,c,ctx,"lila","Lingkar lengan atas (LILA)",r["lila"],"cm",coding("http://snomed.info/sct","284473002","Mid upper arm circumference"));
    addNum(out,c,ctx,"tfu","Tinggi fundus uteri",r["tfu"],"cm",loinc("11881-0","Uterus Fundal height Tape measure"));
    addNum(out,c,ctx,"djj","Denyut jantung janin",r["djj"],"{beats}/min",loinc("55283-6","Heart rate Fetus"));
    addNum(out,c,ctx,"usia-kehamilan","Usia kehamilan",r["ukWeeks"],"wk");
    addText(out,c,ctx,"gpa","Status obstetri G-P-A",r["gpa"]);
    addText(out,c,ctx,"presentasi","Presentasi janin",r["presentasi"]);
    addNum(out,c,ctx,"hb","Hemoglobin",r["hb"],"g/dL",loinc("718-7","Hemoglobin [Mass/volume] in Blood"),"laboratory");
    addText(out,c,ctx,"protein-urine","Protein urine",r["proteinUrine"],"laboratory");
    addNum(out,c,ctx,"kspr","Skor Poedji Rochjati",r["ksprScore"],"{score}");
    const checklist = Array.isArray(r["checklist10T"]) ? r["checklist10T"].map(s).filter(Boolean) : [];
    out.push(procedure(c,ctx,"anc-10t",`Pelayanan ANC terpadu ${s(r["visitLabel"])}`.trim(), checklist.join("; ")));
    if (s(r["tt"])) out.push(immunization(c,ctx,"tt",`Imunisasi ${s(r["tt"])}`));
    const fe = num(r["fe"]);
    if (fe !== null && fe > 0) out.push(...medication(c,ctx,"fe","Tablet tambah darah (Fe)","Sesuai catatan ANC",fe,true));
  } else if (c.service === "persalinan") {
    list(r["partograf"]).forEach((p, i) => {
      addBp(out,c,ctx,s(p["td"]),`partograf-${i+1}`);
      addNum(out,c,ctx,`partograf-${i+1}-djj`,`DJJ partograf ${s(p["kala"])} ${s(p["time"])}`.trim(),p["djj"],"{beats}/min",loinc("55283-6","Heart rate Fetus"));
      addNum(out,c,ctx,`partograf-${i+1}-pembukaan`,`Pembukaan serviks ${s(p["kala"])} ${s(p["time"])}`.trim(),p["pembukaan"],"cm");
      addText(out,c,ctx,`partograf-${i+1}-kontraksi`,`Kontraksi ${s(p["kala"])} ${s(p["time"])}`.trim(),p["kontraksi"]);
      addText(out,c,ctx,`partograf-${i+1}-penurunan`,`Penurunan kepala ${s(p["kala"])} ${s(p["time"])}`.trim(),p["penurunan"]);
    });
    out.push(procedure(c,ctx,"persalinan",s(r["deliveryType"]) || "Pelayanan persalinan",s(r["note"])));
    if (r["imd"]) out.push(procedure(c,ctx,"imd","Inisiasi Menyusu Dini (IMD)"));
  } else if (c.service === "nifas") {
    addBp(out,c,ctx,s(r["td"]));
    addNum(out,c,ctx,"suhu","Suhu tubuh ibu",r["temp"],"C",loinc("8310-5","Body temperature"),"vital-signs","Cel");
    addText(out,c,ctx,"involusi","Involusi uterus / TFU",r["tfu"]);
    addText(out,c,ctx,"lochea","Kondisi lochea",r["lochea"]);
    addText(out,c,ctx,"perineum","Kondisi luka perineum",r["perineum"]);
    addText(out,c,ctx,"asi","Status ASI / laktasi",r["asi"]);
    out.push(procedure(c,ctx,"nifas",`Kontrol nifas ${s(r["stage"])}`.trim(),s(r["note"])));
    if (r["vitA"]) out.push(...medication(c,ctx,"vitamin-a","Vitamin A 200.000 IU","Pemberian nifas",1,true));
  } else if (c.service === "kb") {
    addBp(out,c,ctx,s(r["td"]));
    addNum(out,c,ctx,"bb","Berat badan",r["bb"],"kg",loinc("29463-7","Body weight"),"vital-signs");
    addNum(out,c,ctx,"who-mec","Kategori WHO MEC",r["mecCategory"],"{category}");
    addText(out,c,ctx,"mec-alasan","Alasan WHO MEC",Array.isArray(r["mecReasons"]) ? r["mecReasons"].map(s).join("; ") : "");
    out.push(procedure(c,ctx,"kb",`${s(r["actionType"])} ${s(r["method"])}`.trim(), [s(r["note"]), s(r["mecOverrideReason"])].filter(Boolean).join(" ")));
  } else {
    list(r["vaccines"]).forEach((v, i) => out.push(immunization(c,ctx,`vaksin-${i+1}`,s(v["name"]),s(v["batch"]))));
  }
  // Lab PMB pada pasien dan tanggal yang sama ikut sebagai Observation.
  // Lab ANC yang lahir dari formulir ANC dilewati karena Hb/proteinnya
  // sudah terstruktur di atas, bukan dihitung dua kali.
  list(ctx.state["labRecords"])
    .filter((x) => s(x["patientId"]) === s(r["patientId"]) && s(x["date"]) === c.date && !(c.service === "anc" && s(x["testName"]).startsWith("Lab ANC")))
    .forEach((x, i) => addText(out,c,ctx,`lab-${s(x["id"]) || i+1}`,s(x["testName"]) || "Pemeriksaan laboratorium",x["result"],"laboratory"));
  return out;
}

export function buildFhirPayload(
  state: ClinicRecord,
  c: Candidate,
  config: SatusehatConfig,
  patientIhs = "{ihs-pasien-dari-nik}",
  encounterId = "{id-encounter}",
): { encounter: FhirResource; resources: FhirResource[] } {
  const ctx = { state, config, patientIhs, encounterId };
  const r = refs(c, ctx);
  const settings = rec(state["settings"]);
  const encounter: FhirResource = { key: "Encounter", resource: {
    resourceType: "Encounter",
    identifier: identifier("encounter", r.org, s(c.record["id"])),
    status: "finished",
    class: { system: "http://terminology.hl7.org/CodeSystem/v3-ActCode", code: "AMB", display: "ambulatory" },
    serviceType: textConcept(SERVICE_LABELS[c.service]),
    subject: r.subject,
    participant: [{ type: [{ coding: [{ system: "http://terminology.hl7.org/CodeSystem/v3-ParticipationType", code: "ATND", display: "attender" }] }], individual: r.practitioner }],
    period: { start: r.at, end: r.at },
    diagnosis: c.icd10.map((d, i) => ({
      condition: { reference: `Condition/{lokal:${d.code}}`, display: `${d.code} ${d.name}` },
      rank: i + 1,
    })),
    ...(config.locationId ? { location: [{ location: { reference: `Location/${config.locationId}`, display: s(settings["practiceName"]) } }] } : {}),
    serviceProvider: { reference: `Organization/${config.organizationId || "{organization-id}"}`, display: s(settings["practiceName"]) },
  }};
  const conditions: FhirResource[] = c.icd10.map((d) => ({ key: `Condition:${d.code}`, resource: {
    resourceType: "Condition",
    identifier: identifier("condition", r.org, `${s(c.record["id"])}-${d.code}`),
    clinicalStatus: coding("http://terminology.hl7.org/CodeSystem/condition-clinical", "active", "Active"),
    verificationStatus: coding("http://terminology.hl7.org/CodeSystem/condition-ver-status", "confirmed", "Confirmed"),
    category: [{ coding: [{ system: "http://terminology.hl7.org/CodeSystem/condition-category", code: "encounter-diagnosis", display: "Encounter Diagnosis" }] }],
    code: coding("http://hl7.org/fhir/sid/icd-10", d.code, d.name),
    subject: r.subject, encounter: r.encounter,
    onsetDateTime: r.at, recordedDate: r.at, recorder: r.practitioner, asserter: r.practitioner,
  }}));
  return { encounter, resources: [...conditions, ...clinicalResources(c, ctx)] };
}

export async function previewSatusehat(kv: Kv, token: string, key: string) {
  await sec.requireBidanSession(kv, token, "melihat payload SATUSEHAT");
  const { state, entries, config } = await loadAll(kv);
  const c = findCandidate(state, entries, key, config);
  const payload = buildFhirPayload(state, c, config);
  return {
    item: itemFor(c, config),
    payloadJson: JSON.stringify({
      catatan: "Pratinjau lokal. IHS pasien dicari dari NIK dan ID Encounter diterbitkan hanya ketika Bidan menekan kirim dengan kredensial lengkap.",
      encounter: payload.encounter.resource,
      resources: payload.resources.map((x) => x.resource),
    }, null, 2),
  };
}

// ---------------------------------------------------------- pengirim manual

export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;
// Kemenkes lambat tidak boleh menggantung invocation (audit #4).
let FETCH_TIMEOUT_MS = 15_000;
export function __setFetchTimeoutForTest(ms: number) { FETCH_TIMEOUT_MS = ms; }
async function fetchWithTimeout(fetchImpl: FetchLike, url: string, init: RequestInit): Promise<Response> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), FETCH_TIMEOUT_MS);
  try {
    return await fetchImpl(url, { ...init, signal: ctl.signal });
  } catch (err) {
    if (ctl.signal.aborted) throw new Error("SATUSEHAT tidak menjawab dalam 15 detik. Coba lagi; status antrean tersimpan.");
    throw err;
  } finally {
    clearTimeout(timer);
  }
}
const tokenCache = new Map<string, { token: string; expiresAt: number }>();
export function clearSatusehatTokenCache(): void { tokenCache.clear(); }

async function responseJson(res: Response): Promise<ClinicRecord> {
  try { return rec(await res.json()); } catch { return {}; }
}
function errorFrom(res: Response, body: ClinicRecord, what: string): Error {
  const issues = list(body["issue"]).map((x) => s(x["diagnostics"]) || s(rec(x["details"])["text"])).filter(Boolean);
  const detail = scrubDiagnostics(
    issues.join("; ") || s(body["error_description"]) || s(body["error"]) || s(body["message"]),
  );
  // NIK, secret, dan token disapu dari detail pantulan Kemenkes.
  return new Error(`${what} ditolak Kemenkes (${res.status})${detail ? `: ${detail.slice(0, 500)}` : ""}`);
}
async function accessToken(kv: Kv, config: SatusehatConfig, fetchImpl: FetchLike, force = false): Promise<string> {
  const secret = await sec.readSatusehatSecret(kv, config.environment);
  // Kunci cache terikat sidik secret: rotasi secret membuang
  // token lama dengan sendirinya, tidak menunggu kedaluwarsa.
  const cacheKey = `${config.environment}:${config.clientId}:${cyrb53(secret, 7)}`;
  const cached = tokenCache.get(cacheKey);
  if (!force && cached && cached.expiresAt > Date.now() + 30_000) return cached.token;
  const res = await fetchWithTimeout(fetchImpl, `${ENDPOINTS[config.environment].oauth}/accesstoken?grant_type=client_credentials`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: config.clientId, client_secret: secret }).toString(),
  });
  const body = await responseJson(res);
  if (!res.ok || !s(body["access_token"])) throw errorFrom(res, body, "Autentikasi OAuth2");
  const ttl = Math.max(60, num(body["expires_in"]) ?? 3600);
  tokenCache.set(cacheKey, { token: s(body["access_token"]), expiresAt: Date.now() + ttl * 1000 });
  return s(body["access_token"]);
}
async function fhirRequest(
  kv: Kv, config: SatusehatConfig, fetchImpl: FetchLike,
  method: string, path: string, body?: ClinicRecord,
): Promise<ClinicRecord> {
  const run = async (force: boolean) => {
    const token = await accessToken(kv, config, fetchImpl, force);
    return fetchWithTimeout(fetchImpl, `${ENDPOINTS[config.environment].fhir}${path}`, {
      method,
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/fhir+json", Accept: "application/fhir+json" },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  };
  let res = await run(false);
  if (res.status === 401) {
    // Token bisa kedaluwarsa di tengah antrean. Minta yang baru sekali,
    // lalu ulangi permintaan yang sama; kegagalan kedua dilaporkan jujur.
    res = await run(true);
  }
  const data = await responseJson(res);
  if (!res.ok) throw errorFrom(res, data, `${method} ${path.split("?")[0]}`);
  return data;
}
function normalizeName(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim().replace(/\s+/g, " ");
}
function patientNames(resource: ClinicRecord): string[] {
  return list(resource["name"]).map((n) => {
    const given = Array.isArray(n["given"]) ? n["given"].map(s).join(" ") : "";
    return normalizeName(s(n["text"]) || `${given} ${s(n["family"])}`);
  }).filter(Boolean);
}
/** IHS hanya dipakai bila hasil pencarian terbukti orang yang sama:
 *  identifier NIK persis sama, dan nama (bila server mengirimnya)
 *  cocok. Hasil pertama tanpa bukti, orang lain, atau lebih dari
 *  satu orang yang cocok tidak pernah dipakai diam-diam. */
async function patientIhs(
  kv: Kv, config: SatusehatConfig, fetchImpl: FetchLike,
  nik: string, patientName: string,
): Promise<string> {
  const query = new URLSearchParams({ identifier: `https://fhir.kemkes.go.id/id/nik|${nik}` });
  const bundle = await fhirRequest(kv, config, fetchImpl, "GET", `/Patient?${query.toString()}`);
  const wantedName = normalizeName(patientName);
  const matches = new Set<string>();
  for (const entry of list(bundle["entry"])) {
    const resource = rec(entry["resource"]);
    const id = s(resource["id"]);
    if (!id) continue;
    const nikMatch = list(resource["identifier"]).some((ident) => {
      const system = s(ident["system"]).toLowerCase();
      return s(ident["value"]).replace(/[\s.]/g, "") === nik
        && (!system || system.includes("nik"));
    });
    if (!nikMatch) continue;
    const names = patientNames(resource);
    if (names.length && wantedName && !names.includes(wantedName)) continue;
    matches.add(id);
  }
  if (matches.size === 1) return [...matches][0]!;
  if (matches.size > 1) {
    throw new Error("Pencarian NIK mengembalikan lebih dari satu nomor IHS yang cocok. Pengiriman berhenti agar data tidak masuk ke orang yang salah; periksa pendaftaran pasien di SATUSEHAT.");
  }
  throw new Error("Nomor IHS pasien tidak ditemukan atau hasil pencarian NIK tidak cocok NIK/nama pasien di lingkungan ini. Hasil itu tidak dipakai; periksa NIK, nama, dan status pendaftaran pasien, lalu coba lagi.");
}
function replaceLocalRefs(value: unknown, ids: Record<string, string>): unknown {
  if (typeof value === "string") {
    return value.replace(/^(MedicationRequest|Condition)\/\{lokal:([^}]+)\}$/, (_m, type: string, local: string) => {
      const id = ids[`${type}:${local}`];
      return id ? `${type}/${id}` : value;
    });
  }
  if (Array.isArray(value)) return value.map((x) => replaceLocalRefs(x, ids));
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value as ClinicRecord).map(([k, v]) => [k, replaceLocalRefs(v, ids)]));
  }
  return value;
}

const sendingKeys = new Set<string>();
const SEND_CLAIM_STALE_MS = 10 * 60_000;

export async function sendSatusehat(
  kv: Kv,
  token: string,
  key: string,
  fetchImpl: FetchLike = fetch,
) {
  const { authRaw: guardAuthRaw } = await sec.requireBidanSessionGen(kv, token, "mengirim data ke SATUSEHAT");
  const { state, entries, config } = await loadAll(kv);
  const env = config.environment;
  // Penjaga satu isolate per kunjungan+lingkungan; klaim CAS di
  // bawah penjaga lintas isolate. Kirim Sandbox dan Production
  // kunjungan yang sama tidak saling mengunci.
  const guardKey = `${key}@${env}`;
  if (sendingKeys.has(guardKey)) {
    throw new Error(`Kunjungan ini sedang dikirim ke ${envLabel(env)}. Tunggu selesai lalu periksa statusnya.`);
  }
  sendingKeys.add(guardKey);
  try {
    return await sendSatusehatInner(kv, key, fetchImpl, state, entries, config, guardAuthRaw);
  } finally {
    sendingKeys.delete(guardKey);
  }
}

async function sendSatusehatInner(
  kv: Kv,
  key: string,
  fetchImpl: FetchLike,
  state: ClinicRecord,
  entries: QueueEntry[],
  config: SatusehatConfig,
  guardAuthRaw: string,
) {
  const env = config.environment;
  const c = findCandidate(state, entries, key, config);
  const fingerprint = fingerprintOf(state, c, config);
  const slice0 = c.entry ? envSlice(c.entry, env) : undefined;
  if (derivedStatus(slice0, config, fingerprint, c.issues) === "sent") {
    return {
      item: itemFor(c, config),
      message: `Kunjungan ini sudah terkirim ke ${envLabel(env)} dengan isi yang sama dan tidak dikirim ulang.`,
    };
  }
  if (!slice0 || slice0.state === "draft") {
    throw new Error(`Masukkan kunjungan ke antrean ${envLabel(env)} dulu, baru tekan kirim.`);
  }
  if (changedSinceSent(slice0, fingerprint)
    && slice0.state !== "queued" && slice0.state !== "waiting_credentials") {
    throw new Error(
      `Isi kunjungan berubah sesudah terkirim ke ${envLabel(env)}. Masukkan ke antrean ${envLabel(env)} lagi untuk kirim ulang, supaya Encounter lama tidak tertimpa diam-diam.`,
    );
  }
  if (c.issues.length) {
    const issues = c.issues.join("; ");
    await mutateEntry(kv, key, null, env, (entry) => {
      const slice = envSlice(entry, env, true)!;
      // Bukti pernah terkirim tidak dihapus hanya karena isi
      // sekarang belum lengkap; status tetap "changed".
      if (!slice.sentFingerprint && slice.state !== "sent") slice.state = "draft";
      slice.lastError = issues;
      addHistory(slice, "not_ready", `Pengiriman ${envLabel(env)} berhenti sebelum jaringan: ${issues}`);
    }, guardAuthRaw);
    throw new Error(`Belum bisa dikirim: ${issues}.`);
  }
  if (!config.credentialsComplete) {
    await mutateEntry(kv, key, null, env, (entry) => {
      const slice = envSlice(entry, env, true)!;
      slice.state = "waiting_credentials";
      addHistory(slice, "waiting_credentials", `Tombol kirim ditekan, tetapi ${config.missing.join(", ")} belum lengkap. Tidak ada permintaan jaringan.`);
    }, guardAuthRaw);
    return {
      item: await freshItem(kv, key, config),
      message: `Masih menunggu kredensial: ${config.missing.join(", ")}. Aplikasi dan antrean tetap bisa dipakai.`,
    };
  }

  // Klaim atomik slice lingkungan ini sebelum jaringan. Di dalam
  // klaim yang sama: percobaan dihitung, sidik percobaan dicatat,
  // dan kirim-ulang atas isi berubah mengarsipkan Encounter lama
  // lalu memulai resource baru khusus lingkungan ini.
  const claim = await mutateEntry(kv, key, null, env, (entry) => {
    const slice = envSlice(entry, env, true)!;
    const claimedAt = slice.sendingAt ? Date.parse(slice.sendingAt) : NaN;
    if (Number.isFinite(claimedAt) && Date.now() - claimedAt < SEND_CLAIM_STALE_MS) {
      throw new Error(`Kunjungan ini sedang dikirim ke ${envLabel(env)}. Tunggu selesai lalu periksa statusnya.`);
    }
    if (derivedStatus(slice, config, fingerprint, []) === "sent") {
      return { alreadySent: true, resourceIds: { ...slice.resourceIds }, attempts: slice.attempts, sendingAt: "" };
    }
    if (slice.state === "draft") {
      throw new Error(`Masukkan kunjungan ke antrean ${envLabel(env)} dulu, baru tekan kirim.`);
    }
    const changed = changedSinceSent(slice, fingerprint);
    if (changed && slice.state !== "queued" && slice.state !== "waiting_credentials") {
      throw new Error(
        `Isi kunjungan berubah sesudah terkirim ke ${envLabel(env)}. Masukkan ke antrean ${envLabel(env)} lagi untuk kirim ulang.`,
      );
    }
    if (changed) {
      const oldEncounter = slice.resourceIds["Encounter"] || "";
      slice.resourceIds = {};
      slice.sentFingerprint = undefined;
      slice.resendPending = undefined;
      addHistory(slice, "changed",
        `Kirim ulang ke ${envLabel(env)} dimulai karena isi berubah${oldEncounter ? `; Encounter lama ${oldEncounter} tidak dipakai lagi dan tidak otomatis dibatalkan di Kemenkes` : ""}.`);
    }
    slice.sendingAt = nowIso();
    slice.attempts += 1;
    slice.attemptFingerprint = fingerprint;
    slice.lastError = "";
    return {
      alreadySent: false, resourceIds: { ...slice.resourceIds },
      attempts: slice.attempts, sendingAt: slice.sendingAt,
    };
  }, guardAuthRaw);
  if (claim.alreadySent) {
    return {
      item: await freshItem(kv, key, config),
      message: `Kunjungan ini sudah terkirim ke ${envLabel(env)} dengan isi yang sama dan tidak dikirim ulang.`,
    };
  }
  const resourceIds: Record<string, string> = { ...claim.resourceIds };
  const persistResource = async (resourceKey: string, id: string) => {
    resourceIds[resourceKey] = id;
    await mutateEntry(kv, key, null, env, (entry) => {
      const slice = envSlice(entry, env, true)!;
      if (slice.sendingAt !== claim.sendingAt) throw new SendAborted();
      slice.resourceIds[resourceKey] = id;
    }, guardAuthRaw);
  };
  try {
    if ((await kv.read(sec.KEYS.auth)) !== guardAuthRaw) throw new SendAborted();
    const ihs = await patientIhs(
      kv, config, fetchImpl,
      s(c.patient?.["nik"]).replace(/[\s.]/g, ""), s(c.patient?.["name"]),
    );
    let encounterId = resourceIds["Encounter"] || "";
    if (!encounterId) {
      const initial = buildFhirPayload(state, c, config, ihs);
      const encounter = { ...initial.encounter.resource };
      delete encounter["diagnosis"];
      const created = await fhirRequest(kv, config, fetchImpl, "POST", "/Encounter", encounter);
      encounterId = s(created["id"]);
      if (!encounterId) throw new Error("Kemenkes menerima Encounter tanpa mengembalikan ID.");
      await persistResource("Encounter", encounterId);
    }
    const payload = buildFhirPayload(state, c, config, ihs, encounterId);
    for (const item of payload.resources) {
      if (resourceIds[item.key]) continue;
      const type = s(item.resource["resourceType"]);
      const body = rec(replaceLocalRefs(item.resource, resourceIds));
      const created = await fhirRequest(kv, config, fetchImpl, "POST", `/${type}`, body);
      const id = s(created["id"]);
      if (!id) throw new Error(`Kemenkes menerima ${type} tanpa mengembalikan ID.`);
      // Simpan setiap keberhasilan secara sempit. Coba ulang sesudah
      // putus melanjutkan resource yang belum ada di lingkungan ini,
      // tanpa menimpa status kunjungan/lingkungan lain.
      await persistResource(item.key, id);
    }
    if (!resourceIds["EncounterDiagnosis"]) {
      const encounter = rec(replaceLocalRefs(
        { ...payload.encounter.resource, id: encounterId }, resourceIds,
      ));
      await fhirRequest(kv, config, fetchImpl, "PUT", `/Encounter/${encodeURIComponent(encounterId)}`, encounter);
      await persistResource("EncounterDiagnosis", encounterId);
    }
    await mutateEntry(kv, key, null, env, (entry) => {
      const slice = envSlice(entry, env, true)!;
      if (slice.sendingAt !== claim.sendingAt) throw new SendAborted();
      slice.state = "sent";
      slice.sendingAt = "";
      slice.sentFingerprint = fingerprint;
      slice.attemptFingerprint = fingerprint;
      slice.resendPending = undefined;
      slice.lastError = "";
      addHistory(slice, "sent", `Terkirim manual ke ${envLabel(env)}; Encounter ${encounterId}.`);
    }, guardAuthRaw);
    const audited = await sec.appendServerAuditGuarded(
      kv, "Bridging", "Kirim SATUSEHAT Berhasil",
      `${SERVICE_LABELS[c.service]} ${s(c.patient?.["noRM"])} ${c.date} ke ${env}; Encounter ${encounterId}; percobaan ${claim.attempts}`,
      [{ key: sec.KEYS.auth, expected: guardAuthRaw }],
    );
    if (!audited) throw new SendAborted();
    return { item: await freshItem(kv, key, config), message: `Terkirim ke ${envLabel(env)} SATUSEHAT.` };
  } catch (err) {
    if (err instanceof SendAborted) throw err;
    const secretValue = await sec.readSatusehatSecret(kv, env).catch(() => "");
    const lastError = scrubDiagnostics(
      err instanceof Error ? err.message : "Pengiriman gagal tanpa keterangan.",
      [secretValue, s(c.patient?.["nik"]).replace(/[\s.]/g, "")],
    );
    try {
      await mutateEntry(kv, key, null, env, (entry) => {
        const slice = envSlice(entry, env, true)!;
        if (slice.sendingAt !== claim.sendingAt) throw new SendAborted();
        slice.state = "failed";
        slice.sendingAt = "";
        slice.lastError = lastError;
        addHistory(slice, "failed", lastError);
      }, guardAuthRaw);
    } catch (finalizeErr) {
      if (finalizeErr instanceof SendAborted) throw finalizeErr;
      // Pencatatan gagal biasa tidak menelan galat kirim aslinya.
    }
    const audited = await sec.appendServerAuditGuarded(
      kv, "Bridging", "Kirim SATUSEHAT Gagal",
      `${SERVICE_LABELS[c.service]} ${s(c.patient?.["noRM"])} ${c.date} ke ${env}; percobaan ${claim.attempts}; ${lastError}`,
      [{ key: sec.KEYS.auth, expected: guardAuthRaw }],
    );
    if (!audited) throw new SendAborted();
    return { item: await freshItem(kv, key, config), message: `Gagal: ${lastError}` };
  }
}

export async function sendSatusehatQueue(kv: Kv, token: string, fetchImpl: FetchLike = fetch) {
  await sec.requireBidanSessionGen(kv, token, "mengirim antrean SATUSEHAT");
  // Kandidat lengkap langsung dari sumber, BUKAN status terpotong 300.
  const { state, entries, config } = await loadAll(kv);
  const allKeys = candidates(state, entries, config)
    .map((c) => itemFor(c, config))
    .filter((x) => x.status === "queued" || x.status === "waiting_credentials" || x.status === "failed")
    .map((x) => x.key);
  const keys = allKeys.slice(0, 5); // batas subrequest Workers Free; "changed" tidak ikut
  let subrequests = 0;
  const countedFetch: FetchLike = (url, init) => {
    subrequests += 1;
    return fetchImpl(url, init);
  };
  let attempted = 0, sent = 0, failed = 0, waiting = 0;
  for (let i = 0; i < keys.length; i++) {
    if (i > 0 && subrequests >= 32) break;
    const key = keys[i]!;
    attempted += 1;
    try {
      const result = await sendSatusehat(kv, token, key, countedFetch);
      if (result.item.status === "sent") sent++;
      else if (result.item.status === "waiting_credentials") waiting++;
      else failed++;
    } catch (err) {
      if (err instanceof SendAborted) throw err; // reset/ganti PIN: berhenti
      failed++; // error per-item: lanjut item berikutnya
    }
  }
  return { attempted, sent, failed, waiting, remaining: Math.max(0, allKeys.length - attempted) };
}

// Dipakai uji lokal untuk membentuk kandidat yang sama persis dengan jalur
// produksi tanpa membuka data klinik lewat aksi tambahan.
export function candidatesForTest(state: ClinicRecord, entries: QueueEntry[] = []) {
  return candidates(state, entries);
}
