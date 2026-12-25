// Aplikasi Bidan TPMB: PORT SETIA dari aplikasi TPMB Pribadi
// (~/workspace/klinikos-clone-tpmb/app, dibangun agy, tahap 1-4).
//
// Berkas ini hanya menyediakan kerangka DOM yang sama persis dengan
// index.html sumber (sidebar, topbar, modal, toast, area cetak) lalu
// memuat modul-modul sumber di client/src/legacy/ dengan urutan yang sama
// seperti tag <script> sumber: data-ref, qr, store, app, modules-clinical,
// modules-kb-imun, modules-extra-clinical, modules-reports-letters,
// modules-tahap4. Seluruh tampilan & perilaku dirender oleh modul sumber.
//
// Penyesuaian fungsionalnya lapisan penyimpanan dan, sejak 20 Des 2026,
// keamanan server. PIN diverifikasi server sebelum data klinik diminta:
// berkas ini menampilkan layar kunci, menukar PIN dengan token sesi server,
// dan baru memuat modul klinik sesudah server menerima sesi itu. Halaman
// #booking/#display berjalan tanpa sesi, tetapi hanya berbicara ke aksi
// publik sempit di server dan tidak pernah menerima state klinik. State
// klinik disambungkan ke store sumber lewat window.__TPMB_LOAD_STATE__ /
// window.__TPMB_SAVE_STATE__ menggantikan localStorage; setiap saveState()
// diteruskan (debounce) ke aksi saveAppState bersama token sesi dan nomor
// versi state, jadi simpan dari tab basi ditolak jujur, bukan menimpa.
//
// Keadaan simpan dan muat dibuat jujur pada 20 Des 2026 (perbaikan audit
// Impeccable + anti-slop R-27). Sebelumnya kegagalan server ditelan
// diam-diam: toast "tersimpan" tetap muncul padahal data tidak pernah
// sampai, dan kegagalan muat diam-diam membuka aplikasi dengan state
// kosong. Sekarang:
//   - Indikator di topbar selalu menunjukkan Menyimpan / Tersimpan /
//     Gagal simpan / Tidak terhubung.
//   - Toast sukses ditahan sampai server benar-benar menerima state yang
//     menyertainya. Bila server gagal, toast sukses itu dibuang dan yang
//     tampil adalah spanduk galat dengan tombol Coba lagi.
//   - Gagal muat menampilkan layar galat dengan tombol Coba lagi; modul
//     sumber tidak pernah dibuka di atas state kosong karangan.

import { useEffect, useRef, useState } from "react";
import { api } from "./api";

// Pengganti makro actionFields SDK Space (tidak ada di Cloudflare):
// hanya atribut name kolom kredensial, tanpa perilaku lain.
const FIELDS = {
  recoverPin: { code: { name: "recovery-code" } },
  setupFirstPin: { pin: { name: "pin" } },
};
import { iconSvg } from "./icons";

declare global {
  interface Window {
    __TPMB_LOAD_STATE__?: () => string | null;
    __TPMB_SAVE_STATE__?: (json: string) => void;
    /** Kirim state tertunda sekarang juga; true bila server menerimanya. */
    __TPMB_FLUSH_SAVE__?: () => Promise<boolean>;
    /** Ganti snapshot antrean simpan (rollback surat) tanpa mengirim. */
    __TPMB_REPLACE_PENDING__?: (json: string) => void;
    /** Gerbang toast: toast sukses menunggu bukti simpan dari server. */
    __TPMB_GATE_TOAST__?: (type: string, render: () => void) => void;
    __TPMB_ICON__?: (name: string, extra?: string) => string;
    __TPMB_SET_SATUSEHAT_SECRET__?: (
      secret: string,
      environment?: "sandbox" | "production",
    ) => Promise<{ secretSet: boolean; masked: string }>;
    /** Peran dari sesi server; "" pada halaman publik tanpa login. */
    __TPMB_ROLE__?: string;
    __TPMB_LOGOUT__?: () => Promise<void>;
    __TPMB_SET_PIN__?: (
      target: "bidan" | "asisten",
      pin: string,
    ) => Promise<{ hasBidan: boolean; hasAsisten: boolean }>;
    __TPMB_CREATE_RECOVERY__?: () => Promise<{ code: string }>;
    __TPMB_RESET_DATA__?: () => Promise<{ version: number }>;
    __TPMB_RESTORE_STATE__?: (
      stateJson: string,
    ) => Promise<{ version: number; patients: number }>;
    __TPMB_PUBLIC_BOOKING__?: (date: string) => Promise<unknown>;
    __TPMB_SUBMIT_BOOKING__?: (input: {
      name: string; phone: string; date: string;
      time: string; note: string; website: string;
      'cf-turnstile-response'?: string;
    }) => Promise<unknown>;
    __TPMB_PUBLIC_DISPLAY__?: (date: string) => Promise<unknown>;
    __TPMB_SATUSEHAT__?: {
      status: () => Promise<unknown>;
      saveConfig: (input: Record<string, string>) => Promise<unknown>;
      savePreparation: (key: string, time: string, icd10: unknown[]) => Promise<unknown>;
      queue: (key: string) => Promise<unknown>;
      unqueue: (key: string) => Promise<unknown>;
      preview: (key: string) => Promise<unknown>;
      send: (key: string) => Promise<unknown>;
      sendQueue: () => Promise<unknown>;
    };
  }
}

// Label 20 menu tidak berubah sepatah kata pun dari sumber; yang berganti
// hanya tandanya, dari emoji menjadi ikon SVG satu set (icons.ts).
const NAV_GROUPS: {
  label: string;
  items: { tab: string; label: string; icon: string }[];
}[] = [
  {
    label: "Operasional",
    items: [
      { tab: "beranda", label: "Beranda", icon: "home" },
      { tab: "antrean", label: "Antrean Harian", icon: "ticket" },
      { tab: "pasien", label: "Data Pasien", icon: "pasien" },
    ],
  },
  {
    label: "Pelayanan Klinis Bidan",
    items: [
      { tab: "workstation", label: "Workstation SOAP", icon: "stethoscope" },
      { tab: "anc", label: "ANC (10T & KSPR)", icon: "anc" },
      { tab: "persalinan", label: "Persalinan & Partograf", icon: "bayi" },
      { tab: "nifas", label: "Nifas & BBL", icon: "botol" },
      { tab: "kb", label: "KB & WHO MEC", icon: "pil" },
      { tab: "imunisasi", label: "Imunisasi & Stunting", icon: "suntik" },
      { tab: "lab", label: "Lab PMB (8 Tes)", icon: "lab" },
      { tab: "usg", label: "USG Kebidanan", icon: "usg" },
      { tab: "iva_sadanis", label: "IVA & SADANIS", icon: "pita" },
      { tab: "wellness", label: "Baby Spa & Home Care", icon: "spa" },
    ],
  },
  {
    label: "Penunjang & Administrasi",
    items: [
      { tab: "farmasi", label: "Farmasi (FEFO)", icon: "farmasi" },
      { tab: "kasir", label: "Kasir & Tagihan", icon: "kasir" },
      { tab: "laporan", label: "Laporan (7 CSV)", icon: "laporan" },
      { tab: "surat", label: "Suite Surat Cetak", icon: "surat" },
      { tab: "audit", label: "Riwayat / Audit", icon: "riwayat" },
      { tab: "bridging", label: "Bridging", icon: "bridging" },
      { tab: "pengaturan", label: "Pengaturan Praktik", icon: "pengaturan" },
    ],
  },
];

type SaveKind = "saved" | "saving" | "failed" | "offline";

const SAVE_LABEL: Record<SaveKind, string> = {
  saved: "Tersimpan",
  saving: "Menyimpan…",
  failed: "Gagal simpan",
  offline: "Tidak terhubung",
};

let bootStarted = false;

/** Rangka muat yang meniru susunan Beranda, bukan teks di layar polos. */
function Skeleton() {
  return (
    <div className="skeleton-screen no-print" aria-busy="true">
      <p className="visually-hidden" role="status">
        Memuat data TPMB…
      </p>
      <div className="skeleton-shell" aria-hidden="true">
        <div className="skeleton-sidebar">
          <div className="skeleton-block skeleton-brand" />
          {Array.from({ length: 9 }).map((_, i) => (
            <div key={i} className="skeleton-block skeleton-nav" />
          ))}
        </div>
        <div className="skeleton-main">
          <div className="skeleton-block skeleton-title" />
          <div className="skeleton-stats">
            <div className="skeleton-block skeleton-stat skeleton-stat-primary" />
            <div className="skeleton-block skeleton-stat" />
            <div className="skeleton-block skeleton-stat" />
            <div className="skeleton-block skeleton-stat" />
          </div>
          <div className="skeleton-cards">
            <div className="skeleton-card">
              <div className="skeleton-block skeleton-line skeleton-line-short" />
              <div className="skeleton-block skeleton-line" />
              <div className="skeleton-block skeleton-line" />
              <div className="skeleton-block skeleton-line skeleton-line-mid" />
            </div>
            <div className="skeleton-card">
              <div className="skeleton-block skeleton-line skeleton-line-short" />
              <div className="skeleton-block skeleton-line" />
              <div className="skeleton-block skeleton-line skeleton-line-mid" />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

type Bootstrap = {
  authConfigured: boolean;
  hasBidan: boolean;
  hasAsisten: boolean;
  hasRecovery: boolean;
  setupTokenRequired?: boolean;
  practiceName: string;
  bidanName: string;
};

// Keterangan layar kunci (nama praktik/bidan, PIN terpasang) bukan rahasia:
// server memang mengirimnya ke siapa pun yang membuka layar kunci. Ia
// di-cache supaya kartu kunci tampil seketika saat kembali dari halaman
// booking (jalur itu memuat ulang halaman), bukan didahului rangka siluet
// aplikasi selama keterangan diambil ulang. Cache hanya dipakai untuk
// cat pertama; keterangan segar tetap diambil dan menimpanya. Cache yang
// menyatakan PIN belum terpasang tidak pernah dipakai, supaya layar
// penyiapan pertama tidak berkedip sesudah PIN dibuat.
const BOOTSTRAP_CACHE_KEY = "tpmb_bootstrap_v1";

function readCachedBootstrap(): Bootstrap | null {
  try {
    const raw = localStorage.getItem(BOOTSTRAP_CACHE_KEY);
    if (!raw) return null;
    const info = JSON.parse(raw) as Partial<Bootstrap>;
    if (info.authConfigured !== true) return null;
    return {
      authConfigured: true,
      hasBidan: Boolean(info.hasBidan),
      hasAsisten: Boolean(info.hasAsisten),
      hasRecovery: Boolean(info.hasRecovery),
      setupTokenRequired: Boolean(info.setupTokenRequired),
      practiceName: typeof info.practiceName === "string" ? info.practiceName : "",
      bidanName: typeof info.bidanName === "string" ? info.bidanName : "",
    };
  } catch {
    return null;
  }
}

function cacheBootstrap(info: Bootstrap) {
  if (!info.authConfigured) return;
  try {
    localStorage.setItem(BOOTSTRAP_CACHE_KEY, JSON.stringify(info));
  } catch {
    /* cache hanya pemulus transisi, bukan syarat masuk */
  }
}

/**
 * Penanda muat yang menyatu dengan layar kunci: kartu kunci yang sama,
 * bukan siluet menu/kartu aplikasi. Hanya tampil pada kunjungan pertama
 * (belum ada cache keterangan) selama keterangan diambil dari server.
 */
function LockLoading() {
  return (
    <div className="auth-screen no-print" aria-busy="true">
      <div className="lock-card">
        <div className="lock-brand">
          <div className="brand-badge" aria-hidden="true">TPMB</div>
          <div>
            <h2>Aplikasi Bidan TPMB</h2>
            <p className="visually-hidden" role="status">Memuat layar masuk…</p>
          </div>
        </div>
        <div className="lock-skeleton" aria-hidden="true">
          <div className="skeleton-block public-skeleton-input" />
          <div className="skeleton-block public-skeleton-input" />
          <div className="skeleton-block public-skeleton-button" />
        </div>
      </div>
    </div>
  );
}

/**
 * Skeleton halaman publik: siluet kartu booking/display itu sendiri
 * selama jadwal/antrean diambil, bukan teks muat di atas halaman dan
 * bukan siluet menu aplikasi (keluhan pemilik 20 Des 2026 malam).
 */
function PublicSkeleton({ kind }: { kind: "booking" | "display" }) {
  if (kind === "display") {
    return (
      <div className="display-screen no-print" aria-busy="true">
        <p className="visually-hidden" role="status">Memuat layar antrean…</p>
        <div className="public-skeleton-head" aria-hidden="true">
          <div className="skeleton-block public-skeleton-title" />
          <div className="skeleton-block skeleton-line skeleton-line-mid" />
        </div>
        <div className="public-skeleton-display" aria-hidden="true">
          <div className="public-skeleton-now">
            <div className="skeleton-block skeleton-line skeleton-line-short" />
            <div className="skeleton-block public-skeleton-number" />
            <div className="skeleton-block skeleton-line skeleton-line-mid" />
          </div>
          <div className="public-skeleton-rows">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="skeleton-block public-skeleton-row" />
            ))}
          </div>
        </div>
      </div>
    );
  }
  return (
    <div className="public-wrap no-print" aria-busy="true">
      <div className="public-card public-skeleton">
        <p className="visually-hidden" role="status">Memuat halaman booking…</p>
        <div className="public-skeleton-head" aria-hidden="true">
          <div className="skeleton-block public-skeleton-badge" />
          <div className="skeleton-block public-skeleton-title" />
          <div className="skeleton-block skeleton-line skeleton-line-mid" />
          <div className="skeleton-block skeleton-line" />
        </div>
        <div className="public-skeleton-fields" aria-hidden="true">
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="public-skeleton-field">
              <div className="skeleton-block public-skeleton-label" />
              <div className="skeleton-block public-skeleton-input" />
            </div>
          ))}
        </div>
        <div className="public-skeleton-field" aria-hidden="true">
          <div className="skeleton-block public-skeleton-label" />
          <div className="skeleton-block public-skeleton-textarea" />
        </div>
        <div className="skeleton-block public-skeleton-button" aria-hidden="true" />
      </div>
    </div>
  );
}

/**
 * Layar kunci. PIN dikirim ke server untuk diverifikasi di sana;
 * peramban tidak pernah menerima hash PIN dan aplikasi klinik tidak
 * dimuat sama sekali sebelum server menerima PIN itu. Tiga keadaannya:
 * masuk biasa, penyiapan PIN pertama (hanya saat belum ada PIN), dan
 * pemulihan dengan kode pemilik.
 */
function AuthScreen({
  info,
  onSession,
}: {
  info: Bootstrap;
  onSession: (token: string) => void;
}) {
  const [mode, setMode] = useState<"login" | "recovery">("login");
  const [role, setRole] = useState<"bidan" | "asisten">(
    info.hasBidan || !info.hasAsisten ? "bidan" : "asisten",
  );
  const [pin, setPin] = useState("");
  const [pinAgain, setPinAgain] = useState("");
  const [setupToken, setSetupToken] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  // Token sesi pemulihan terbatas: hanya untuk memasang PIN baru,
  // tidak pernah dipakai membuka aplikasi. Disimpan di layar ini saja
  // supaya kegagalan jaringan di langkah kedua bisa dicoba lagi
  // tanpa menghanguskan kode pemulihan sekali lagi.
  const [recoveryToken, setRecoveryToken] = useState("");
  const [recoveryDone, setRecoveryDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const setup = !info.authConfigured;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setNotice("");
    if (setup && info.setupTokenRequired && !setupToken.trim()) {
      setError("Token penyiapan awal wajib diisi.");
      return;
    }
    if ((setup || mode === "recovery") && pin !== pinAgain) {
      setError("PIN dan ulangannya tidak sama.");
      return;
    }
    // PIN baru diperiksa bentuknya sebelum kode pemulihan dipakai,
    // supaya kode sekali pakai tidak hangus untuk PIN yang ditolak.
    if ((setup || mode === "recovery") && (pin.trim().length < 6 || pin.trim().length > 64)) {
      setError("PIN minimal 6 karakter dan maksimal 64 karakter.");
      return;
    }
    setBusy(true);
    try {
      if (!setup && mode === "recovery") {
        let token = recoveryToken;
        if (!token) {
          const res = await api.recoverPin({ code });
          token = res.token;
          setRecoveryToken(token);
        }
        await api.setPin({ token, target: "bidan", pin });
        // PIN terpasang dan sesi pemulihan sudah mati: wajib masuk
        // normal dengan PIN baru, bukan langsung membuka aplikasi.
        setRecoveryToken("");
        setRecoveryDone(true);
        setCode("");
        setPin("");
        setPinAgain("");
        setRole("bidan");
        setMode("login");
        setNotice("PIN Bidan baru sudah terpasang. Masuk lagi dengan PIN baru Anda.");
        setBusy(false);
        return;
      }
      const res = setup
        ? await api.setupFirstPin(info.setupTokenRequired ? { pin, setupToken } : { pin })
        : await api.login({ role, pin });
      onSession(res.token);
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : "Tidak terhubung. Periksa koneksi lalu coba lagi.";
      if (mode === "recovery" && recoveryToken && message.includes("Sesi tidak berlaku")) {
        setRecoveryToken("");
      }
      setError(message);
      setBusy(false);
    }
  };

  return (
    <div className="auth-screen no-print">
      <div className="lock-card">
        <div className="lock-brand">
          <div className="brand-badge" aria-hidden="true">TPMB</div>
          <div>
            <h2>{info.practiceName}</h2>
            <p className="text-muted">
              {info.bidanName ? `Bidan ${info.bidanName}` : "Aplikasi Praktik Mandiri Bidan"}
            </p>
          </div>
        </div>
        <div className="alert alert-info mt-12">
          {setup
            ? "Penyiapan pertama: buat PIN Bidan Pemilik. Data klinik hanya dibuka sesudah PIN yang benar masuk."
            : mode === "recovery"
              ? "Masukkan kode pemulihan pemilik dan PIN Bidan yang baru. Kode hanya bisa dipakai sekali. Sesudah PIN terpasang, masuk lagi dengan PIN baru itu; buat kode baru di Pengaturan sesudah masuk."
              : "Aplikasi terkunci. Pilih peran dan masukkan PIN untuk masuk."}
        </div>
        {notice && (
          <div className="alert alert-success mt-12" role="status">
            {notice}
          </div>
        )}
        <form onSubmit={(e) => void submit(e)}>
          {!setup && mode === "login" && (
            <div className="form-group">
              <label htmlFor="unlock-role">Peran Pengguna</label>
              <select
                id="unlock-role"
                value={role}
                onChange={(e) => setRole(e.target.value as "bidan" | "asisten")}
              >
                {info.hasBidan && <option value="bidan">Bidan Pemilik (Akses Penuh)</option>}
                {info.hasAsisten && <option value="asisten">Asisten / Admin (Terbatas)</option>}
              </select>
            </div>
          )}
          {setup && info.setupTokenRequired && (
            <div className="form-group">
              <label htmlFor="setup-token">Token Penyiapan Awal</label>
              <input
                type="password"
                id="setup-token"
                autoComplete="off"
                placeholder="Masukkan token penyiapan..."
                value={setupToken}
                onChange={(e) => setSetupToken(e.target.value)}
              />
            </div>
          )}
          {mode === "recovery" && !setup && (
            <div className="form-group">
              <label htmlFor="recovery-code">Kode Pemulihan</label>
              <input
                type="text"
                id="recovery-code"
                {...FIELDS.recoverPin.code}
                autoComplete="off"
                placeholder="XXXX-XXXX-XXXX-XXXX"
                value={code}
                onChange={(e) => setCode(e.target.value)}
              />
            </div>
          )}
          <div className="form-group">
            <label htmlFor="unlock-pin">
              {setup || mode === "recovery" ? "PIN Bidan Baru (minimal 6 karakter)" : "PIN Akses"}
            </label>
            <input
              type="password"
              id="unlock-pin"
              {...FIELDS.setupFirstPin.pin}
              autoComplete={setup || mode === "recovery" ? "new-password" : "current-password"}
              placeholder="Masukkan PIN..."
              autoFocus
              value={pin}
              onChange={(e) => setPin(e.target.value)}
            />
          </div>
          {(setup || mode === "recovery") && (
            <div className="form-group">
              <label htmlFor="unlock-pin-again">Ulangi PIN</label>
              <input
                type="password"
                id="unlock-pin-again"
                {...FIELDS.setupFirstPin.pin}
                autoComplete="new-password"
                placeholder="Ulangi PIN yang sama..."
                value={pinAgain}
                onChange={(e) => setPinAgain(e.target.value)}
              />
            </div>
          )}
          {error && (
            <div className="alert alert-danger" role="alert">
              {error}
            </div>
          )}
          <button type="submit" className="btn btn-primary u-full" disabled={busy}>
            <span dangerouslySetInnerHTML={{ __html: iconSvg("kunci-buka") }} />
            {busy
              ? "Memeriksa PIN…"
              : setup
                ? "Buat PIN dan Masuk"
                : mode === "recovery"
                  ? "Pasang PIN Baru"
                  : "Buka Kunci Aplikasi"}
          </button>
        </form>
        {!setup && !recoveryDone && (
          <div className="lock-links">
            {mode === "login" ? (
              <button
                type="button"
                className="lock-text-link"
                onClick={() => { setMode("recovery"); setError(""); setNotice(""); setRecoveryToken(""); setPin(""); setPinAgain(""); }}
              >
                Lupa PIN? Pakai kode pemulihan
              </button>
            ) : (
              <button
                type="button"
                className="lock-text-link"
                onClick={() => { setMode("login"); setError(""); setNotice(""); setRecoveryToken(""); setPin(""); }}
              >
                Kembali ke layar masuk
              </button>
            )}
          </div>
        )}
        <div className="lock-links">
          <a href="#booking" className="btn btn-sm btn-secondary">
            <span dangerouslySetInnerHTML={{ __html: iconSvg("kalender") }} /> Halaman Booking Pasien
          </a>
          <a href="#display" className="btn btn-sm btn-secondary">
            <span dangerouslySetInnerHTML={{ __html: iconSvg("layar") }} /> Layar Antrean TV
          </a>
        </div>
      </div>
    </div>
  );
}

export function App() {
  const [ready, setReady] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [bootError, setBootError] = useState("");
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [saveKind, setSaveKind] = useState<SaveKind>("saved");
  const [bannerDismissed, setBannerDismissed] = useState(false);
  // Cat pertama layar kunci dari cache keterangan (bila ada dan tidak ada
  // sesi tersimpan yang sedang dimuat): kembali dari booking langsung
  // bertemu kartu kunci, tanpa rangka siluet di antaranya.
  const [authInfo, setAuthInfo] = useState<Bootstrap | null>(() => {
    if (window.location.hash === "#booking" || window.location.hash === "#display") return null;
    try {
      if (sessionStorage.getItem("tpmb_server_session_v1")) return null;
    } catch { /* abaikan */ }
    return readCachedBootstrap();
  });
  const authInfoRef = useRef(authInfo);
  authInfoRef.current = authInfo;
  // Cangkang aplikasi hanya tampil sesudah sesi klinik benar-benar siap.
  // "ready" saja tidak cukup: modul legacy juga dimuat untuk halaman
  // publik tanpa sesi, dan cangkang yang tampil sesaat saat pindah dari
  // booking ke login adalah kedip menu yang dikeluhkan pemilik.
  const [clinicReady, setClinicReady] = useState(false);
  // Rangka siluet hanya untuk memuat data klinik sesudah sesi dikenal
  // (token tersimpan atau PIN baru diterima), bukan untuk mengambil
  // keterangan layar kunci yang ringan.
  const [clinicLoading, setClinicLoading] = useState(false);
  const [saveConflict, setSaveConflict] = useState(false);
  const [saveMessage, setSaveMessage] = useState("");
  const [pendingBookings, setPendingBookings] = useState(0);
  // Rute publik (#booking/#display) adalah halaman mandiri: cangkang
  // aplikasi (sidebar 20 menu + topbar) tidak boleh pernah tampil di sana,
  // termasuk sesudah gulir ke bawah. Keadaan ini milik React supaya
  // render ulang tidak menimpa class hidden yang dipasang modul legacy
  // (penyebab menu aplikasi tampil di bawah kartu booking, 20 Des 2026).
  const [publicRoute, setPublicRoute] = useState(
    () => window.location.hash === "#booking" || window.location.hash === "#display",
  );
  const [publicKind, setPublicKind] = useState<"booking" | "display">(
    () => (window.location.hash === "#display" ? "display" : "booking"),
  );
  useEffect(() => {
    const sync = () => {
      setPublicRoute(window.location.hash === "#booking" || window.location.hash === "#display");
      if (window.location.hash === "#display") setPublicKind("display");
      else if (window.location.hash === "#booking") setPublicKind("booking");
    };
    window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
  }, []);
  const onSessionRef = useRef<(token: string) => void>(() => {});
  const bootedRef = useRef(false);
  const retrySaveRef = useRef<() => void>(() => {});
  const retryBootRef = useRef<() => void>(() => {});

  // Drawer HP: handler buka/tutup tetap milik modul sumber (toggle class
  // "open" di legacy/app.ts, navigasi menutupnya lagi). Di sini hanya
  // ditambahkan pelengkap aksesibilitas & sentuh yang tidak mengubah logika
  // itu, mengikuti Modern Web Guidance (Google Chrome, panduan
  // navigation-drawer + responsive-table, dipatok @1.0.2): drawer ditutup
  // dengan mengetuk backdrop, tombol tutup di dalam panel, Escape, atau
  // menggesernya keluar; isi di belakang drawer dibuat inert selama
  // terbuka; fokus pindah masuk lalu kembali ke hamburger; aria-expanded
  // mengikuti keadaan. Tanpa scrim, drawer yang terbuka menutupi tombol
  // hamburger sehingga di HP ia tak bisa ditutup kecuali memilih menu.
  // Varian <dialog>/scroll-snap dari panduan itu tidak dipakai karena akan
  // mengganti mekanisme sidebar yang sudah berjalan (safe-ui-ux: EXISTING
  // → PRESERVE) dan sidebar ini juga tampil tetap di desktop.
  useEffect(() => {
    const sidebar = document.getElementById("sidebar");
    if (!sidebar) return;
    const narrow = () => window.matchMedia("(max-width: 900px)").matches;
    let wasOpen = false;
    const sync = () => {
      const open = sidebar.classList.contains("open");
      setSidebarOpen(open);
      const main = document.querySelector<HTMLElement>(".main-wrapper");
      if (main) main.inert = open && narrow();
      if (open && !wasOpen && narrow()) {
        document
          .getElementById("btn-close-sidebar")
          ?.focus({ preventScroll: true });
      } else if (!open && wasOpen && narrow() && sidebar.contains(document.activeElement)) {
        document.getElementById("btn-toggle-sidebar")?.focus({ preventScroll: true });
      }
      wasOpen = open;
    };
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(sidebar, { attributes: true, attributeFilter: ["class"] });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && sidebar.classList.contains("open")) {
        sidebar.classList.remove("open");
      }
    };
    document.addEventListener("keydown", onKey);
    // Geser drawer ke kiri untuk menutup. Ambangnya besar dan harus jauh
    // lebih mendatar daripada menurun, supaya scroll 20 menu tidak pernah
    // salah terbaca sebagai geseran penutup.
    let startX = 0;
    let startY = 0;
    const onTouchStart = (e: TouchEvent) => {
      startX = e.touches[0]?.clientX ?? 0;
      startY = e.touches[0]?.clientY ?? 0;
    };
    const onTouchEnd = (e: TouchEvent) => {
      const dx = (e.changedTouches[0]?.clientX ?? startX) - startX;
      const dy = (e.changedTouches[0]?.clientY ?? startY) - startY;
      if (dx < -60 && Math.abs(dx) > Math.abs(dy) * 1.5) {
        sidebar.classList.remove("open");
      }
    };
    sidebar.addEventListener("touchstart", onTouchStart, { passive: true });
    sidebar.addEventListener("touchend", onTouchEnd, { passive: true });
    const onResize = () => sync();
    window.addEventListener("resize", onResize);
    return () => {
      observer.disconnect();
      document.removeEventListener("keydown", onKey);
      sidebar.removeEventListener("touchstart", onTouchStart);
      sidebar.removeEventListener("touchend", onTouchEnd);
      window.removeEventListener("resize", onResize);
    };
  }, []);

  // Tabel lebar scroll di dalam kartunya sendiri (Modern Web Guidance,
  // responsive-table + form-factor-adaptation): wadahnya diberi tabindex,
  // role, dan nama dari judul kartunya supaya scroll itu juga terjangkau
  // keyboard, bukan hanya jari. Modul sumber merender tabelnya sendiri,
  // jadi penandaan ini mengikuti render mereka.
  useEffect(() => {
    const annotate = (root: ParentNode) => {
      root.querySelectorAll<HTMLElement>(".table-wrap:not([tabindex])").forEach((wrap) => {
        wrap.tabIndex = 0;
        wrap.setAttribute("role", "region");
        const title = wrap
          .closest(".card, .modal-box, .public-card")
          ?.querySelector(".card-title, h2, h3")
          ?.textContent?.trim();
        wrap.setAttribute("aria-label", title ? `Tabel ${title}` : "Tabel data");
      });
      // Kolom berkepala "Aksi" ditandai supaya CSS layar sempit bisa
      // menempelkannya di kanan: tombol aksi selalu terjangkau jari
      // tanpa menggeser tabel dulu (uji klik 20 Des 2026).
      root.querySelectorAll<HTMLTableElement>("table:not([data-action-col])").forEach((table) => {
        const heads = Array.from(table.querySelectorAll("thead th"));
        const idx = heads.findIndex((th) => th.textContent?.trim() === "Aksi");
        table.dataset.actionCol = idx >= 0 ? String(idx) : "none";
        if (idx < 0) return;
        heads[idx]?.classList.add("action-col");
        table.querySelectorAll("tbody tr").forEach((tr) => {
          tr.children[idx]?.classList.add("action-col");
        });
      });
    };
    const roots = ["main-content", "modal-body", "public-view"]
      .map((id) => document.getElementById(id))
      .filter((el): el is HTMLElement => Boolean(el));
    const observer = new MutationObserver(() => roots.forEach(annotate));
    roots.forEach((el) => {
      annotate(el);
      observer.observe(el, { childList: true, subtree: true });
    });
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (bootedRef.current || bootStarted) return;
    bootedRef.current = true;
    bootStarted = true;

    const SESSION_TOKEN_KEY = "tpmb_server_session_v1";
    const isPublicHash = () =>
      window.location.hash === "#booking" || window.location.hash === "#display";
    let legacyLoaded = false;

    // Jembatan publik selalu terpasang: halaman booking/display hanya
    // berbicara ke aksi publik sempit ini, baik dibuka tanpa login maupun
    // dari dalam aplikasi.
    window.__TPMB_ICON__ = iconSvg;
    window.__TPMB_PUBLIC_BOOKING__ = (date: string) => api.getPublicBooking({ date });
    window.__TPMB_SUBMIT_BOOKING__ = (input) => api.submitPublicBooking(input);
    window.__TPMB_PUBLIC_DISPLAY__ = (date: string) => api.getPublicDisplay({ date });

    const loadLegacy = async () => {
      await import("./legacy/data-ref");
      await import("./legacy/qr");
      await import("./legacy/store");
      await import("./legacy/app");
      await import("./legacy/modules-clinical");
      await import("./legacy/modules-kb-imun");
      await import("./legacy/modules-extra-clinical");
      await import("./legacy/modules-reports-letters");
      await import("./legacy/modules-tahap4");
      legacyLoaded = true;
      // Rute pertama dijalankan app.ts sebelum modul tahap 4 ada, jadi
      // #booking/#display yang dibuka langsung baru bisa dirender sekarang.
      window.dispatchEvent(new HashChangeEvent("hashchange"));
      setReady(true);
    };

    const startPublic = async () => {
      // Tanpa sesi, modul sumber hanya menerima state bawaan kosong.
      // Booking dan display tidak membaca state itu sama sekali; datanya
      // datang dari aksi publik server.
      window.__TPMB_ROLE__ = "";
      window.__TPMB_LOAD_STATE__ = () => null;
      window.__TPMB_SAVE_STATE__ = () => {};
      window.__TPMB_FLUSH_SAVE__ = () => Promise.resolve(true);
      window.__TPMB_REPLACE_PENDING__ = () => {};
      window.__TPMB_GATE_TOAST__ = (_type, render) => render();
      await loadLegacy();
    };

    // Dari layar kunci, tautan booking/display berjalan di tempat tanpa
    // memuat ulang halaman: kartu kunci berganti kartu booking/display
    // langsung, tanpa layar kosong dan tanpa rangka siluet di antaranya.
    // Jalan kembali ke aplikasi tetap memuat ulang (modul klinik harus
    // lahir di atas state klinik, bukan state kosong halaman publik),
    // tetapi kartu booking tetap jadi bingkai terakhir selama muat ulang
    // dan kartu kunci tampil seketika dari cache keterangan.
    let publicStarted = false;
    const startPublicOnce = async () => {
      if (publicStarted) return;
      publicStarted = true;
      try {
        await startPublic();
      } catch {
        setLoadError(
          "Halaman publik belum bisa dimuat. Periksa koneksi lalu coba lagi.",
        );
      }
    };
    window.addEventListener("hashchange", () => {
      if (!legacyLoaded && isPublicHash()) void startPublicOnce();
    });

    const startClinic = async (token: string, initial: {
      stateJson: string;
      version: number;
      stateHash?: string;
      role: "bidan" | "asisten";
    }) => {
      let cache: string | null = initial.stateJson ? initial.stateJson : null;
      let lastConfirmedJson: string | null = cache;
      let version = initial.version;
      // Sidik isi yang dimuat layar ini; tiap simpan menyebutnya
      // supaya simpan bersamaan dari layar lain tidak tertimpa.
      let stateHash = initial.stateHash ?? "";
      window.__TPMB_ROLE__ = initial.role;

      // --- Pengelola simpan: satu jalur kirim, keadaan selalu terlihat ---
      let pendingJson: string | null = null;
      let inFlight: Promise<boolean> | null = null;
      let failed = false;
      let saveTimer: number | undefined;
      let queuedSuccessToasts: (() => void)[] = [];
      let settingsWarned = false;

      const publish = () => {
        setSaveKind(
          failed ? "failed" : pendingJson || inFlight ? "saving" : navigator.onLine ? "saved" : "offline",
        );
      };
      window.addEventListener("online", publish);
      window.addEventListener("offline", publish);

      const drain = (): Promise<boolean> => {
        if (inFlight) return inFlight;
        if (!pendingJson) return Promise.resolve(!failed);
        inFlight = (async () => {
          while (pendingJson) {
            const snapshot: string = pendingJson;
            pendingJson = null;
            publish();
            try {
              const res = await api.saveAppState({
                token,
                stateJson: snapshot,
                baseVersion: version,
                baseHash: stateHash || undefined,
              });
              version = res.version;
              if (typeof res.stateHash === "string") stateHash = res.stateHash;
              lastConfirmedJson = snapshot;
              failed = false;
              setSaveConflict(false);
              setSaveMessage("");
              if (res.settingsRejected && !settingsWarned) {
                settingsWarned = true;
                const store = (window as unknown as {
                  TPMB_STORE?: { showToast: (m: string, t?: string) => void };
                }).TPMB_STORE;
                store?.showToast(
                  "Perubahan Pengaturan/data induk dari peran Asisten ditolak; data lain tetap tersimpan.",
                  "danger",
                );
              }
            } catch (err) {
              // State terbaru tetap dipegang kecuali penolakan validasi 400:
              // untuk 400 (bukan sesi/batas laju), gulir balik ke state terkonfirmasi
              // terakhir agar layar tidak terus terjebak mengirim snapshot rusak.
              const message = err instanceof Error ? err.message : "";
              const errCode = (err as { code?: string; status?: number } | null)?.code;
              const errStatus = (err as { code?: string; status?: number } | null)?.status;
              const isValidationReject =
                errStatus === 400 &&
                !message.includes("Sesi tidak berlaku") &&
                !message.includes("Terlalu banyak");
              if (isValidationReject && lastConfirmedJson !== null) {
                cache = lastConfirmedJson;
                pendingJson = null;
                failed = false;
                setSaveConflict(false);
                setSaveMessage(message);
                queuedSuccessToasts = [];
                setBannerDismissed(false);
                inFlight = null;
                publish();
                const w = window as unknown as {
                  TPMB_STORE?: { showToast?: (m: string, t?: string) => void; reloadFromStorage?: () => void };
                  TPMB_APP?: { renderCurrent?: () => void };
                };
                w.TPMB_STORE?.showToast?.(message || "Perubahan ditolak karena data tidak valid.", "danger");
                w.TPMB_STORE?.reloadFromStorage?.();
                w.TPMB_APP?.renderCurrent?.();
                return false;
              }
              pendingJson = pendingJson ?? snapshot;
              failed = true;
              setSaveConflict(
                errCode === "KONFLIK_VERSI" || errStatus === 409 || message.includes("KONFLIK_VERSI"),
              );
              setSaveMessage(message.replace("KONFLIK_VERSI: ", ""));
              if (message.includes("Sesi tidak berlaku")) {
                try { sessionStorage.removeItem(SESSION_TOKEN_KEY); } catch { /* abaikan */ }
              }
              queuedSuccessToasts = [];
              setBannerDismissed(false);
              inFlight = null;
              publish();
              return false;
            }
          }
          inFlight = null;
          publish();
          const toasts = queuedSuccessToasts;
          queuedSuccessToasts = [];
          toasts.forEach((render) => render());
          return true;
        })();
        return inFlight;
      };

      retrySaveRef.current = () => {
        window.clearTimeout(saveTimer);
        void drain();
      };
      window.__TPMB_LOAD_STATE__ = () => cache;
      window.__TPMB_SAVE_STATE__ = (json: string) => {
        cache = json;
        pendingJson = json;
        publish();
        window.clearTimeout(saveTimer);
        saveTimer = window.setTimeout(() => void drain(), 350);
      };
      window.__TPMB_FLUSH_SAVE__ = () => {
        window.clearTimeout(saveTimer);
        return drain();
      };
      // Rollback surat batal: snapshot antrean diganti isi sesudah
      // rollback supaya "Coba Simpan Lagi" tidak menyelundupkan surat
      // yang cetaknya dibatalkan. Tanpa drain/status/request baru.
      window.__TPMB_REPLACE_PENDING__ = (json: string) => {
        cache = json;
        if (pendingJson !== null) pendingJson = json;
      };
      window.__TPMB_GATE_TOAST__ = (type, render) => {
        if (type === "success" && (pendingJson || inFlight)) {
          queuedSuccessToasts.push(render);
          return;
        }
        render();
      };
      // Semua tindakan sensitif melewati aksi server yang memeriksa sesi
      // dan peran di sana. Klien tidak pernah menyebut perannya sendiri.
      window.__TPMB_SET_SATUSEHAT_SECRET__ = async (
        secret: string,
        environment?: "sandbox" | "production",
      ) => {
        const res = await api.setSatusehatSecret({
          token,
          secret,
          ...(environment ? { environment } : {}),
        });
        return { secretSet: res.secretSet, masked: res.masked };
      };
      window.__TPMB_SATUSEHAT__ = {
        status: () => api.getSatusehatStatus({ token }),
        saveConfig: (input) => api.saveSatusehatConfig({
          token,
          environment: input.environment === "production" ? "production" : "sandbox",
          organizationId: input.organizationId ?? "",
          clientId: input.clientId ?? "",
          practitionerIhs: input.practitionerIhs ?? "",
          locationId: input.locationId ?? "",
        }),
        savePreparation: (key, time, icd10) => api.saveSatusehatPreparation({
          token, key, time,
          icd10: icd10 as { code: string; name: string; primary: boolean }[],
        }),
        queue: (key) => api.queueSatusehat({ token, key }),
        unqueue: (key) => api.unqueueSatusehat({ token, key }),
        preview: (key) => api.previewSatusehat({ token, key }),
        send: (key) => api.sendSatusehat({ token, key }),
        sendQueue: () => api.sendSatusehatQueue({ token }),
      };
      window.__TPMB_SET_PIN__ = (target, pin) => api.setPin({ token, target, pin });
      window.__TPMB_CREATE_RECOVERY__ = () => api.createRecoveryCode({ token });
      window.__TPMB_RESET_DATA__ = () => api.resetData({ token });
      window.__TPMB_RESTORE_STATE__ = (stateJson: string) =>
        api.restoreState({ token, stateJson });
      window.__TPMB_LOGOUT__ = async () => {
        try { await api.logout({ token }); } catch { /* token lokal tetap dibuang */ }
        try { sessionStorage.removeItem(SESSION_TOKEN_KEY); } catch { /* abaikan */ }
        window.location.hash = "";
        window.location.reload();
      };

      await loadLegacy();
      setClinicReady(true);
      setClinicLoading(false);
      publish();

      // Booking baru terlihat saat layar sedang terbuka (20 Des 2026).
      // Booking hidup di luar state berversi, jadi ia bisa ditanyakan
      // berkala tanpa mengganggu simpan klinik. Yang diambil hanya
      // booking yang id-nya belum dikenal layar ini: menimpa yang
      // sudah dikenal akan menghidupkan lagi booking yang baru saja
      // ditolak atau dikonfirmasi tetapi simpannya belum sampai.
      const clinicStore = () =>
        (window as unknown as {
          TPMB_STORE?: {
            getState: () => { bookings?: { id: string; status: string; name?: string; date?: string; time?: string }[] };
            showToast: (m: string, t?: string) => void;
          };
        }).TPMB_STORE;
      const syncBadge = () => {
        const list = clinicStore()?.getState().bookings ?? [];
        setPendingBookings(list.filter((b) => b.status === "menunggu").length);
      };
      syncBadge();
      const pollBookings = async () => {
        if (document.hidden) return;
        try {
          const res = await api.getClinicBookings({ token });
          const store = clinicStore();
          if (!store) return;
          const state = store.getState();
          const local = state.bookings ?? (state.bookings = []);
          const known = new Set(local.map((b) => b.id));
          const fresh = (JSON.parse(res.bookingsJson) as typeof local).filter((b) => b.id && !known.has(b.id));
          if (fresh.length) {
            state.bookings = [...fresh, ...local];
            const waiting = fresh.filter((b) => b.status === "menunggu");
            if (waiting.length) {
              const first = waiting[0];
              store.showToast(
                waiting.length === 1
                  ? `Booking online baru: ${first?.name ?? "pasien"} untuk ${first?.date ?? ""}${first?.time ? ` jam ${first.time}` : ""}. Tinjau di menu Antrean Harian.`
                  : `${waiting.length} booking online baru menunggu konfirmasi di menu Antrean Harian.`,
              );
            }
          }
          syncBadge();
        } catch {
          // Jaringan tersendat bukan alasan mengganggui layar klinik;
          // percobaan berikutnya 30 detik lagi, dan penanda simpan di
          // topbar sudah jujur soal koneksi.
        }
      };
      window.setInterval(() => void pollBookings(), 30_000);
      document.addEventListener("visibilitychange", () => {
        if (!document.hidden) void pollBookings();
      });
      // Angka di menu juga mengikuti keputusan di layar ini sendiri,
      // bukan hanya hasil polling.
      window.setInterval(syncBadge, 2_000);
    };

    const boot = async () => {
      setLoadError("");
      try {
        if (isPublicHash()) {
          await startPublicOnce();
          return;
        }
        let token = "";
        try { token = sessionStorage.getItem(SESSION_TOKEN_KEY) || ""; } catch { token = ""; }
        if (token) {
          // Sesi dikenal: rangka siluet memang tempatnya di sini, selama
          // data klinik diambil dan modul klinik dimuat.
          setClinicLoading(true);
          try {
            const initial = await api.getAppState({ token });
            await startClinic(token, initial);
            return;
          } catch (err) {
            setClinicLoading(false);
            const message = err instanceof Error ? err.message : "";
            if (!message.includes("Sesi tidak berlaku")) throw err;
            try { sessionStorage.removeItem(SESSION_TOKEN_KEY); } catch { /* abaikan */ }
            // Sesi basi: kartu kunci dari cache tampil seketika, bukan siluet.
            const cached = readCachedBootstrap();
            if (cached) setAuthInfo(cached);
          }
        }
        // Belum ada sesi: yang diambil hanya keterangan layar kunci.
        // Data klinik tidak diminta, dan modul klinik tidak dimuat,
        // sebelum server menerima PIN. Kartu kunci dari cache (bila ada)
        // sudah tampil; keterangan segar menimpanya begitu tiba.
        const info = await api.getBootstrap({});
        cacheBootstrap(info);
        setAuthInfo(info);
      } catch (e) {
        setClinicLoading(false);
        if (authInfoRef.current && !legacyLoaded) {
          // Keterangan segar gagal diambil tetapi kartu kunci cache sudah
          // tampil: biarkan pengguna mencoba masuk; kegagalan jaringan
          // akan dijawab jujur oleh percobaan PIN itu sendiri.
          return;
        }
        if (legacyLoaded) {
          setBootError(e instanceof Error ? e.message : "Gagal memuat aplikasi TPMB.");
        } else {
          setLoadError(
            "Aplikasi belum bisa terhubung. Data Anda tidak diubah; periksa koneksi lalu coba lagi.",
          );
        }
      }
    };

    onSessionRef.current = (token: string) => {
      void (async () => {
        try { sessionStorage.setItem(SESSION_TOKEN_KEY, token); } catch { /* sesi tab ini saja */ }
        if (authInfoRef.current) {
          cacheBootstrap({ ...authInfoRef.current, authConfigured: true, hasBidan: true });
        }
        setAuthInfo(null);
        setClinicLoading(true);
        try {
          const initial = await api.getAppState({ token });
          await startClinic(token, initial);
        } catch {
          setClinicLoading(false);
          setLoadError(
            "PIN diterima, tetapi data klinik belum bisa diambil. Periksa koneksi lalu coba lagi.",
          );
        }
      })();
    };

    retryBootRef.current = () => window.location.reload();
    void boot();
  }, []);
  return (
    <div className="tpmb-root">
      {/* Layar Kunci RBAC */}
      <div id="lock-screen" className="lock-screen hidden no-print" />

      {/* Tampilan Publik (#booking) & Layar Ruang Tunggu (#display) */}
      <div id="public-view" className="hidden no-print" />

      <div id="app-shell" className={clinicReady && !publicRoute ? undefined : "hidden"} aria-hidden={!clinicReady || publicRoute || undefined}>
        {/* Scrim drawer HP (hanya tampil di layar sempit, lihat tpmb.css) */}
        {sidebarOpen && (
          <button
            type="button"
            className="sidebar-scrim no-print"
            aria-label="Tutup menu"
            onClick={() => document.getElementById("sidebar")?.classList.remove("open")}
          />
        )}

        {/* Sidebar Navigasi */}
        <aside className="sidebar no-print" id="sidebar">
          <div className="sidebar-header">
            <div className="brand-badge" aria-hidden="true">TPMB</div>
            <div>
              <div className="brand-title" id="sidebar-practice-name">
                TPMB Pribadi
              </div>
              <div className="brand-sub" id="sidebar-bidan-name">
                Praktik Mandiri Bidan
              </div>
            </div>
            {/* Tombol tutup drawer, hanya tampil di layar sempit */}
            <button
              type="button"
              className="btn-icon sidebar-close"
              id="btn-close-sidebar"
              aria-label="Tutup menu"
              onClick={() => document.getElementById("sidebar")?.classList.remove("open")}
              dangerouslySetInnerHTML={{ __html: iconSvg("silang") }}
            />
          </div>

          <nav className="nav-list" id="main-nav" aria-label="Menu utama">
            {NAV_GROUPS.map((g) => (
              <div key={g.label} role="group" aria-label={g.label}>
                <div className="nav-group-label" aria-hidden="true">{g.label}</div>
                {g.items.map((item, idx) => (
                  <button
                    key={item.tab}
                    type="button"
                    className={`nav-item${g.label === "Operasional" && idx === 0 ? " active" : ""}`}
                    data-tab={item.tab}
                  >
                    <span
                      className="nav-icon"
                      dangerouslySetInnerHTML={{ __html: iconSvg(item.icon) }}
                    />
                    <span className="nav-label">{item.label}</span>
                    {item.tab === "antrean" && pendingBookings > 0 && (
                      <span
                        className="nav-badge"
                        aria-label={`${pendingBookings} booking online menunggu konfirmasi`}
                      >
                        {pendingBookings}
                      </span>
                    )}
                  </button>
                ))}
              </div>
            ))}
          </nav>
        </aside>

        {/* Konten Utama */}
        <div className="main-wrapper">
          <button
            type="button"
            className="skip-link no-print"
            onClick={() => document.getElementById("main-content")?.focus()}
          >
            Lompat ke isi utama
          </button>
          <header className="topbar no-print">
            <div className="topbar-left">
              <button
                type="button"
                className="btn-icon mobile-menu-btn"
                id="btn-toggle-sidebar"
                aria-controls="sidebar"
                aria-expanded={sidebarOpen}
              >
                <span dangerouslySetInnerHTML={{ __html: iconSvg("menu") }} />
                <span>Menu</span>
              </button>
              <h1 className="page-title" id="topbar-title">
                Beranda
              </h1>
            </div>
            <div className="topbar-right">
              <span className="badge badge-info" id="topbar-date" />
              <span className="badge badge-success hidden" id="topbar-sipb" />
              <span className="badge badge-warning" id="topbar-role">
                Tanpa PIN
              </span>
              {/* Keadaan simpan yang sesungguhnya, bukan hiasan: teksnya
                  berganti mengikuti jawaban server, dan live region ini
                  sudah ada sejak halaman dimuat supaya perubahannya
                  benar-benar diumumkan. */}
              <span
                className={`save-status is-${saveKind}`}
                id="save-status"
                role="status"
              >
                <span className="save-dot" aria-hidden="true" />
                {SAVE_LABEL[saveKind]}
              </span>
              {saveKind === "failed" && (
                <button
                  type="button"
                  className="btn btn-sm btn-danger"
                  onClick={() => (saveConflict ? window.location.reload() : retrySaveRef.current())}
                >
                  {saveConflict ? "Muat ulang halaman" : "Coba lagi"}
                </button>
              )}
              <button
                type="button"
                className="btn btn-sm btn-secondary hidden"
                id="btn-lock-app"
              >
                <span dangerouslySetInnerHTML={{ __html: iconSvg("kunci") }} />
                Keluar / Kunci
              </button>
            </div>
          </header>

          {/* Dibiarkan kosong di JSX: isinya dirender modul sumber. */}
          <main className="main-content" id="main-content" tabIndex={-1} />
        </div>
      </div>

      {/* Spanduk gagal simpan: tampil di semua layar, termasuk booking
          publik dan layar kunci, dan tinggal sampai simpan berhasil atau
          ditutup sendiri. Indikator topbar tetap merah sesudah ditutup. */}
      {saveKind === "failed" && !bannerDismissed && (
        <div className="save-error-banner bottom-safe-offset-4 no-print" role="alert">
          <span
            className="save-error-icon"
            dangerouslySetInnerHTML={{ __html: iconSvg("peringatan") }}
          />
          <p>
            <strong>{saveConflict ? "Simpan ditolak karena data berubah di tempat lain." : "Gagal menyimpan."}</strong>{" "}
            {saveMessage ||
              "Perubahan terakhir masih hanya ada di layar ini. Jangan tutup tab sebelum berhasil tersimpan."}
          </p>
          <div className="save-error-actions">
            <button
              type="button"
              className="btn btn-sm btn-danger"
              onClick={() => (saveConflict ? window.location.reload() : retrySaveRef.current())}
            >
              {saveConflict ? "Muat ulang halaman" : "Coba lagi"}
            </button>
            <button
              type="button"
              className="btn-icon save-error-close"
              aria-label="Tutup peringatan gagal simpan"
              onClick={() => setBannerDismissed(true)}
              dangerouslySetInnerHTML={{ __html: iconSvg("silang") }}
            />
          </div>
        </div>
      )}

      {/* Rangka muat & galat boot (di luar #main-content agar tidak
          bersinggungan dengan render modul sumber) */}
      {authInfo && !publicRoute && (
        <AuthScreen info={authInfo} onSession={(t) => onSessionRef.current(t)} />
      )}
      {/* Rute publik sebelum modul legacy siap: kartu muat yang menyatu
          dengan halaman tujuannya, bukan layar kosong dan bukan siluet
          aplikasi. Modul legacy menggantinya dengan kartu aslinya. */}
      {publicRoute && !ready && !loadError && <PublicSkeleton kind={publicKind} />}
      {/* Rangka siluet hanya selama data klinik dimuat sesudah sesi
          dikenal. Mengambil keterangan layar kunci memakai kartu kunci
          (cache atau LockLoading), tidak pernah siluet menu. */}
      {clinicLoading && !publicRoute && !bootError && !loadError && <Skeleton />}
      {!ready && !publicRoute && !authInfo && !clinicLoading && !bootError && !loadError && (
        <LockLoading />
      )}
      {loadError && (
        <div className="boot-screen no-print">
          <div className="boot-card" role="alert">
            <span
              className="boot-icon"
              dangerouslySetInnerHTML={{ __html: iconSvg("awan", "icon-lg") }}
            />
            <h2>Data belum bisa dimuat</h2>
            <p>{loadError}</p>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => retryBootRef.current()}
            >
              <span dangerouslySetInnerHTML={{ __html: iconSvg("ulang") }} />
              Coba lagi
            </button>
          </div>
        </div>
      )}
      {bootError && (
        <div className="boot-screen no-print">
          <div className="boot-card" role="alert">
            <span
              className="boot-icon"
              dangerouslySetInnerHTML={{ __html: iconSvg("peringatan", "icon-lg") }}
            />
            <h2>Aplikasi gagal dimuat</h2>
            <p>{bootError}. Coba muat ulang halaman.</p>
          </div>
        </div>
      )}

      {/* Area Cetak Khusus (Window Print) */}
      <div id="print-area" className="print-only" />

      {/* Toast notifikasi. Wadahnya popover manual supaya ia hidup di
          lapisan atas dan tidak tenggelam di belakang modal <dialog>,
          dan ia sudah ada di DOM sejak awal sebagai live region. */}
      <div
        id="toast-container"
        className="toast-container no-print"
        popover="manual"
        role="region"
        aria-label="Notifikasi"
        aria-live="polite"
      />

      {/* Modal global: <dialog> asli yang dibuka dengan showModal() oleh
          legacy/app.ts, setara dialog konfirmasi. Peramban yang mengurus
          peran dialog, halaman inert, perangkap fokus, Escape, dan
          pengembalian fokus ke tombol pemicu. */}
      <dialog id="modal-dialog" className="modal-box no-print" aria-labelledby="modal-title">
        <div className="modal-header">
          <h2 id="modal-title">Modal</h2>
          <button
            type="button"
            className="btn-icon"
            id="modal-close"
            aria-label="Tutup dialog"
            dangerouslySetInnerHTML={{ __html: iconSvg("silang") }}
          />
        </div>
        <div className="modal-body" id="modal-body" />
      </dialog>
    </div>
  );
}
