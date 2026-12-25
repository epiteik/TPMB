// @ts-nocheck
// Port setia dari aplikasi TPMB Pribadi (agy) berkas store.js — lihat DATA-PLAN.md.
// Penyimpanan State Lokal (localStorage) untuk TPMB Pribadi
window.TPMB_STORE = (function () {
  const STORAGE_KEY = 'tpmb_pribadi_state_v1';
  const SESSION_KEY = 'tpmb_pribadi_session_v1';

  const DEFAULT_BOOKING_SLOTS = [
    '08:00', '08:30', '09:00', '09:30', '10:00', '10:30', '11:00', '11:30',
    '13:00', '13:30', '14:00', '14:30', '15:00', '15:30', '16:00', '16:30',
    '17:00', '18:00', '18:30', '19:00', '19:30'
  ];

  function defaultState() {
    return {
      settings: {
        practiceName: 'TPMB Mandiri',
        bidanName: '',
        sipb: '',
        str: '',
        assistantName: '',
        phone: '',
        address: '',
        city: '',
        schedule: 'Senin - Sabtu, 08:00 - 20:00',
        letterNumberFormat: 'SK/{tahun}/{bulan}/{urut}', // Format nomor surat, diatur Bidan di Pengaturan
        bookingSlots: DEFAULT_BOOKING_SLOTS.slice(),
        qrisStatic: '',
        logoDataUrl: '',
        ttdDataUrl: '',
        stampDataUrl: '',
        // Hash PIN tidak ada di klien lagi (20 Des 2026); server hanya
        // mengirim penanda PIN mana yang sudah diatur.
        auth: {
          bidanPinSet: false,
          asistenPinSet: false,
          recoverySet: false
        },
        satusehat: {
          organizationId: '',
          clientId: '',
          clientSecret: ''
        },
        tariffs: JSON.parse(JSON.stringify(window.TPMB_REF.DEFAULT_TARIFFS)),
        drugCatalog: JSON.parse(JSON.stringify(window.TPMB_REF.DEFAULT_DRUGS || [])),
        vaccines: JSON.parse(JSON.stringify(window.TPMB_REF.DEFAULT_VACCINES || []))
      },
      patients: [],
      queues: [],
      bookings: [],       // Booking online pasien (#booking)
      queueDisplay: {     // Status panggilan layar ruang tunggu (#display)
        currentCall: null,
        history: [],
        speechEnabled: true
      },
      bpjsClaims: [],     // Klaim Non-Kapitasi BPJS (ANC, KB, Persalinan, IVA)
      visits: [],         // Workstation SOAP
      ancRecords: [],     // ANC 10T, K1-K6, TT, Fe, KSPR
      deliveries: [],     // Persalinan + Partograf + BBL
      nifasRecords: [],   // Nifas KF1-KF4 + Pemeriksaan BBL
      kbRecords: [],      // KB + Skrining WHO MEC
      immunizations: [],  // Imunisasi multi-vaksin
      coldChainLogs: [],  // Suhu lemari vaksin
      kipiRecords: [],    // Surveilans KIPI
      stuntingRecords: [],// Z-Score stunting
      kpspRecords: [],    // Skrining KPSP tersimpan (jawaban+skor)
      labRecords: [],     // Lab PMB (8 tes sederhana)
      usgRecords: [],     // USG Kebidanan
      ivaRecords: [],     // Skrining IVA Test
      sadanisRecords: [], // Skrining SADANIS
      wellnessRecords: [],// Baby Spa, Pijat, Cukur, Tindik, Home Care
      pharmacyBatches: [],// Stok obat/vaksin per batch FEFO
      ePrescriptions: [], // Antrean E-Resep dari Workstation
      stockMovements: [], // Kartu Stok (mutasi masuk/keluar/opname)
      stockOpnameLogs: [],// Riwayat Stock Opname
      invoices: [],       // Kasir & tagihan
      shiftClosings: [],  // Tutup Kasir / Shift Closing
      letters: [],        // Register Suite Surat Cetak (nomor unik)
      // Penghitung nomor urut yang tidak pernah mundur (20 Des 2026).
      // Nomor berikutnya selalu di atas penghitung ini DAN di atas nomor
      // terbesar yang ada di data, jadi celah sesudah hapus/pulihkan
      // cadangan tidak pernah melahirkan nomor kembar.
      counters: { noRM: 0, invoice: 0, queueByDate: {} },
      auditLogs: []       // Audit Trail append-only
    };
  }

  let state = loadState();

  function loadState() {
    try {
      // PORT: localStorage diganti jembatan state server Space
      // (window.__TPMB_LOAD_STATE__ diisi oleh App.tsx dari aksi getAppState).
      const raw = typeof window.__TPMB_LOAD_STATE__ === 'function' ? window.__TPMB_LOAD_STATE__() : null;
      if (!raw) return defaultState();
      const parsed = JSON.parse(raw);
      const def = defaultState();
      const parsedSettings = parsed.settings || {};
      return {
        ...def,
        ...parsed,
        settings: {
          ...def.settings,
          ...parsedSettings,
          auth: { ...def.settings.auth, ...(parsedSettings.auth || {}) },
          satusehat: { ...def.settings.satusehat, ...(parsedSettings.satusehat || {}) },
          tariffs: Array.isArray(parsedSettings.tariffs) && parsedSettings.tariffs.length ? parsedSettings.tariffs : def.settings.tariffs,
          drugCatalog: Array.isArray(parsedSettings.drugCatalog) && parsedSettings.drugCatalog.length ? parsedSettings.drugCatalog : def.settings.drugCatalog,
          vaccines: Array.isArray(parsedSettings.vaccines) && parsedSettings.vaccines.length ? parsedSettings.vaccines : def.settings.vaccines,
          bookingSlots: Array.isArray(parsedSettings.bookingSlots) && parsedSettings.bookingSlots.length
            ? parsedSettings.bookingSlots
            : def.settings.bookingSlots
        },
        queueDisplay: {
          ...def.queueDisplay,
          ...(parsed.queueDisplay || {}),
          history: Array.isArray(parsed.queueDisplay?.history) ? parsed.queueDisplay.history : []
        }
      };
    } catch (e) {
      return defaultState();
    }
  }

  function reloadFromStorage() {
    state = loadState();
    return state;
  }

  function saveState() {
    // PORT: localStorage diganti jembatan state server Space
    // (window.__TPMB_SAVE_STATE__ meneruskan ke aksi saveAppState).
    if (typeof window.__TPMB_SAVE_STATE__ === 'function') {
      window.__TPMB_SAVE_STATE__(JSON.stringify(state));
    }
  }

  function getState() {
    return state;
  }

  function resetAllData() {
    state = defaultState();
    saveState();
  }

  function uid(prefix = 'id') {
    return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  }

  // Tanggal/jam klien wajib WITA (Asia/Makassar) sama seperti server,
  // berapa pun zona waktu perangkat/browser pengguna.
  function todayISO() {
    try {
      return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Makassar' }).format(new Date());
    } catch {
      const d = new Date();
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, '0');
      const day = String(d.getDate()).padStart(2, '0');
      return `${y}-${m}-${day}`;
    }
  }

  function nowTime() {
    try {
      const t = new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Asia/Makassar', hour: '2-digit', minute: '2-digit', hour12: false,
      }).format(new Date());
      return t.startsWith('24:') ? `00:${t.slice(3)}` : t;
    } catch {
      const d = new Date();
      return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    }
  }

  // ------------------------------------------------------------------
  // Nomor urut anti-duplikat (20 Des 2026, bug hunt temuan 9-11).
  //
  // Cara lama "jumlah baris + 1" melahirkan nomor kembar begitu ada
  // celah: pasien/tagihan/antrean yang terhapus atau cadangan yang
  // dipulihkan membuat jumlahnya menyusut, lalu nomor yang sudah
  // dipakai diterbitkan lagi. Sekarang nomor berikutnya adalah yang
  // terbesar di antara (a) penghitung tersimpan yang tidak pernah
  // mundur, dan (b) nomor terbesar yang benar-benar ada di data,
  // ditambah satu. Penghitungnya langsung dinaikkan, jadi menerbitkan
  // banyak nomor dalam satu jalan (impor CSV) juga tidak bentrok.
  //
  // Pemakaian bersamaan dari dua tab dijaga server: simpan dari tab
  // basi ditolak konflik versi, dan server menolak catatan baru yang
  // nomornya menabrak catatan lain. Nomor data lama tidak disentuh.
  function ensureCounters() {
    if (!state.counters || typeof state.counters !== 'object') {
      state.counters = { noRM: 0, invoice: 0, queueByDate: {} };
    }
    if (!state.counters.queueByDate || typeof state.counters.queueByDate !== 'object') {
      state.counters.queueByDate = {};
    }
    return state.counters;
  }

  function maxSeq(values, pattern) {
    let max = 0;
    (values || []).forEach((v) => {
      const m = String(v || '').match(pattern);
      if (m) max = Math.max(max, parseInt(m[1], 10) || 0);
    });
    return max;
  }

  function generateNoRM() {
    const c = ensureCounters();
    const seq = Math.max(
      Number(c.noRM || 0),
      maxSeq(state.patients.map((x) => x.noRM), /^RM-\d{4}-(\d+)$/)
    ) + 1;
    c.noRM = seq;
    const year = todayISO().slice(0, 4);
    return `RM-${year}-${String(seq).padStart(4, '0')}`;
  }

  function generateInvoiceNo() {
    const c = ensureCounters();
    const seq = Math.max(
      Number(c.invoice || 0),
      maxSeq(state.invoices.map((x) => x.invoiceNo), /^INV-\d{8}-(\d+)$/)
    ) + 1;
    c.invoice = seq;
    return `INV-${todayISO().replace(/-/g, '')}-${String(seq).padStart(3, '0')}`;
  }

  function nextQueueNumber(date) {
    const c = ensureCounters();
    const day = date || todayISO();
    const existing = state.queues
      .filter((q) => q.date === day)
      .reduce((m, q) => Math.max(m, Number(q.number || 0) || 0), 0);
    const seq = Math.max(Number(c.queueByDate[day] || 0), existing) + 1;
    c.queueByDate[day] = seq;
    return seq;
  }

  // ------------------------------------------------------------------
  // Validasi identitas pasien, satu tempat untuk semua jalur masuk
  // (formulir Data Pasien dan impor CSV). Mengembalikan pesan galat
  // yang bisa dibaca manusia, atau string kosong bila lolos. Kolom
  // opsional yang kosong tetap boleh; yang ditolak adalah isian yang
  // jelas salah, karena NIK/HP/tanggal lahir yang ngawur diam-diam
  // merusak pencarian pasien dan laporan.
  function validatePatientFields({ nik = '', phone = '', dob = '', requireDob = false } = {}) {
    const cleanNik = String(nik || '').replace(/[\s.]/g, '');
    if (cleanNik && !/^\d{16}$/.test(cleanNik)) {
      return 'NIK harus persis 16 digit angka. Kosongkan saja bila belum tahu, jangan diisi sebagian.';
    }
    const digits = String(phone || '').replace(/[^0-9]/g, '');
    if (digits && !/^(08\d{7,11}|628\d{7,11})$/.test(digits)) {
      return 'Nomor HP/WhatsApp tidak wajar. Gunakan format 08xxxxxxxxxx (9-13 digit) atau +628xxxxxxxxxx.';
    }
    if (!dob) return requireDob ? 'Tanggal lahir wajib diisi.' : '';
    const dobDate = new Date(dob + 'T00:00:00Z');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dob) || isNaN(dobDate.getTime()) || dobDate.toISOString().slice(0, 10) !== dob) {
      return 'Tanggal lahir tidak bisa dibaca.';
    }
    if (dob > todayISO()) return 'Tanggal lahir tidak boleh di masa depan.';
    const oldest = new Date(todayISO() + 'T00:00:00Z');
    oldest.setUTCFullYear(oldest.getUTCFullYear() - 120);
    if (dob < oldest.toISOString().slice(0, 10)) {
      return 'Tanggal lahir lebih dari 120 tahun yang lalu. Periksa lagi tahunnya.';
    }
    return '';
  }

  // Harga dan jumlah: tidak negatif, dan jumlah minimal satu bila
  // memang ada barangnya. Mengembalikan pesan galat atau ''.
  function validateQtyPrice({ qty, price, qtyLabel = 'Jumlah', priceLabel = 'Harga' } = {}) {
    if (qty !== undefined && (!Number.isFinite(Number(qty)) || Number(qty) < 1)) {
      return `${qtyLabel} harus angka minimal 1.`;
    }
    if (price !== undefined && (!Number.isFinite(Number(price)) || Number(price) < 0)) {
      return `${priceLabel} tidak boleh negatif.`;
    }
    return '';
  }

  function parseCalendarDate(raw) {
    const s = String(raw || '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
    const d = new Date(s + 'T00:00:00Z');
    if (isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== s) return null;
    return [Number(s.slice(0, 4)), Number(s.slice(5, 7)), Number(s.slice(8, 10))];
  }

  function formatDateID(dateStr) {
    if (!dateStr) return '-';
    const s = String(dateStr).trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
      const d = new Date(s + 'T00:00:00Z');
      if (isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== s) return '-';
      return d.toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' });
    }
    const d = new Date(s);
    // Tanggal yang tidak bisa dibaca tidak dikembalikan apa adanya: nilai
    // state itu tampil di innerHTML di banyak tabel.
    if (isNaN(d.getTime())) return '-';
    return d.toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Makassar' });
  }

  function formatRupiah(num) {
    const n = Number(num || 0);
    return 'Rp ' + n.toLocaleString('id-ID');
  }

  function calcAgeYears(dob) {
    if (!dob) return '';
    const cal = parseCalendarDate(dob);
    const cur = parseCalendarDate(todayISO());
    if (!cal || !cur) return '';
    const [by, bm, bd] = cal;
    const [ty, tm, td] = cur;
    let years = ty - by;
    if (tm < bm || (tm === bm && td < bd)) years--;
    return Math.max(0, years);
  }

  function calcAgeMonths(dob) {
    if (!dob) return 0;
    const cal = parseCalendarDate(dob);
    const cur = parseCalendarDate(todayISO());
    if (!cal || !cur) return 0;
    const [by, bm, bd] = cal;
    const [ty, tm, td] = cur;
    let months = (ty - by) * 12 + (tm - bm);
    if (td < bd) months--;
    return Math.max(0, months);
  }

  function normalizePhoneWA(phone) {
    if (!phone) return '';
    let p = String(phone).replace(/[^0-9]/g, '');
    if (p.startsWith('0')) p = '62' + p.slice(1);
    return p;
  }

  function buildWaLink(phone, text) {
    const p = normalizePhoneWA(phone);
    if (!p) return '#';
    return `https://wa.me/${p}?text=${encodeURIComponent(text)}`;
  }

  function getPatient(id) {
    return state.patients.find((p) => p.id === id) || null;
  }

  function getDrugCatalog() {
    if (!Array.isArray(state.settings.drugCatalog)) state.settings.drugCatalog = JSON.parse(JSON.stringify(window.TPMB_REF.DEFAULT_DRUGS || []));
    return state.settings.drugCatalog;
  }
  function getVaccines() {
    if (!Array.isArray(state.settings.vaccines) || !state.settings.vaccines.length) {
      state.settings.vaccines = JSON.parse(JSON.stringify(window.TPMB_REF.DEFAULT_VACCINES || []));
    }
    return state.settings.vaccines;
  }
  function findDrugByName(name) {
    const q = String(name || '').trim().toLowerCase();
    if (!q) return null;
    return getDrugCatalog().find((d) => d.name.toLowerCase() === q) || null;
  }
  function ensureDrugInCatalog({ name, form, category, defaultPrice }) {
    const clean = String(name || '').trim();
    if (!clean) return null;
    const existing = findDrugByName(clean);
    if (existing) return existing;
    const entry = {
      id: uid('drug'),
      name: clean,
      form: form || 'tablet',
      category: category || 'Obat',
      defaultPrice: Number(defaultPrice || 0)
    };
    getDrugCatalog().push(entry);
    return entry;
  }
  // Gabungan katalog + stok untuk picker obat: katalog jadi sumber utama,
  // stok lama yang belum ada di katalog tetap muncul.
  function getDrugPickerList(filter = '') {
    const q = String(filter || '').trim().toLowerCase();
    const stockMap = {};
    state.pharmacyBatches.forEach((b) => {
      const key = b.name.toLowerCase();
      if (!stockMap[key]) stockMap[key] = { name: b.name, qty: 0, price: Number(b.price || 0), form: b.unit || '', category: b.category || 'Obat' };
      // Batch kedaluwarsa tidak dihitung stok tersedia: menampilkannya
      // sebagai stok membuat resep terlihat bisa diserahkan padahal tidak.
      if (!isBatchExpired(b)) stockMap[key].qty += Number(b.qty || 0);
      if (b.price) stockMap[key].price = Number(b.price);
    });
    const list = [];
    const seen = new Set();
    getDrugCatalog().forEach((d) => {
      const key = d.name.toLowerCase();
      seen.add(key);
      const stk = stockMap[key];
      list.push({ name: d.name, form: d.form || (stk && stk.form) || 'tablet', category: d.category || 'Obat', price: stk ? stk.price : Number(d.defaultPrice || 0), defaultPrice: Number(d.defaultPrice || 0), stockQty: stk ? stk.qty : 0, source: stk ? 'katalog+stok' : 'katalog', catalogId: d.id });
    });
    Object.values(stockMap).forEach((s) => {
      if (!seen.has(s.name.toLowerCase())) {
        list.push({ name: s.name, form: s.form || 'tablet', category: s.category, price: s.price, defaultPrice: s.price, stockQty: s.qty, source: 'stok', catalogId: '' });
      }
    });
    list.sort((a, b) => a.name.localeCompare(b.name));
    if (!q) return list;
    return list.filter((x) => x.name.toLowerCase().includes(q));
  }

  function getSortedBatches(filterName = '') {
    const q = filterName.trim().toLowerCase();
    return state.pharmacyBatches
      .filter((b) => !q || b.name.toLowerCase().includes(q))
      .slice()
      .sort((a, b) => (a.expiryDate || '9999-12-31').localeCompare(b.expiryDate || '9999-12-31'));
  }

  function addAuditLog(moduleName, action, summary) {
    const role = getSessionRole();
    state.auditLogs.unshift({
      id: uid('aud'),
      timestamp: new Date().toISOString(),
      date: todayISO(),
      time: nowTime(),
      module: moduleName,
      action,
      summary,
      actorRole: role || undefined,
      actor: role === 'bidan' ? 'Bidan' : role === 'asisten' ? 'Asisten' : undefined
    });
    saveState();
  }

  function recordStockMovement({ itemName, batchNumber, batchId, type, qtyChange, balanceAfter, note, ref }) {
    state.stockMovements.unshift({
      id: uid('mov'),
      date: todayISO(),
      time: nowTime(),
      itemName,
      batchNumber: batchNumber || '-',
      // Penanda batch persisnya (audit 21 Des 2026 #5): nama+nomor
      // batch bisa kembar, id ini yang mengikat mutasi ke batch nyata.
      batchId: batchId || '',
      type,
      qtyChange: Number(qtyChange || 0),
      balanceAfter: Number(balanceAfter || 0),
      note: note || '',
      ref: ref || ''
    });
  }

  // ------------------------------------------------------------------
  // Kedaluwarsa dan FEFO (20 Des 2026, bug klinis paling berbahaya di
  // audit). Urutan FEFO lama mengurutkan dari tanggal kedaluwarsa
  // terawal TANPA menyaring yang sudah lewat, jadi batch yang sudah
  // kedaluwarsa justru selalu diserahkan duluan. Sekarang batch
  // kedaluwarsa dikecualikan sama sekali dari pemotongan stok; ia
  // hanya bisa dikeluarkan lewat stock opname atau dihapus Bidan.
  // Tanggal kedaluwarsa hari ini masih berlaku sampai hari itu habis.
  function isBatchExpired(batch, onDate) {
    return Boolean(batch && batch.expiryDate && batch.expiryDate < (onDate || todayISO()));
  }

  function usableBatchesFEFO(itemName) {
    return state.pharmacyBatches
      .filter((b) => b.name.toLowerCase() === String(itemName || '').toLowerCase()
        && Number(b.qty) > 0 && !isBatchExpired(b))
      .sort((a, b) => (a.expiryDate || '9999-12-31').localeCompare(b.expiryDate || '9999-12-31'));
  }

  // Pemeriksaan sebelum menyerahkan apa pun: berapa yang benar-benar
  // bisa diserahkan, dan berapa yang terkunci karena kedaluwarsa
  // (supaya pesan kekurangannya bisa menjelaskan sebabnya).
  function checkPharmacyStock(itemName) {
    const all = state.pharmacyBatches.filter(
      (b) => b.name.toLowerCase() === String(itemName || '').toLowerCase() && Number(b.qty) > 0
    );
    const expired = all.filter((b) => isBatchExpired(b));
    return {
      available: usableBatchesFEFO(itemName).reduce((n, b) => n + Number(b.qty || 0), 0),
      expiredQty: expired.reduce((n, b) => n + Number(b.qty || 0), 0),
      expiredBatches: expired.map((b) => b.batchNumber)
    };
  }

  // Potong stok FEFO (First Expired First Out, hanya yang masih berlaku)
  // + catat Kartu Stok. Pemanggil yang menyerahkan ke pasien wajib
  // memeriksa checkPharmacyStock dulu dan berhenti bila kurang; fungsi
  // ini sendiri tidak pernah menyentuh batch kedaluwarsa.
  function deductPharmacyFEFO(itemName, qtyNeeded, meta = {}) {
    let remaining = Number(qtyNeeded || 0);
    if (remaining <= 0) return { deducted: 0, remaining: 0, batchesUsed: [] };
    const candidates = usableBatchesFEFO(itemName);

    const batchesUsed = [];
    let deducted = 0;
    for (const batch of candidates) {
      if (remaining <= 0) break;
      const avail = Number(batch.qty);
      const take = Math.min(avail, remaining);
      batch.qty = avail - take;
      remaining -= take;
      deducted += take;
      batchesUsed.push({ batchNumber: batch.batchNumber, expiryDate: batch.expiryDate, qty: take });
      recordStockMovement({
        itemName: batch.name,
        batchNumber: batch.batchNumber,
        batchId: batch.id,
        type: 'keluar',
        qtyChange: -take,
        balanceAfter: batch.qty,
        note: meta.note || 'Penyerahan FEFO',
        ref: meta.ref || ''
      });
    }
    saveState();
    return { deducted, remaining, batchesUsed };
  }

  function addInvoiceFromClinical({ patientId, date, items, sourceLabel }) {
    if (!items || items.length === 0) return null;
    const total = items.reduce((s, it) => s + Number(it.price || 0) * Number(it.qty || 1), 0);
    const inv = {
      id: uid('inv'),
      invoiceNo: generateInvoiceNo(),
      patientId,
      date: date || todayISO(),
      sourceLabel: sourceLabel || 'Pelayanan',
      items,
      total,
      paidAmount: 0,
      method: '',
      status: 'belum_lunas',
      createdAt: new Date().toISOString()
    };
    state.invoices.unshift(inv);
    saveState();
    return inv;
  }

  function downloadCSV(filename, headers, rows) {
    const escapeCell = (v) => {
      let s = v === null || v === undefined ? '' : String(v);
      // Sel yang berawalan = + - @ (atau tab/CR lalu salah satunya) dibaca
      // Excel/Sheets sebagai rumus. Apostrof di depan menetralkannya,
      // jadi nama atau catatan pasien tidak bisa menjalankan rumus.
      if (/^[=+\-@\t\r]/.test(s) || /^\s+[=+\-@]/.test(s)) s = "'" + s;
      if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
      return s;
    };
    const lines = [headers.map(escapeCell).join(',')];
    rows.forEach((r) => lines.push(r.map(escapeCell).join(',')));
    const csvContent = '\uFEFF' + lines.join('\r\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    // Unduhan yang kemarin diam total sekarang selalu memberi tanda,
    // termasuk berapa baris isinya supaya berkas kosong ketahuan.
    showToast(`${filename} diunduh (${rows.length} baris data).`, rows.length ? 'success' : 'danger');
  }

  // Cetak juga memberi tanda. Dialog cetak peramban tidak memberi tahu
  // aplikasi apakah kertas benar-benar keluar, jadi bunyinya jujur:
  // yang dibuka adalah dialognya.
  function printWithToast(label) {
    showToast(`Membuka dialog cetak: ${label}. Bila dialognya tidak muncul, izinkan cetak untuk halaman ini di peramban.`);
    window.print();
  }

  // Toast (dirapikan 20 Des 2026, audit Impeccable + anti-slop).
  //
  // Toast sukses tidak lagi tampil atas janji. App.tsx menahannya lewat
  // __TPMB_GATE_TOAST__ sampai server benar-benar menerima state yang
  // menyertainya, dan membuangnya bila server gagal, jadi aplikasi tidak
  // pernah lagi berkata "tersimpan" untuk data yang tidak sampai.
  //
  // Wadahnya popover manual di App.tsx, jadi toast hidup di lapisan atas
  // yang sama dengan modal <dialog> dan tidak tenggelam di belakang
  // scrim. Pesan galat tinggal sampai ditutup sendiri; yang lain pergi
  // sendiri, kecuali fokus keyboard sedang ada di tombol tutupnya.
  function showToast(msg, type = 'info') {
    const render = () => {
      const container = document.getElementById('toast-container');
      if (!container) return;
      const icon = typeof window.__TPMB_ICON__ === 'function' ? window.__TPMB_ICON__ : () => '';
      const el = document.createElement('div');
      el.className = `toast${type === 'danger' ? ' toast-danger' : type === 'success' ? ' toast-success' : ''}`;
      if (type === 'danger') el.setAttribute('role', 'alert');
      el.innerHTML =
        icon(type === 'danger' ? 'peringatan' : type === 'success' ? 'centang-lingkaran' : 'tanya') +
        '<span class="toast-text"></span>' +
        `<button type="button" class="toast-close" aria-label="Tutup notifikasi">${icon('silang')}</button>`;
      el.querySelector('.toast-text').textContent = msg;

      const dismiss = () => {
        const hadFocus = el.contains(document.activeElement);
        el.remove();
        if (!container.children.length && container.matches(':popover-open')) container.hidePopover();
        if (hadFocus) {
          const next = container.querySelector('.toast-close');
          if (next) next.focus();
        }
      };
      el.querySelector('.toast-close').addEventListener('click', dismiss);

      // Pesan yang sama tidak ditumpuk dua kali; yang lama diganti baru.
      container.querySelectorAll('.toast-text').forEach((t) => {
        if (t.textContent === msg) t.closest('.toast')?.remove();
      });
      // Tumpukan dibatasi supaya layar HP tidak tertutup notifikasi lama.
      while (container.children.length >= 3) container.firstElementChild.remove();
      container.appendChild(el);
      // Dibuka ulang supaya lapisan atasnya berada di atas modal yang
      // mungkin baru saja dibuka.
      if (typeof container.showPopover === 'function') {
        if (container.matches(':popover-open')) container.hidePopover();
        container.showPopover();
      }
      if (type !== 'danger') {
        // Hilang sendiri dalam 3,5 detik; fokus keyboard di tombol
        // tutupnya menunda paling lama satu putaran lagi, tidak awet.
        let rounds = 0;
        const timer = setInterval(() => {
          rounds += 1;
          if (el.contains(document.activeElement) && rounds < 2) return;
          clearInterval(timer);
          dismiss();
        }, 3500);
      }
    };

    if (typeof window.__TPMB_GATE_TOAST__ === 'function') {
      window.__TPMB_GATE_TOAST__(type, render);
    } else {
      render();
    }
  }

  // SHA-256 pure JS fallback (untuk konteks file:// tanpa crypto.subtle)
  function sha256HexFallback(str) {
    const utf8 = unescape(encodeURIComponent(str));
    const bytes = [];
    for (let i = 0; i < utf8.length; i++) bytes.push(utf8.charCodeAt(i));
    const K = [
      0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
      0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
      0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
      0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
      0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
      0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
      0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
      0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
    ];
    const H = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
    const bitLen = bytes.length * 8;
    bytes.push(0x80);
    while ((bytes.length % 64) !== 56) bytes.push(0);
    for (let i = 7; i >= 0; i--) bytes.push((bitLen / Math.pow(2, i * 8)) & 0xff);
    const rotr = (n, x) => (x >>> n) | (x << (32 - n));
    for (let i = 0; i < bytes.length; i += 64) {
      const W = new Array(64);
      for (let t = 0; t < 16; t++) {
        W[t] = (bytes[i + t * 4] << 24) | (bytes[i + t * 4 + 1] << 16) | (bytes[i + t * 4 + 2] << 8) | bytes[i + t * 4 + 3];
      }
      for (let t = 16; t < 64; t++) {
        const s0 = rotr(7, W[t - 15]) ^ rotr(18, W[t - 15]) ^ (W[t - 15] >>> 3);
        const s1 = rotr(17, W[t - 2]) ^ rotr(19, W[t - 2]) ^ (W[t - 2] >>> 10);
        W[t] = (W[t - 16] + s0 + W[t - 7] + s1) | 0;
      }
      let [a, b, c, d, e, f, g, h] = H;
      for (let t = 0; t < 64; t++) {
        const S1 = rotr(6, e) ^ rotr(11, e) ^ rotr(25, e);
        const ch = (e & f) ^ ((~e) & g);
        const temp1 = (h + S1 + ch + K[t] + W[t]) | 0;
        const S0 = rotr(2, a) ^ rotr(13, a) ^ rotr(22, a);
        const maj = (a & b) ^ (a & c) ^ (b & c);
        const temp2 = (S0 + maj) | 0;
        h = g; g = f; f = e; e = (d + temp1) | 0;
        d = c; c = b; b = a; a = (temp1 + temp2) | 0;
      }
      H[0] = (H[0] + a) | 0; H[1] = (H[1] + b) | 0; H[2] = (H[2] + c) | 0; H[3] = (H[3] + d) | 0;
      H[4] = (H[4] + e) | 0; H[5] = (H[5] + f) | 0; H[6] = (H[6] + g) | 0; H[7] = (H[7] + h) | 0;
    }
    return H.map((v) => (v >>> 0).toString(16).padStart(8, '0')).join('');
  }

  async function hashPin(pin) {
    const clean = String(pin || '').trim();
    if (!clean) return '';
    const salted = `tpmb_pin_v1:${clean}`;
    try {
      if (typeof crypto !== 'undefined' && crypto.subtle && typeof TextEncoder !== 'undefined') {
        const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(salted));
        return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
      }
    } catch (e) {
      // Fallback ke SHA-256 JS murni
    }
    return sha256HexFallback(salted);
  }

  // Peran datang dari sesi server (App.tsx mengisinya sesudah server
  // menerima PIN). sessionStorage tidak lagi dipercaya menyebut peran,
  // dan hash PIN tidak pernah ada di peramban.
  function isAuthConfigured() {
    const auth = state.settings?.auth || {};
    return Boolean(window.__TPMB_ROLE__ || auth.bidanPinSet || auth.asistenPinSet);
  }

  function getSessionRole() {
    const r = window.__TPMB_ROLE__ || '';
    return (r === 'bidan' || r === 'asisten') ? r : '';
  }

  function setSessionRole() {
    // Sesi diterbitkan server; klien tidak bisa mengangkat perannya sendiri.
  }

  function clearSession() {
    // Keluar lewat window.__TPMB_LOGOUT__ yang mencabut token di server.
  }

  function isBidan() {
    return getSessionRole() === 'bidan';
  }

  function isAsisten() {
    return getSessionRole() === 'asisten';
  }

  function exportBackupPayload() {
    // Cadangan tidak memuat hash PIN (tidak ada di klien) maupun penanda
    // secret SATUSEHAT. Memulihkannya tidak pernah mengganti PIN yang
    // sedang berlaku.
    const data = JSON.parse(JSON.stringify(state));
    if (data.settings) {
      delete data.settings.auth;
      if (data.settings.satusehat) {
        delete data.settings.satusehat.clientSecret;
        delete data.settings.satusehat.clientSecretSet;
        delete data.settings.satusehat.clientSecretMasked;
      }
    }
    return {
      app: 'TPMB Pribadi',
      version: 4,
      exportedAt: new Date().toISOString(),
      storageKey: STORAGE_KEY,
      peringatan: 'DATA SENSITIF: berkas ini berisi rekam medis pasien tanpa enkripsi. Simpan di tempat aman, jangan kirim lewat chat atau email biasa. PIN dan secret tidak ikut di dalamnya.',
      data
    };
  }

  function restoreBackupPayload(parsed) {
    if (!parsed || typeof parsed !== 'object') {
      throw new Error('Berkas JSON tidak valid.');
    }
    const candidate = parsed.data && typeof parsed.data === 'object' ? parsed.data : parsed;
    if (!candidate.settings || !Array.isArray(candidate.patients)) {
      throw new Error('Struktur cadangan tidak sesuai format TPMB Pribadi.');
    }
    const def = defaultState();
    const cs = candidate.settings || {};
    state = {
      ...def,
      ...candidate,
      settings: {
        ...def.settings,
        ...cs,
        auth: { ...def.settings.auth, ...(cs.auth || {}) },
        satusehat: { ...def.settings.satusehat, ...(cs.satusehat || {}) },
        tariffs: Array.isArray(cs.tariffs) && cs.tariffs.length ? cs.tariffs : def.settings.tariffs,
        drugCatalog: Array.isArray(cs.drugCatalog) && cs.drugCatalog.length ? cs.drugCatalog : def.settings.drugCatalog,
        vaccines: Array.isArray(cs.vaccines) && cs.vaccines.length ? cs.vaccines : def.settings.vaccines,
        bookingSlots: Array.isArray(cs.bookingSlots) && cs.bookingSlots.length ? cs.bookingSlots : def.settings.bookingSlots
      },
      queueDisplay: {
        ...def.queueDisplay,
        ...(candidate.queueDisplay || {}),
        history: Array.isArray(candidate.queueDisplay?.history) ? candidate.queueDisplay.history : []
      }
    };
    saveState();
    addAuditLog('Pengaturan', 'Pulihkan Cadangan', `Data dipulihkan (${state.patients.length} pasien)`);
    return state;
  }

  // Parser CSV dengan dukungan tanda kutip & deteksi pemisah koma/titik-koma
  function parseCSV(text) {
    const clean = String(text || '').replace(/^\uFEFF/, '');
    const rawLines = [];
    let cur = '';
    let inQuotes = false;
    for (let i = 0; i < clean.length; i++) {
      const ch = clean[i];
      if (ch === '"') {
        cur += ch;
        if (inQuotes && clean[i + 1] === '"') {
          cur += clean[i + 1];
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if ((ch === '\n' || ch === '\r') && !inQuotes) {
        if (ch === '\r' && clean[i + 1] === '\n') i++;
        if (cur.trim() !== '') rawLines.push(cur);
        cur = '';
      } else {
        cur += ch;
      }
    }
    if (cur.trim() !== '') rawLines.push(cur);
    if (rawLines.length === 0) return { headers: [], rows: [] };

    const firstLine = rawLines[0];
    const commaCount = (firstLine.match(/,/g) || []).length;
    const semiCount = (firstLine.match(/;/g) || []).length;
    const delim = semiCount > commaCount ? ';' : ',';

    const splitLine = (line) => {
      const cells = [];
      let cell = '';
      let q = false;
      for (let i = 0; i < line.length; i++) {
        const c = line[i];
        if (c === '"') {
          if (q && line[i + 1] === '"') {
            cell += '"';
            i++;
          } else {
            q = !q;
          }
        } else if (c === delim && !q) {
          cells.push(cell.trim());
          cell = '';
        } else {
          cell += c;
        }
      }
      cells.push(cell.trim());
      return cells;
    };

    const headers = splitLine(rawLines[0]);
    const rows = rawLines.slice(1).map((ln, idx) => ({ lineNumber: idx + 2, cells: splitLine(ln) }));
    return { headers, rows };
  }

  // Format nomor surat dari Pengaturan (21 Des 2026). Penanda:
  // {tahun} {bulan} {bulan-romawi} {urut} {jenis}. Urut dihitung
  // dari register surat bulan berjalan lalu dinaikkan sampai nomor
  // hasilnya belum pernah terbit, jadi ganti format pun tidak
  // melahirkan nomor dobel.
  const LETTER_KIND = {
    skl: 'SKL', hamil: 'SKH', cuti: 'CUTI', imunisasi: 'IMUN',
    consent: 'CONSENT', resume: 'RESUME', rujukan: 'RUJUKAN',
  };
  function formatLetterNumber(template, dateISO, seq, type) {
    const [y, m] = String(dateISO || todayISO()).split('-');
    const roman = ['I','II','III','IV','V','VI','VII','VIII','IX','X','XI','XII'][Number(m) - 1] || '';
    return String(template || 'SK/{tahun}/{bulan}/{urut}')
      .replaceAll('{tahun}', y || '')
      .replaceAll('{bulan-romawi}', roman)
      .replaceAll('{bulan}', m || '')
      .replaceAll('{urut}', String(seq).padStart(3, '0'))
      .replaceAll('{jenis}', LETTER_KIND[type] || 'SK');
  }
  function nextLetterNumber(type) {
    const today = todayISO();
    const month = today.slice(0, 7);
    const letters = state.letters || [];
    let seq = letters.filter((l) => String(l.date || '').slice(0, 7) === month).length + 1;
    const used = new Set(letters.map((l) => String(l.number || '').trim().toLowerCase()));
    let number = formatLetterNumber(state.settings.letterNumberFormat, today, seq, type);
    while (used.has(number.toLowerCase())) {
      seq++;
      number = formatLetterNumber(state.settings.letterNumberFormat, today, seq, type);
    }
    return number;
  }

  return {
    STORAGE_KEY,
    getState,
    reloadFromStorage,
    saveState,
    resetAllData,
    uid,
    todayISO,
    nowTime,
    generateNoRM,
    formatLetterNumber,
    nextLetterNumber,
    generateInvoiceNo,
    nextQueueNumber,
    validatePatientFields,
    validateQtyPrice,
    isBatchExpired,
    usableBatchesFEFO,
    checkPharmacyStock,
    printWithToast,
    formatDateID,
    formatRupiah,
    calcAgeYears,
    calcAgeMonths,
    buildWaLink,
    getPatient,
    getDrugCatalog,
    getVaccines,
    findDrugByName,
    ensureDrugInCatalog,
    getDrugPickerList,
    getSortedBatches,
    deductPharmacyFEFO,
    recordStockMovement,
    addAuditLog,
    addInvoiceFromClinical,
    downloadCSV,
    showToast,
    hashPin,
    isAuthConfigured,
    getSessionRole,
    setSessionRole,
    clearSession,
    isBidan,
    isAsisten,
    exportBackupPayload,
    restoreBackupPayload,
    parseCSV
  };
})();
