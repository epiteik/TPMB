// Regresi 5 bug Aplikasi Bidan TPMB (25 Des 2026):
// 1. Golongan darah Riwayat Pasien fallback dari hasil Lab terbaru
// 2. Kode ICD-10 tidak berubah diam-diam di 6 menu, Riwayat Pasien, dan payload SATUSEHAT
// 3. Tarif layanan antrean terbawa ke Workstation SOAP (tetap bisa diubah manual)
// 4. Rekap Laporan ANC menampilkan K1-K6 lengkap dan CSV sesuai riwayat
// 5. Alamat praktik kosong/placeholder disembunyikan bersih di booking, display, kop surat, struk, etiket
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import * as sec from "../src/security";
import * as ss from "../src/satusehat";

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const transpiler = new Bun.Transpiler({ loader: "ts" });
const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Makassar" }).format(new Date());

// Stub DOM minimal terisolasi (vm context) agar tidak mencemari globalThis uji lain.
function makeEl(tag = "div", id = "") {
  const listeners = new Map<string, ((ev: any) => void)[]>();
  const classes = new Set<string>();
  const el: any = {
    tagName: tag.toUpperCase(),
    id,
    value: "",
    textContent: "",
    dataset: {} as Record<string, string>,
    style: {},
    attributes: {} as Record<string, string>,
    _innerHTML: "",
    children: [] as any[],
    classList: {
      add: (...c: string[]) => c.forEach((x) => classes.add(x)),
      remove: (...c: string[]) => c.forEach((x) => classes.delete(x)),
      toggle: (x: string, force?: boolean) => {
        if (force === undefined) { if (classes.has(x)) classes.delete(x); else classes.add(x); }
        else if (force) classes.add(x); else classes.delete(x);
      },
      contains: (x: string) => classes.has(x),
    },
    addEventListener(type: string, fn: (ev: any) => void) {
      const list = listeners.get(type) ?? [];
      list.push(fn);
      listeners.set(type, list);
    },
    dispatchEvent(ev: any) {
      for (const fn of listeners.get(ev.type) ?? []) fn({ target: el, preventDefault() {}, ...ev });
    },
    setAttribute(k: string, v: string) { el.attributes[k] = v; },
    removeAttribute(k: string) { delete el.attributes[k]; },
    setCustomValidity() {},
    focus() {},
    scrollIntoView() {},
    contains: (other: any) => other === el || el.children.includes(other),
    querySelector: () => null,
    querySelectorAll: (sel: string): any[] => {
      if (sel === ".autocomplete-item") return el.children.filter((c: any) => c.dataset?.code);
      if (sel === "[data-icd-remove]") return el.children.filter((c: any) => c.dataset?.icdRemove !== undefined);
      if (sel === "[data-icd-primary]") return el.children.filter((c: any) => c.dataset?.icdPrimary !== undefined);
      return [];
    },
  };
  Object.defineProperty(el, "innerHTML", {
    get: () => el._innerHTML,
    set: (html: string) => {
      el._innerHTML = String(html);
      el.children = [];
      // Parse tombol autocomplete-item, data-icd-remove, dan data-icd-primary sederhana.
      for (const m of el._innerHTML.matchAll(/data-code="([^"]+)"/g)) {
        const btn = makeEl("button");
        btn.dataset.code = m[1];
        el.children.push(btn);
      }
      for (const m of el._innerHTML.matchAll(/data-icd-remove="(\d+)"/g)) {
        const btn = makeEl("button");
        btn.dataset.icdRemove = m[1];
        el.children.push(btn);
      }
      for (const m of el._innerHTML.matchAll(/data-icd-primary="(\d+)"/g)) {
        const btn = makeEl("button");
        btn.dataset.icdPrimary = m[1];
        el.children.push(btn);
      }
    },
  });
  return el;
}

function loadAppContext(initialState: any) {
  const elements = new Map<string, any>();
  const ensure = (id: string) => {
    if (!elements.has(id)) elements.set(id, makeEl("div", id));
    return elements.get(id);
  };
  // Pre-create common DOM nodes used by navigate / syncTopbar / ICD picker.
  for (const id of [
    "topbar-title", "sidebar", "sidebar-practice-name", "sidebar-bidan-name",
    "topbar-date", "topbar-sipb", "topbar-role", "btn-lock-app", "main-content",
    "print-area", "modal-dialog", "modal-title", "modal-body", "modal-close",
  ]) ensure(id);

  let savedCount = 0;
  let downloaded: { filename: string; headers: string[]; rows: any[][] } | null = null;
  const ref = {
    ICD10_LIST: [
      { code: "Z34.9", name: sec.ICD10_NAMES["Z34.9"], group: "ANC normal" },
      { code: "Z34.0", name: sec.ICD10_NAMES["Z34.0"], group: "ANC normal" },
      { code: "Z34.8", name: sec.ICD10_NAMES["Z34.8"], group: "ANC normal" },
      { code: "Z23", name: sec.ICD10_NAMES["Z23"], group: "Imunisasi" },
      { code: "Z24.6", name: sec.ICD10_NAMES["Z24.6"], group: "Imunisasi" },
      { code: "J06.9", name: sec.ICD10_NAMES["J06.9"], group: "Umum" },
    ],
    LAB_TESTS: [],
  };
  const win: any = {
    TPMB_STORE: {
      STORAGE_KEY: "tpmb_test",
      getState: () => initialState,
      getPatient: (id: string) => (initialState.patients || []).find((p: any) => p.id === id) || null,
      formatRupiah: (n: any) => "Rp " + Number(n || 0).toLocaleString("id-ID"),
      formatDateID: (s: any) => s || "-",
      todayISO: () => today,
      nowTime: () => "10:00",
      calcAgeYears: () => 28,
      calcAgeMonths: () => 336,
      isAuthConfigured: () => false,
      getSessionRole: () => "bidan",
      isBidan: () => true,
      saveState: () => { savedCount++; },
      showToast: () => {},
      printWithToast: () => {},
      buildWaLink: (phone: string, msg: string) => `https://wa.me/${phone}?text=${encodeURIComponent(msg)}`,
      downloadCSV: (filename: string, headers: string[], rows: any[][]) => {
        downloaded = { filename, headers, rows };
      },
      nextLetterNumber: () => "SK/2026/12/001",
    },
    TPMB_REF: ref,
    __TPMB_ICON__: () => "",
    scrollTo: () => {},
  };
  const doc: any = {
    readyState: "loading",
    activeElement: null,
    addEventListener() {},
    getElementById: (id: string) => ensure(id),
    querySelector: () => null,
    querySelectorAll: () => [],
  };
  const ctx = vm.createContext({
    window: win,
    document: doc,
    console,
    setTimeout: () => 0,
    clearTimeout: () => {},
    Date,
    Intl,
    Math,
    Number,
    String,
    Array,
    Object,
    Set,
    Map,
    JSON,
    RegExp,
    Boolean,
  });
  vm.runInContext(transpiler.transformSync(read("client-src/legacy/app.ts")), ctx, { filename: "app.ts" });
  vm.runInContext(transpiler.transformSync(read("client-src/legacy/modules-reports-letters.ts")), ctx, { filename: "modules-reports-letters.ts" });
  return {
    win,
    doc,
    elements,
    ensure,
    app: win.TPMB_APP,
    reports: win.TPMB_REPORTS,
    getSavedCount: () => savedCount,
    getDownloaded: () => downloaded,
  };
}

function fakeKv() {
  const store = new Map<string, string>();
  const kv = {
    secretKey: "kunci-enkripsi-samaran-uji-0123456789",
    async read(k: string) { return store.get(k) ?? ""; },
    async write(k: string, v: string) { store.set(k, v); },
    async writeIfUnchanged(k: string, expected: string, v: string) {
      if ((store.get(k) ?? "") !== expected) return false;
      store.set(k, v);
      return true;
    },
    async claimBatch(writes: { key: string; expected: string; value: string }[]) {
      for (const w of writes) if ((store.get(w.key) ?? "") !== w.expected) return false;
      for (const w of writes) store.set(w.key, w.value);
      return true;
    },
  } as sec.Kv;
  store.set(sec.KEYS.bookings, "[]");
  store.set(sec.KEYS.audit, "[]");
  store.set(sec.KEYS.auth, "{}");
  return { store, kv };
}

function baseClinicState() {
  return {
    settings: {
      practiceName: "TPMB Uji",
      bidanName: "Bidan Uji",
      sipb: "SIPB-UJI",
      phone: "081234567890",
      address: "",
      city: "Makassar",
      schedule: "Senin - Sabtu, 16:00 - 20:00",
      tariffs: [
        { id: "t1", name: "Pemeriksaan ANC Terpadu", category: "ANC", price: 75000 },
        { id: "t9", name: "Konsultasi & Pemeriksaan Umum Bidan", category: "Umum", price: 50000 },
      ],
      satusehat: {},
    },
    patients: [
      { id: "p1", noRM: "RM-2026-0001", name: "Siti Uji", nik: "3201012345678901", dob: "1996-05-15", sex: "P", phone: "081200000001", bloodType: "", allergies: "", address: "" },
      { id: "p2", noRM: "RM-2026-0002", name: "Dewi Uji", nik: "3201012345678902", dob: "1995-03-10", sex: "P", phone: "081200000002", bloodType: "A", allergies: "", address: "" },
    ],
    queues: [
      { id: "q1", date: today, number: 1, patientId: "p1", room: "Ruang Bidan Poli KIA", serviceName: "Pemeriksaan ANC Terpadu", serviceCategory: "ANC", servicePrice: 75000, billed: false, status: "menunggu" },
      { id: "q2", date: today, number: 2, patientId: "p1", room: "Ruang Baby Spa & Home Care", serviceName: "Baby Spa", serviceCategory: "Wellness / Home Care", servicePrice: 120000, billed: false, status: "menunggu" },
      { id: "q3", date: today, number: 3, patientId: "p1", room: "Ruang USG Kebidanan", serviceName: "USG Kebidanan Dasar", serviceCategory: "USG", servicePrice: 150000, billed: false, status: "menunggu" },
    ],
    visits: [],
    ancRecords: [],
    deliveries: [],
    nifasRecords: [],
    kbRecords: [],
    immunizations: [],
    labRecords: [],
    usgRecords: [],
    ivaRecords: [],
    sadanisRecords: [],
    wellnessRecords: [],
    stuntingRecords: [],
    kpspRecords: [],
    kipiRecords: [],
    invoices: [],
    letters: [],
    queueDisplay: { currentCall: null, history: [], speechEnabled: true },
  };
}

describe("Regresi 5 Bug TPMB (25 Des 2026)", () => {
  test("Bug 1: golongan darah fallback ke hasil Lab terbaru tanpa menimpa data pasien atau lintas pasien", () => {
    const st = baseClinicState();
    st.labRecords = [
      // Hasil pasien lain tidak boleh ikut.
      { id: "l_other", patientId: "p2", date: "2026-12-25", testId: "goldar", testName: "Golongan Darah", result: "AB (+)" },
      // Tanggal mustahil tidak boleh mengalahkan tanggal sah.
      { id: "l_bad", patientId: "p1", date: "2026-02-31", testId: "goldar", testName: "Golongan Darah", result: "B (-)" },
      // Tanggal sama, urutan array indeks lebih kecil (unshift terbaru) menang.
      { id: "l_new", patientId: "p1", date: "2026-12-20", testName: "Golongan Darah", result: "O (+)" }, // data lama tanpa testId
      { id: "l_old_same_day", patientId: "p1", date: "2026-12-20", testId: "goldar", testName: "Golongan Darah", result: "A (-)" },
      // Tanggal lebih lama kalah dari 2026-12-20.
      { id: "l_older", patientId: "p1", date: "2026-11-01", testId: "goldar", testName: "Golongan Darah", result: "B (+)" },
    ] as any;
    const { app } = loadAppContext(st);
    expect(app.resolvePatientBloodType(st, st.patients[0])).toBe("O (+)");
    // Jika pasien sudah punya bloodType, pertahankan nilai data pasien.
    expect(app.resolvePatientBloodType(st, st.patients[1])).toBe("A");
    // Jika belum ada lab goldar dan bloodType kosong, kembalikan "".
    expect(app.resolvePatientBloodType(st, { id: "p3", bloodType: "" })).toBe("");
    // Pastikan Riwayat Pasien, Cetak Riwayat, dan Daftar Pasien memakai helper + escapeHtml.
    const appSrc = read("client-src/legacy/app.ts");
    expect(appSrc).toContain("const pBlood = resolvePatientBloodType(st, p);");
    expect(appSrc).toContain("Gol. darah ${escapeHtml(bloodType || '-')}");
    expect(appSrc.match(/resolvePatientBloodType\(st, patient\)/g)?.length ?? 0).toBeGreaterThanOrEqual(2);
  });

  test("Bug 2: setupIcdPicker tidak menimpa kode pilihan dan seluruh 6 menu bebas setDefault otomatis", () => {
    const { app, ensure } = loadAppContext(baseClinicState());
    ensure("t-icd-search");
    ensure("t-icd-dropdown");
    ensure("t-icd-selected");

    const picker = app.setupIcdPicker("t-icd", "Z34.9");
    expect(picker.get().map((x: any) => x.code)).toEqual(["Z34.9"]);
    // Pemanggilan setDefault ulang tidak boleh menimpa kode yang sudah tampil.
    picker.setDefault("Z34.0");
    picker.setDefault("Z24.6");
    expect(picker.get().map((x: any) => x.code)).toEqual(["Z34.9"]);

    // Klik item autocomplete yang sudah ada tetap menandai touched = true.
    const input = ensure("t-icd-search");
    const drop = ensure("t-icd-dropdown");
    input.value = "Z34.9";
    input.dispatchEvent({ type: "input" });
    const existingItem = drop.children.find((c: any) => c.dataset?.code === "Z34.9");
    expect(existingItem).toBeDefined();
    existingItem.dispatchEvent({ type: "click" });
    // Hapus lalu setDefault tetap ditolak karena sudah disentuh pengguna.
    const selWrap = ensure("t-icd-selected");
    const rmBtn = selWrap.children.find((c: any) => c.dataset?.icdRemove === "0");
    rmBtn.dispatchEvent({ type: "click" });
    picker.setDefault("Z34.0");
    expect(picker.get()).toEqual([]);

    // Pilih manual Z23 -> tetap Z23.
    input.value = "Z23";
    input.dispatchEvent({ type: "input" });
    const z23Item = drop.children.find((c: any) => c.dataset?.code === "Z23");
    z23Item.dispatchEvent({ type: "click" });
    expect(picker.get().map((x: any) => x.code)).toEqual(["Z23"]);

    // Audit sumber semua 6 menu klinis: tidak ada lagi pemanggilan .setDefault(.
    for (const file of ["client-src/legacy/modules-clinical.ts", "client-src/legacy/modules-kb-imun.ts"]) {
      const src = read(file);
      expect(src).not.toContain(".setDefault(");
    }
    expect(read("client-src/legacy/modules-clinical.ts")).toContain("bawaan O80.0, ubah bila perlu");
    expect(read("client-src/legacy/modules-clinical.ts")).toContain("bawaan Z39.0, ubah bila perlu");
    expect(read("client-src/legacy/modules-kb-imun.ts")).toContain("bawaan Z30.4, ubah bila perlu");
    expect(read("client-src/legacy/modules-kb-imun.ts")).toContain("bawaan Z23, ubah bila perlu");
  });

  test("Bug 2b: Riwayat Pasien dan payload FHIR SATUSEHAT menjaga kode ICD-10 persis tersimpan", async () => {
    const st = baseClinicState();
    st.visits = [{ id: "v1", patientId: "p1", date: today, time: "09:00", subjective: "Flu", icd10: [{ code: "J06.9", name: sec.ICD10_NAMES["J06.9"], primary: true }] }] as any;
    st.ancRecords = [{ id: "a1", patientId: "p1", date: today, time: "09:15", visitLabel: "K2", gpa: "G1P0A0", icd10: [{ code: "Z34.9", name: sec.ICD10_NAMES["Z34.9"], primary: true }] }] as any;
    st.deliveries = [{ id: "d1", patientId: "p1", date: today, time: "09:30", deliveryType: "Normal", icd10: [{ code: "O80.0", name: sec.ICD10_NAMES["O80.0"], primary: true }] }] as any;
    st.nifasRecords = [{ id: "n1", patientId: "p1", date: today, time: "09:45", stage: "KF2", icd10: [{ code: "Z39.0", name: sec.ICD10_NAMES["Z39.0"], primary: true }] }] as any;
    st.kbRecords = [{ id: "k1", patientId: "p1", date: today, time: "10:00", method: "IUD / AKDR", actionType: "Pasang Baru", icd10: [{ code: "Z30.4", name: sec.ICD10_NAMES["Z30.4"], primary: true }] }] as any;
    st.immunizations = [{ id: "i1", patientId: "p1", date: today, time: "10:15", vaccines: [{ name: "HB0 (Hepatitis B 0)", batch: "" }], icd10: [{ code: "Z23", name: sec.ICD10_NAMES["Z23"], primary: true }] }] as any;

    const { app } = loadAppContext(st);
    const rows = app.collectPatientHistory(st, "p1");
    const expectCode = (type: string, code: string) => {
      const row = rows.find((r: any) => r.type === type);
      expect(row).toBeDefined();
      expect(row.summary).toContain(code);
      const icdRow = row.detail.find((d: any) => d[0] === "ICD-10");
      expect(icdRow?.[1]).toBe(code);
    };
    expectCode("soap", "J06.9");
    expectCode("anc", "Z34.9");
    expectCode("persalinan", "O80.0");
    expectCode("nifas", "Z39.0");
    expectCode("kb", "Z30.4");
    expectCode("imunisasi", "Z23");

    // Verifikasi SATUSEHAT preview memakai kode persis tersimpan (bukan Z34.0 / Z24.6).
    const { kv, store } = fakeKv();
    const setup = await sec.setupFirstPin(kv, "258096");
    store.set(sec.KEYS.state, JSON.stringify(st));
    const ancPreview = await ss.previewSatusehat(kv, setup.token, "anc:a1");
    const ancJson = JSON.parse(ancPreview.payloadJson);
    expect(ancJson.encounter.diagnosis[0].condition.display).toContain("Z34.9");
    expect(ancJson.resources.find((r: any) => r.resourceType === "Condition").code.coding[0].code).toBe("Z34.9");
    const imunPreview = await ss.previewSatusehat(kv, setup.token, "imunisasi:i1");
    const imunJson = JSON.parse(imunPreview.payloadJson);
    expect(imunJson.encounter.diagnosis[0].condition.display).toContain("Z23");
    expect(imunJson.resources.find((r: any) => r.resourceType === "Condition").code.coding[0].code).toBe("Z23");
  });

  test("Bug 3: startExamFromQueue membawa layanan+tarif ke SOAP dan dibersihkan saat pindah pasien/tab", () => {
    const st = baseClinicState();
    const { app } = loadAppContext(st);
    app.startExamFromQueue("q1", "p1");
    expect(app.getPendingQueueExam("p1")).toEqual({
      queueId: "q1",
      patientId: "p1",
      serviceName: "Pemeriksaan ANC Terpadu",
      serviceCategory: "ANC",
      servicePrice: 75000,
      billed: false,
    });
    expect(app.getPendingQueueExam("p2")).toBeNull();

    // Pindah pasien membersihkan konteks antrean.
    app.setSelectedPatientId("p2");
    expect(app.getPendingQueueExam("p1")).toBeNull();
    expect(app.getPendingQueueExam("p2")).toBeNull();

    // Wellness dan USG tidak meninggalkan pendingQueueExam SOAP.
    app.startExamFromQueue("q2", "p1");
    expect(app.getPendingQueueExam("p1")).toBeNull();
    app.startExamFromQueue("q3", "p1");
    expect(app.getPendingQueueExam("p1")).toBeNull();

    // Navigasi keluar dari workstation membersihkan konteks.
    app.startExamFromQueue("q1", "p1");
    expect(app.getPendingQueueExam("p1")?.servicePrice).toBe(75000);
    app.navigate("antrean");
    expect(app.getPendingQueueExam("p1")).toBeNull();

    // Cek wiring fallback tarif, cegah dobel tagih, dan Beranda memakai startExamFromQueue.
    const clinSrc = read("client-src/legacy/modules-clinical.ts");
    expect(clinSrc).toContain('value="__queue__"');
    expect(clinSrc).toContain("queueAlreadyBilled");
    expect(clinSrc).toContain("liveQueue.billed = true;");
    expect(clinSrc).toContain("A.clearPendingQueueExam()");
    const appSrc = read("client-src/legacy/app.ts");
    expect(appSrc).toContain('data-tpmb-act="startExamFromQueue"');
    expect(appSrc).not.toContain('data-tpmb-act="navigate" data-tpmb-a1="workstation" data-tpmb-a2="${escapeHtml(q.patientId)}"');
  });

  test("Bug 4: rekap Laporan ANC menampilkan K1-K6 lengkap dan CSV sesuai riwayat bulan terpilih", () => {
    const st = baseClinicState();
    st.ancRecords = [
      { id: "a1", patientId: "p1", date: "2026-12-01", visitLabel: "K1", ksprScore: 2, ksprGroup: "KRR" },
      { id: "a2", patientId: "p1", date: "2026-12-05", visitLabel: "K2", ksprScore: 2, ksprGroup: "KRR" },
      { id: "a3", patientId: "p1", date: "2026-12-09", visitLabel: "K3", ksprScore: 6, ksprGroup: "KRT" },
      { id: "a4", patientId: "p1", date: "2026-12-12", visitLabel: "K4", ksprScore: 2, ksprGroup: "KRR" },
      { id: "a5", patientId: "p1", date: "2026-12-16", visitLabel: "K5", ksprScore: 2, ksprGroup: "KRR" },
      { id: "a6", patientId: "p1", date: "2026-12-20", visitLabel: "K6", ksprScore: 12, ksprGroup: "KRST" },
      { id: "a7", patientId: "p1", date: "2026-12-22", visitLabel: "K2", ksprScore: 2, ksprGroup: "KRR" },
      // Bulan lain harus tersaring keluar.
      { id: "a_prev", patientId: "p1", date: "2026-11-15", visitLabel: "K1", ksprScore: 6, ksprGroup: "KRT" },
    ] as any;
    const { reports } = loadAppContext(st);
    const sum = reports.summarizeAncMonth(st.ancRecords, "2026-12");
    expect(sum.total).toBe(7);
    expect(sum.counts).toEqual({ K1: 1, K2: 2, K3: 1, K4: 1, K5: 1, K6: 1 });
    expect(sum.highRisk).toBe(2);
    const csvRows = reports.buildAncCsvRows(sum.list, (id: string) => st.patients.find((p) => p.id === id));
    expect(csvRows.length).toBe(7);
    expect(csvRows.map((r: any[]) => r[4])).toEqual(["K1", "K2", "K3", "K4", "K5", "K6", "K2"]);

    const repSrc = read("client-src/legacy/modules-reports-letters.ts");
    for (const label of ["K1:", "K2:", "K3:", "K4:", "K5:", "K6:"]) {
      expect(repSrc).toContain(label);
    }
  });

  test("Bug 5: alamat praktik kosong/placeholder disembunyikan di booking, display, kop surat, struk, dan etiket", async () => {
    const st = baseClinicState();
    const { app } = loadAppContext(st);

    for (const emptyAddr of ["", "   ", "-", "Alamat", "alamat"]) {
      st.settings.address = emptyAddr;
      expect(app.formatPracticeAddress(emptyAddr)).toBe("");
      const kop = app.buildKopHtml();
      expect(kop).toContain("Telp/WA: 081234567890");
      expect(kop).not.toContain("Alamat |");
      expect(kop).not.toContain("- |");
    }
    st.settings.address = "Jl. Alamat Indah No. 3";
    expect(app.formatPracticeAddress(st.settings.address)).toBe("Jl. Alamat Indah No. 3");
    expect(app.buildKopHtml()).toContain("Jl. Alamat Indah No. 3 | Telp/WA: 081234567890");

    // Verifikasi endpoint publik server (getPublicBooking & getPublicDisplay).
    const { kv, store } = fakeKv();
    for (const emptyAddr of ["", "   ", "-", "Alamat"]) {
      const s = baseClinicState();
      s.settings.address = emptyAddr;
      store.set(sec.KEYS.state, JSON.stringify(s));
      store.set(sec.KEYS.publicMeta, "");
      store.set(sec.KEYS.publicDisplay, "");
      const bk: any = await sec.getPublicBooking(kv, today);
      const disp: any = await sec.getPublicDisplay(kv, today);
      expect(bk.address).toBe("");
      expect(disp.address).toBe("");
    }
    const filled = baseClinicState();
    filled.settings.address = "Jl. Melati No. 5";
    store.set(sec.KEYS.state, JSON.stringify(filled));
    store.set(sec.KEYS.publicMeta, "");
    store.set(sec.KEYS.publicDisplay, "");
    expect((await sec.getPublicBooking(kv, today)).address).toBe("Jl. Melati No. 5");
    expect((await sec.getPublicDisplay(kv, today)).address).toBe("Jl. Melati No. 5");

    // Audit sumber booking/display/struk/etiket: tidak ada fallback '-' menggantung.
    const t4Src = read("client-src/legacy/modules-tahap4.ts");
    expect(t4Src).not.toContain("info.address || '-'");
    expect(t4Src).toContain("A.formatPracticeAddress(info.address)");
    expect(t4Src).toContain("A.formatPracticeAddress(d.address)");
    const appSrc = read("client-src/legacy/app.ts");
    expect(appSrc).not.toContain("set.address || '-'");
  });
});
