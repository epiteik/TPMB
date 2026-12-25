// @ts-nocheck
// Port setia dari aplikasi TPMB Pribadi (agy) berkas app.js — lihat DATA-PLAN.md.
// Core Router, State & Modul Fondasi TPMB Pribadi
window.TPMB_APP = (function () {
  const S = window.TPMB_STORE;
  const R = window.TPMB_REF;
  const I = window.__TPMB_ICON__ || (() => '');

  let activeTab = 'beranda';
  let selectedPatientId = '';
  let pendingQueueExam = null;
  let editingTariffId = '';
  let editingDrugId = '';
  let editingVaccineId = '';
  const handlers = {};

  function getPendingQueueExam(patientId) {
    if (!pendingQueueExam) return null;
    if (patientId && pendingQueueExam.patientId !== patientId) return null;
    return { ...pendingQueueExam };
  }

  function clearPendingQueueExam() {
    pendingQueueExam = null;
  }

  const TAB_TITLES = {
    beranda: 'Beranda Operasional',
    antrean: 'Antrean Harian',
    pasien: 'Data Pasien & Rekam Medis',
    riwayat_pasien: 'Riwayat Pasien',
    workstation: 'Workstation Pemeriksaan Terpadu (SOAP)',
    anc: 'ANC Terpadu (10T, K1–K6 & KSPR)',
    persalinan: 'Persalinan & Partograf (Kala I–IV + BBL)',
    nifas: 'Kontrol Nifas (KF1–KF4) & Pemeriksaan BBL',
    kb: 'Pelayanan KB & Skrining WHO MEC',
    imunisasi: 'Imunisasi, Cold Chain, KIPI, Stunting & KPSP',
    lab: 'Lab PMB (8 Tes Sederhana)',
    usg: 'USG Kebidanan',
    iva_sadanis: 'IVA & SADANIS',
    wellness: 'Baby Spa & Home Care',
    audit: 'Riwayat / Audit Trail',
    farmasi: 'Instalasi Farmasi (Stok Batch FEFO)',
    kasir: 'Kasir & Tagihan',
    laporan: 'Laporan Bulanan Puskesmas (7 Berkas CSV)',
    surat: 'Suite Surat Keterangan & Cetak Ber-Kop',
    bridging: 'Bridging SATUSEHAT & BPJS PCare',
    pengaturan: 'Pengaturan Praktik & Tarif'
  };

  function guardBidanAction(actionLabel) {
    if (!S.isBidan()) {
      S.showToast(`Akses ditolak: Peran Asisten tidak diizinkan ${actionLabel}.`, 'danger');
      return false;
    }
    return true;
  }

  function syncAuthUI() {
    const roleBadge = document.getElementById('topbar-role');
    const lockBtn = document.getElementById('btn-lock-app');
    const authOn = S.isAuthConfigured();
    const role = S.getSessionRole();

    if (roleBadge) {
      if (!authOn) {
        roleBadge.textContent = 'Tanpa PIN';
        roleBadge.className = 'badge badge-warning';
      } else if (role === 'asisten') {
        roleBadge.textContent = 'Peran: Asisten';
        roleBadge.className = 'badge badge-info';
      } else {
        roleBadge.textContent = 'Peran: Bidan';
        roleBadge.className = 'badge badge-success';
      }
    }
    if (lockBtn) {
      lockBtn.classList.toggle('hidden', !authOn);
    }
    const navSet = document.querySelector('.nav-item[data-tab="pengaturan"]');
    if (navSet) {
      navSet.classList.toggle('hidden', !S.isBidan());
    }
  }

  function registerModule(tab, fn) {
    handlers[tab] = fn;
  }

  function getSelectedPatientId() {
    return selectedPatientId;
  }

  const patientChangeListeners = [];

  function onPatientChange(fn) {
    if (typeof fn === 'function') patientChangeListeners.push(fn);
  }

  function setSelectedPatientId(id) {
    const next = id || '';
    if (next === selectedPatientId) return;
    selectedPatientId = next;
    if (pendingQueueExam && pendingQueueExam.patientId !== selectedPatientId) {
      pendingQueueExam = null;
    }
    patientChangeListeners.forEach((fn) => { try { fn(selectedPatientId); } catch (e) {} });
  }

  function navigate(tab, patientId) {
    if (tab === 'pengaturan' && !S.isBidan()) {
      S.showToast('Akses ditolak: Asisten tidak dapat membuka Pengaturan.', 'danger');
      return;
    }
    if (tab !== 'workstation') {
      pendingQueueExam = null;
    }
    if (patientId !== undefined) setSelectedPatientId(patientId);
    activeTab = tab;
    document.querySelectorAll('.nav-item').forEach((btn) => {
      const isActive = btn.dataset.tab === tab;
      btn.classList.toggle('active', isActive);
      if (isActive) btn.setAttribute('aria-current', 'page');
      else btn.removeAttribute('aria-current');
    });
    document.getElementById('topbar-title').textContent = TAB_TITLES[tab] || tab;
    document.getElementById('sidebar').classList.remove('open');
    renderCurrent();
    window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
  }

  function syncTopbar() {
    const st = S.getState().settings;
    document.getElementById('sidebar-practice-name').textContent = st.practiceName || 'TPMB Pribadi';
    document.getElementById('sidebar-bidan-name').textContent = st.bidanName ? `Bidan ${st.bidanName}` : 'Praktik Mandiri Bidan';
    document.getElementById('topbar-date').textContent = S.formatDateID(S.todayISO());
    const sipbEl = document.getElementById('topbar-sipb');
    sipbEl.textContent = st.sipb ? `SIPB: ${st.sipb}` : '';
    sipbEl.classList.toggle('hidden', !st.sipb);
    syncAuthUI();
  }

  // Modal global: <dialog> asli, dibuka showModal() seperti dialog
  // konfirmasi di bawah (20 Des 2026, audit Impeccable + anti-slop R-32).
  //
  // Sebelumnya modal ini div bertumpuk z-index. Keyboard bisa berjalan
  // keluar ke halaman di belakangnya, Escape tidak menutup apa pun, dan
  // pembaca layar tidak pernah diberi tahu ada dialog, karena tidak ada
  // peran maupun namanya. Modern Web Guidance Google Chrome @1.0.2
  // (dialog): "The browser provides: inert page, focus containment, top
  // layer, ::backdrop, Esc and back-gesture dismissal, and focus return
  // to the invoker." Panduan yang sama melarang menempelkan role="dialog"
  // atau aria-modal dengan tangan, karena elemen aslinya sudah membawa
  // keduanya ke pohon aksesibilitas. Namanya datang dari aria-labelledby
  // ke judulnya di App.tsx.
  //
  // Isi dan alur tiap modal tidak berubah: pemanggilnya tetap mengisi
  // judul dan HTML yang sama, lalu memasang pendengarnya sendiri.
  function openModal(title, htmlContent) {
    const dlg = document.getElementById('modal-dialog');
    document.getElementById('modal-title').textContent = title;
    document.getElementById('modal-body').innerHTML = htmlContent;
    if (!dlg.open) dlg.showModal();
    // Fokus mendarat di kolom pertama bila modalnya formulir, kalau tidak
    // di tombol tutup. Tanpa ini fokus tinggal di elemen <dialog> dan
    // pengguna keyboard harus menebak di mana ia berada.
    const first =
      dlg.querySelector('#modal-body input:not([type="hidden"]):not(:disabled), #modal-body select:not(:disabled), #modal-body textarea:not(:disabled)') ||
      document.getElementById('modal-close');
    if (first) first.focus({ preventScroll: true });
  }

  function closeModal() {
    const dlg = document.getElementById('modal-dialog');
    if (dlg && dlg.open) dlg.close();
  }

  // Ketukan di luar dialog menutupnya, seperti backdrop lama. closedby
  // menangani peramban modern; cadangannya memeriksa posisi penunjuk,
  // bukan event.target, karena padding dialog juga melaporkan dialog
  // sebagai target. Tekan dan lepasnya harus sama-sama di luar supaya
  // seretan seleksi teks yang berakhir di scrim tidak ikut menutup.
  function wireModalDismiss() {
    const dlg = document.getElementById('modal-dialog');
    if (!dlg) return;
    dlg.setAttribute('closedby', 'any');
    if ('closedBy' in HTMLDialogElement.prototype) return;
    const outside = (e) => {
      const r = dlg.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    let pressedOutside = false;
    dlg.addEventListener('pointerdown', (e) => { pressedOutside = outside(e); });
    dlg.addEventListener('pointerup', (e) => {
      if (pressedOutside && outside(e)) dlg.close();
      pressedOutside = false;
    });
  }

  // ======================================================================
  // Dialog konfirmasi buatan aplikasi (20 Des 2026, perintah pemilik:
  // "konfirmasi jangan gunakan bawaan peramban").
  //
  // Menggantikan SELURUH confirm() bawaan peramban — yang di dalam iframe
  // Space memang bergantung pada shell dan bisa tidak pernah muncul,
  // sehingga aksinya diam-diam tidak berjalan. Perilakunya persis sama
  // seperti sebelumnya (safe-ui-ux: EXISTING -> PRESERVE): aksi hanya
  // berjalan bila tombol setuju ditekan; Batal, Escape, dan ketukan di
  // luar dialog sama-sama berarti tidak terjadi apa-apa. Bedanya cuma
  // bentuknya, plus alurnya jadi asinkron sehingga pemanggilnya menunggu
  // dengan await sebelum menyentuh data apa pun.
  //
  // Fondasinya elemen <dialog> + showModal() sesuai Modern Web Guidance
  // Google Chrome @1.0.2 (dialog): "The browser provides: inert page,
  // focus containment, top layer, ::backdrop, Esc and back-gesture
  // dismissal, and focus return to the invoker." Jadi perangkap fokus,
  // pengembalian fokus ke tombol pemicu, dan Escape tidak ditulis ulang
  // dengan tangan. Ketukan di luar memakai closedby="any" bila perambannya
  // mendukung, dengan cadangan pemeriksaan posisi penunjuk persis seperti
  // panduan itu bila tidak.
  // ======================================================================
  let confirmOpen = false;

  // Bila o.reasonLabel diisi, dialognya juga meminta alasan tertulis
  // dan tombol setuju tidak bisa ditekan sebelum alasannya ada. Mode
  // itu mengembalikan teks alasannya, atau null bila dibatalkan; mode
  // biasa tetap mengembalikan true/false seperti sebelumnya. Dipakai
  // untuk keputusan yang wajib bisa ditelusuri: KB WHO MEC kategori 3,
  // koreksi tagihan lunas, dan pengarsipan pasien.
  function confirmAction(opts) {
    const o = opts || {};
    // Satu dialog saja dalam satu waktu: ketukan kedua pada tombol pemicu
    // tidak boleh menumpuk dialog atau menjalankan aksinya dua kali.
    if (confirmOpen) return Promise.resolve(o.reasonLabel ? null : false);
    confirmOpen = true;

    return new Promise((resolve) => {
      const danger = o.danger !== false;
      const dlg = document.createElement('dialog');
      dlg.className = 'confirm-dialog no-print';
      dlg.setAttribute('role', 'alertdialog');
      dlg.setAttribute('aria-modal', 'true');
      dlg.setAttribute('aria-labelledby', 'confirm-dialog-title');
      dlg.setAttribute('aria-describedby', 'confirm-dialog-message');
      dlg.setAttribute('closedby', 'any');
      dlg.innerHTML = `
        <div class="confirm-inner">
          <div class="confirm-icon ${danger ? 'is-danger' : ''}" aria-hidden="true">${I(danger ? 'peringatan' : 'tanya')}</div>
          <h2 class="confirm-title" id="confirm-dialog-title">${escapeHtml(o.title || 'Yakin?')}</h2>
          <p class="confirm-message" id="confirm-dialog-message">${escapeHtml(o.message || '')}</p>
          ${o.reasonLabel ? `
            <div class="form-group confirm-reason">
              <label for="confirm-dialog-reason">${escapeHtml(o.reasonLabel)}</label>
              <textarea id="confirm-dialog-reason" rows="3" maxlength="500" placeholder="${escapeHtml(o.reasonPlaceholder || 'Tulis alasannya, ini tercatat di audit…')}"></textarea>
              <p class="confirm-reason-error hidden" id="confirm-dialog-reason-error" role="alert">Alasannya wajib ditulis dulu, minimal beberapa kata.</p>
            </div>` : ''}
          <form method="dialog" class="confirm-actions">
            <button type="submit" value="cancel" class="btn btn-secondary" ${danger && !o.reasonLabel ? 'autofocus' : ''}>${escapeHtml(o.cancelLabel || 'Batal')}</button>
            <button type="submit" value="confirm" id="confirm-dialog-ok" class="btn ${danger ? 'btn-danger' : 'btn-primary'}" ${danger || o.reasonLabel ? '' : 'autofocus'}>${escapeHtml(o.confirmLabel || 'Ya, Lanjutkan')}</button>
          </form>
        </div>`;
      document.body.appendChild(dlg);

      // Cadangan ketukan-di-luar untuk peramban tanpa closedby (Safari).
      // Posisi penunjuk yang diperiksa, bukan event.target, karena padding
      // dialog juga melaporkan dialog sebagai target; dan tekan maupun
      // lepasnya harus di luar supaya seretan seleksi teks yang berakhir di
      // scrim tidak ikut membatalkan.
      if (!('closedBy' in HTMLDialogElement.prototype)) {
        const outside = (e) => {
          const r = dlg.getBoundingClientRect();
          return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
        };
        let pressedOutside = false;
        dlg.addEventListener('pointerdown', (e) => { pressedOutside = outside(e); });
        dlg.addEventListener('pointerup', (e) => {
          if (pressedOutside && outside(e)) dlg.close('cancel');
          pressedOutside = false;
        });
      }

      // Alasan kosong menahan dialognya tetap terbuka dengan pesan di
      // dekat kolomnya, bukan menutup lalu diam-diam membatalkan.
      const reasonEl = dlg.querySelector('#confirm-dialog-reason');
      if (reasonEl) {
        dlg.querySelector('#confirm-dialog-ok').addEventListener('click', (e) => {
          if (reasonEl.value.trim().length < 4) {
            e.preventDefault();
            dlg.querySelector('#confirm-dialog-reason-error').classList.remove('hidden');
            reasonEl.focus();
          }
        });
        reasonEl.addEventListener('input', () => {
          if (reasonEl.value.trim().length >= 4) {
            dlg.querySelector('#confirm-dialog-reason-error').classList.add('hidden');
          }
        });
      }

      dlg.addEventListener('close', () => {
        // Escape dan gestur kembali tidak mengisi returnValue, jadi hanya
        // tombol setuju yang pernah terbaca sebagai persetujuan. Elemennya
        // dibuang sesudah tutup, jadi tidak ada nilai basi yang bisa bocor
        // ke konfirmasi berikutnya.
        const agreed = dlg.returnValue === 'confirm';
        const reason = reasonEl ? reasonEl.value.trim() : '';
        confirmOpen = false;
        dlg.remove();
        resolve(o.reasonLabel ? (agreed && reason ? reason : null) : agreed);
      }, { once: true });

      dlg.showModal();
      if (reasonEl) reasonEl.focus({ preventScroll: true });
    });
  }

  function escapeHtml(str) {
    if (str === null || str === undefined) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatPracticeAddress(raw) {
    const v = String(raw ?? '').trim();
    if (!v || v === '-' || /^alamat$/i.test(v)) return '';
    return v;
  }

  function buildKopHtml() {
    const set = S.getState().settings;
    const kopAddr = formatPracticeAddress(set.address);
    const kopPhone = String(set.phone || '').trim();
    const logoHtml = set.logoDataUrl
      ? `<img src="${escapeHtml(set.logoDataUrl)}" alt="Logo praktik" class="kop-logo" />`
      : '';
    return `
      <div class="letter-kop ${set.logoDataUrl ? 'has-logo' : ''}">
        ${logoHtml}
        <div class="letter-kop-text">
          <h2>${escapeHtml(set.practiceName || 'PRAKTIK MANDIRI BIDAN')}</h2>
          <p>Penanggung Jawab: ${escapeHtml(set.bidanName || '-')} | SIPB: ${escapeHtml(set.sipb || '-')}</p>
          <p>${kopAddr ? `${escapeHtml(kopAddr)} | ` : ''}Telp/WA: ${escapeHtml(kopPhone || '-')}</p>
        </div>
      </div>
    `;
  }

  function buildSignatureHtml(dateStr) {
    const set = S.getState().settings;
    const dText = S.formatDateID(dateStr || S.todayISO());
    const ttdImg = set.ttdDataUrl ? `<img src="${escapeHtml(set.ttdDataUrl)}" alt="Tanda tangan bidan" class="sign-ttd-img" />` : '';
    const stampImg = set.stampDataUrl ? `<img src="${escapeHtml(set.stampDataUrl)}" alt="Stempel praktik" class="sign-stamp-img" />` : '';
    const hasVisualSign = Boolean(set.ttdDataUrl || set.stampDataUrl);
    return `
      <div class="letter-sign">
        <div class="letter-sign-box">
          <div>${escapeHtml(set.city || 'Indonesia')}, ${dText}</div>
          <div>Bidan Penanggung Jawab,</div>
          <div class="sign-visual-wrap" style="min-height:${hasVisualSign ? '70px' : '55px'};">
            ${stampImg}
            ${ttdImg}
          </div>
          <div><strong>${escapeHtml(set.bidanName || 'Bidan Praktik')}</strong><br/>SIPB: ${escapeHtml(set.sipb || '-')}</div>
        </div>
      </div>
    `;
  }

  // ======================================================================
  // Box pencarian pasien (20 Des 2026, permintaan pemilik: "bisa tambah box
  // pencarian pasien tidak supaya tidak capek Dropdown").
  //
  // Satu komponen combobox dipakai di SEMUA titik pilih pasien, menggantikan
  // <select> panjang yang harus digeser satu per satu:
  //   1. Pilih Pasien Aktif (renderPatientSelector) — Workstation SOAP, ANC,
  //      Persalinan, Nifas & BBL, KB, Imunisasi, Lab PMB, USG, IVA & SADANIS,
  //      Baby Spa & Home Care, dan Suite Surat Cetak.
  //   2. Tambah Antrean Hari Ini (#q-patient).
  //   3. Buat Tagihan Manual di Kasir (#inv-pat).
  //   4. Catat Hasil Lab PMB Tambahan di Laporan (#ql-pat).
  //   5. Pencatatan Klaim Non-Kapitasi BPJS di Bridging (#bp-pat).
  // Kolom cari di daftar Data Pasien sudah ada sejak semula dan tidak diubah.
  //
  // Perilaku sesudah pasien terpilih tidak berubah sama sekali (safe-ui-ux:
  // EXISTING -> PRESERVE). Komponen ini menyimpan id pasien di input
  // tersembunyi dengan id yang persis sama seperti <select> lamanya, jadi
  // setiap penangan submit tetap membaca document.getElementById(id).value
  // tanpa tahu dropdown-nya sudah berganti bentuk. Label formulirnya pun
  // tetap kata per kata.
  //
  // Polanya combobox APG dengan aria-activedescendant: fokus tidak pernah
  // meninggalkan kolom ketik, panah atas-bawah menggerakkan penanda aktif,
  // Enter memilih, Escape menutup dan mengembalikan teks pilihan terakhir.
  // Modern Web Guidance @1.0.2 (viewport-aware-dropdowns) mengingatkan
  // panel melayang bukan pola aksesibel dengan sendirinya — "layer that
  // pattern's full semantics and keyboard contract on top" — jadi kontrak
  // combobox-nya ditulis lengkap di sini, bukan sekadar div yang muncul.
  // Anchor positioning dari panduan yang sama tidak dipakai: dukungannya
  // masih terbatas, sedangkan panel absolute yang sudah dipakai daftar obat
  // bekerja di semua peramban klinik. Panel membalik ke atas sendiri bila
  // ruang di bawah kolom tidak cukup.
  //
  // Penyaringannya murni di memori dari data pasien yang sudah termuat, jadi
  // tidak ada permintaan server per ketikan. Pencarian tidak mengubah data
  // apa pun sebelum sebuah hasil benar-benar dipilih.
  const PATIENT_SEARCH_LIMIT = 20;
  // Kolom yang baru digambar ulang sesudah memilih pasien aktif menerima
  // fokusnya kembali tanpa membuka daftarnya lagi.
  const patientSearchSkipOpen = {};

  // Huruf besar/kecil dan tanda diakritik tidak membedakan, supaya "SITI",
  // "siti", dan nama beraksen tetap ketemu.
  function normalizeSearchText(value) {
    return String(value || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .trim();
  }

  // Nomor HP ditulis orang dengan banyak rupa: 0812-3456, +62 812 3456,
  // 628123456. Keduanya, yang tersimpan dan yang diketik, diturunkan ke
  // bentuk 08... yang sama sebelum dibandingkan.
  function normalizeSearchDigits(value) {
    let d = String(value || '').replace(/[^0-9]/g, '');
    if (d.startsWith('62') && d.length > 9) d = '0' + d.slice(2);
    return d;
  }

  function patientSearchLabel(p) {
    return p ? `${p.name || ''} (${p.noRM || '-'})` : '';
  }

  // Keterangan pembeda di tiap hasil. Nama yang sama persis itu nyata di satu
  // desa, jadi tanggal lahir, nomor HP, dan alamat ikut tampil; memilih
  // pasien yang keliru jauh lebih mahal daripada satu baris teks tambahan.
  function patientSearchMeta(p) {
    const parts = [];
    const age = S.calcAgeYears(p.dob);
    parts.push(`${p.sex === 'L' ? 'L' : 'P'}${age !== '' ? `, ${age} th` : ''}`);
    if (p.dob) parts.push(`Lahir ${S.formatDateID(p.dob)}`);
    if (p.phone) parts.push(`HP ${p.phone}`);
    if (p.nik) parts.push(`NIK ${p.nik}`);
    if (p.bpjsNumber) parts.push(`BPJS ${p.bpjsNumber}`);
    if (p.address) parts.push(p.address);
    return parts.join(' • ');
  }

  // Cocok sebagian kata, dan tiap kata yang diketik harus ketemu di salah
  // satu kolom. Jadi "siti 0812" atau "aminah pringgabaya" mempersempit,
  // bukan malah mengosongkan hasil seperti pencarian satu string utuh.
  function searchPatients(query) {
    // Pasien yang diarsipkan tidak muncul di box pencarian mana pun;
    // riwayat klinisnya tetap utuh dan ia bisa diaktifkan lagi di
    // Data Pasien.
    const patients = (S.getState().patients || []).filter((x) => !x.archived);
    const tokens = normalizeSearchText(query).split(/\s+/).filter(Boolean);
    if (!tokens.length) {
      return { total: patients.length, items: patients.slice(0, PATIENT_SEARCH_LIMIT) };
    }
    const scored = [];
    patients.forEach((p, index) => {
      const text = normalizeSearchText(
        [p.name, p.noRM, p.nik, p.phone, p.bpjsNumber, p.address].filter(Boolean).join(' ')
      );
      const digits = [p.noRM, p.nik, p.phone, p.bpjsNumber]
        .filter(Boolean)
        .map(normalizeSearchDigits)
        .join(' ');
      const matches = tokens.every((token) => {
        if (text.includes(token)) return true;
        const tokenDigits = normalizeSearchDigits(token);
        return tokenDigits.length >= 2 && digits.includes(tokenDigits);
      });
      if (!matches) return;
      // Yang paling mungkin dimaksud naik duluan: No. RM persis, lalu nama
      // yang diawali ketikan, lalu nama yang memuatnya. Urutan aslinya tetap
      // jadi penentu seri supaya daftar tidak melompat-lompat.
      const q = tokens.join(' ');
      const name = normalizeSearchText(p.name);
      let rank = 3;
      if (normalizeSearchText(p.noRM) === q || normalizeSearchDigits(p.noRM) === normalizeSearchDigits(q)) rank = 0;
      else if (name.startsWith(tokens[0])) rank = 1;
      else if (name.includes(tokens[0])) rank = 2;
      scored.push({ p, index, rank });
    });
    scored.sort((a, b) => a.rank - b.rank || a.index - b.index);
    return {
      total: scored.length,
      items: scored.slice(0, PATIENT_SEARCH_LIMIT).map((x) => x.p)
    };
  }

  // opts: { id, label, labelClass, selectedId, required, onSelect }
  // onSelect(patientId) dipanggil sesudah pilihan benar-benar berubah, dan
  // hanya bila pemanggil memang memberinya fungsi.
  function renderPatientSearchField(opts) {
    const id = opts.id;
    const selected = S.getPatient(opts.selectedId || '');
    const hintId = `${id}-hint`;
    setTimeout(() => bindPatientSearchField(opts), 0);
    return `
      <label ${opts.labelClass ? `class="${opts.labelClass}" ` : ''}for="${id}-search">${opts.label}</label>
      <div class="patient-search${selected ? ' has-selection' : ''}" id="${id}-wrap">
        <span class="patient-search-icon" aria-hidden="true">${I('cari')}</span>
        <input type="text" id="${id}-search" role="combobox" aria-autocomplete="list"
          aria-expanded="false" aria-controls="${id}-listbox" aria-describedby="${hintId}"
          autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="search"
          ${opts.required ? 'required' : ''}
          placeholder="Ketik nama, No. RM, NIK, atau nomor HP…"
          value="${escapeHtml(patientSearchLabel(selected))}" />
        <button type="button" class="patient-search-clear${selected ? '' : ' hidden'}" id="${id}-clear"
          aria-label="Hapus pilihan pasien">Ganti</button>
        <input type="hidden" id="${id}" value="${escapeHtml(selected ? selected.id : '')}" />
        <div class="patient-search-panel hidden" id="${id}-panel">
          <p class="patient-search-note hidden" id="${id}-note"></p>
          <div class="patient-search-list" role="listbox" id="${id}-listbox" aria-label="Hasil pencarian pasien"></div>
          <p class="patient-search-more hidden" id="${id}-more"></p>
        </div>
        <p class="visually-hidden" role="status" id="${id}-status"></p>
      </div>
      <p class="patient-search-hint" id="${hintId}">Ketik beberapa huruf atau angka, lalu pilih pasiennya dari daftar yang muncul.</p>
    `;
  }

  function bindPatientSearchField(opts) {
    const id = opts.id;
    const input = document.getElementById(`${id}-search`);
    if (!input || input.dataset.bound) return;
    input.dataset.bound = '1';
    const wrap = document.getElementById(`${id}-wrap`);
    const hidden = document.getElementById(id);
    const panel = document.getElementById(`${id}-panel`);
    const list = document.getElementById(`${id}-listbox`);
    const note = document.getElementById(`${id}-note`);
    const more = document.getElementById(`${id}-more`);
    const status = document.getElementById(`${id}-status`);
    const clearBtn = document.getElementById(`${id}-clear`);

    // Pilihan yang sudah sah, terpisah dari teks yang sedang diketik. Selama
    // mengetik, input tersembunyi dikosongkan supaya formulir tidak bisa
    // terkirim membawa pasien lama di balik teks yang sudah berubah; tetapi
    // pilihan sahnya dipegang di sini, dan Escape atau berpindah kolom
    // mengembalikannya utuh.
    let committedId = hidden.value || '';
    let items = [];
    let activeIndex = -1;
    let open = false;

    const announce = (text) => { status.textContent = text; };

    function syncValidity() {
      if (!opts.required) return;
      input.setCustomValidity(
        hidden.value ? '' : 'Pilih pasien dari daftar hasil pencarian dulu.'
      );
    }

    function syncClear() {
      const show = Boolean(committedId || input.value);
      clearBtn.classList.toggle('hidden', !show);
      clearBtn.textContent = committedId && hidden.value ? 'Ganti' : 'Hapus';
      clearBtn.setAttribute(
        'aria-label',
        committedId && hidden.value ? 'Hapus pilihan pasien' : 'Hapus teks pencarian pasien'
      );
      wrap.classList.toggle('has-selection', Boolean(committedId && hidden.value));
      input.title = input.value;
    }

    function closePanel() {
      open = false;
      activeIndex = -1;
      panel.classList.add('hidden');
      input.setAttribute('aria-expanded', 'false');
      input.removeAttribute('aria-activedescendant');
    }

    function paintActive(scroll) {
      const options = list.querySelectorAll('[role="option"]');
      options.forEach((el, i) => el.classList.toggle('is-active', i === activeIndex));
      const active = options[activeIndex];
      if (active) {
        input.setAttribute('aria-activedescendant', active.id);
        if (scroll) active.scrollIntoView({ block: 'nearest' });
      } else {
        input.removeAttribute('aria-activedescendant');
      }
    }

    function renderResults(query, activateFirst) {
      const result = searchPatients(query);
      items = result.items;
      const typed = Boolean(String(query || '').trim());
      const totalPatients = (S.getState().patients || []).length;

      if (!totalPatients) {
        note.textContent = 'Belum ada pasien terdaftar. Tambah pasien di menu Data Pasien dulu.';
        note.classList.remove('hidden');
      } else if (!result.total) {
        note.textContent = `Tidak ada pasien yang cocok dengan "${String(query).trim()}". Periksa ejaannya, atau tambah pasiennya di menu Data Pasien.`;
        note.classList.remove('hidden');
      } else if (!typed) {
        note.textContent = 'Ketik nama, No. RM, NIK, atau nomor HP untuk mempersempit daftar ini.';
        note.classList.remove('hidden');
      } else {
        note.textContent = '';
        note.classList.add('hidden');
      }

      list.innerHTML = items.map((p, i) => `
        <div class="patient-search-option" role="option" id="${id}-option-${i}"
          aria-selected="${p.id === committedId ? 'true' : 'false'}" data-patient-id="${escapeHtml(p.id)}">
          <span class="patient-search-option-head">
            <strong>${escapeHtml(p.name || '-')}</strong>
            <span class="patient-search-rm">${escapeHtml(p.noRM || '-')}</span>
          </span>
          <span class="patient-search-option-meta">${escapeHtml(patientSearchMeta(p))}</span>
        </div>`).join('');

      if (result.total > items.length) {
        more.textContent = `Menampilkan ${items.length} dari ${result.total} pasien. Ketik lebih banyak huruf atau angka untuk mempersempit.`;
        more.classList.remove('hidden');
      } else {
        more.textContent = '';
        more.classList.add('hidden');
      }

      // Hasil pertama langsung terpenanda sesudah mengetik, jadi Enter saja
      // sudah memilihnya. Saat daftar baru dibuka tanpa ketikan, tidak ada
      // yang terpenanda: Enter tidak boleh memilih pasien pertama diam-diam.
      activeIndex = activateFirst && items.length ? 0 : items.findIndex((p) => p.id === committedId && !typed);
      paintActive(false);
      list.scrollTop = 0;

      if (!totalPatients) announce('Belum ada pasien terdaftar.');
      else if (!result.total) announce(`Tidak ada pasien yang cocok dengan ${String(query).trim()}.`);
      else announce(`${result.total} pasien ditemukan${result.total > items.length ? `, ${items.length} pertama ditampilkan` : ''}. Pakai panah atas bawah lalu Enter untuk memilih.`);
    }

    function openPanel(query, activateFirst) {
      renderResults(query, activateFirst);
      open = true;
      panel.classList.remove('hidden');
      input.setAttribute('aria-expanded', 'true');
      // Panel membalik ke atas bila ruang di bawah kolom sempit, misalnya
      // formulir lab di dasar halaman Laporan.
      const rect = input.getBoundingClientRect();
      const spaceBelow = window.innerHeight - rect.bottom;
      panel.classList.toggle('is-up', spaceBelow < 260 && rect.top > spaceBelow);
    }

    function choose(p) {
      if (!p) return;
      committedId = p.id;
      hidden.value = p.id;
      input.value = patientSearchLabel(p);
      closePanel();
      syncValidity();
      syncClear();
      announce(`${p.name}, ${p.noRM}, terpilih.`);
      if (typeof opts.onSelect === 'function') opts.onSelect(p.id);
      if (!document.contains(input)) {
        setTimeout(() => {
          const fresh = document.getElementById(`${id}-search`);
          if (!fresh) return;
          patientSearchSkipOpen[id] = true;
          fresh.focus({ preventScroll: true });
        }, 0);
      }
    }

    function clearSelection(refocus) {
      const hadSelection = Boolean(committedId);
      committedId = '';
      hidden.value = '';
      input.value = '';
      syncValidity();
      syncClear();
      if (hadSelection && typeof opts.onSelect === 'function') {
        // Pemanggil yang menggambar ulang halaman (pasien aktif) mengganti
        // kolom ini seluruhnya, jadi fokus dikembalikan ke kolom barunya.
        opts.onSelect('');
        if (refocus) {
          setTimeout(() => {
            const fresh = document.getElementById(`${id}-search`);
            if (fresh) fresh.focus();
          }, 0);
        }
        return;
      }
      if (refocus) {
        input.focus();
        openPanel('', false);
      }
    }

    function restoreCommitted() {
      const p = S.getPatient(committedId);
      committedId = p ? p.id : '';
      hidden.value = committedId;
      input.value = patientSearchLabel(p);
      syncValidity();
      syncClear();
    }

    input.addEventListener('input', () => {
      // Teks berubah berarti pilihan lama tidak lagi digambarkan kolom ini.
      hidden.value = '';
      syncValidity();
      syncClear();
      openPanel(input.value, Boolean(input.value.trim()));
    });

    input.addEventListener('focus', () => {
      if (patientSearchSkipOpen[id]) { delete patientSearchSkipOpen[id]; return; }
      // Kolom yang sudah berisi pasien membuka daftar penuh, bukan hasil
      // saringan dari nama pasien itu sendiri, dan teksnya terpilih supaya
      // ketikan pertama langsung menggantikannya.
      if (committedId && hidden.value) input.select();
      openPanel(committedId && hidden.value ? '' : input.value, false);
    });

    input.addEventListener('click', () => {
      // Ketukan menempatkan kursor dan membatalkan seleksi dari penangan
      // fokus, jadi tanpa ini ketikan pertama menyisip di tengah nama
      // pasien lama alih-alih menggantikannya.
      if (committedId && hidden.value) input.select();
      if (!open) openPanel(committedId && hidden.value ? '' : input.value, false);
    });

    input.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        if (!open) {
          openPanel(committedId && hidden.value ? '' : input.value, false);
          if (!items.length) return;
          activeIndex = e.key === 'ArrowDown' ? 0 : items.length - 1;
        } else if (items.length) {
          const step = e.key === 'ArrowDown' ? 1 : -1;
          activeIndex = activeIndex < 0
            ? (step > 0 ? 0 : items.length - 1)
            : (activeIndex + step + items.length) % items.length;
        }
        paintActive(true);
        return;
      }
      if (e.key === 'Enter' && open && activeIndex >= 0 && items[activeIndex]) {
        e.preventDefault();
        choose(items[activeIndex]);
        return;
      }
      if (e.key === 'Escape') {
        if (open) {
          e.preventDefault();
          closePanel();
          restoreCommitted();
        }
        return;
      }
      if (e.key === 'Tab' && open) {
        closePanel();
        restoreCommitted();
      }
    });

    // Ketukan pada hasil tidak boleh memindahkan fokus lebih dulu, karena
    // blur-nya akan menutup panel sebelum kliknya sempat sampai. Seretan
    // untuk menggulir daftar di HP tetap bebas: yang dicegah hanya mousedown,
    // dan peramban sentuh baru mengirimnya bila jarinya tidak menggeser.
    list.addEventListener('mousedown', (e) => {
      if (e.target.closest('[role="option"]')) e.preventDefault();
    });
    list.addEventListener('click', (e) => {
      const option = e.target.closest('[role="option"]');
      if (!option) return;
      choose(S.getPatient(option.dataset.patientId));
    });
    list.addEventListener('mousemove', (e) => {
      const option = e.target.closest('[role="option"]');
      if (!option) return;
      const i = Array.from(list.querySelectorAll('[role="option"]')).indexOf(option);
      if (i >= 0 && i !== activeIndex) {
        activeIndex = i;
        paintActive(false);
      }
    });

    clearBtn.addEventListener('mousedown', (e) => e.preventDefault());
    clearBtn.addEventListener('click', () => clearSelection(true));

    wrap.addEventListener('focusout', (e) => {
      if (wrap.contains(e.relatedTarget)) return;
      closePanel();
      restoreCommitted();
    });

    syncValidity();
    syncClear();
  }

  // Banner pilih pasien bersama untuk modul klinis
  function renderPatientSelector(onChangeCallback) {
    const p = S.getPatient(selectedPatientId);
    // Beberapa modul lama memanggil ini dengan judul modul sebagai string,
    // bukan fungsi. Dropdown lama memanggil argumen itu apa adanya, jadi
    // memilih pasien di Lab, USG, IVA, dan Baby Spa sebenarnya menabrak
    // "onChangeCallback is not a function" sesudah pasiennya berganti.
    // Sekarang hanya fungsi sungguhan yang dipanggil.
    const searchField = renderPatientSearchField({
      id: 'global-patient-select',
      label: 'Pilih Pasien Aktif:',
      labelClass: 'patient-select-label',
      selectedId: selectedPatientId,
      onSelect: (patientId) => {
        setSelectedPatientId(patientId);
        if (typeof onChangeCallback === 'function') onChangeCallback(selectedPatientId);
        else renderCurrent();
      }
    });

    const html = `
      <div class="patient-banner">
        <div class="patient-select-wrap">
          ${searchField}
        </div>
        ${p ? `
          <div class="flex flex-wrap gap-8 items-center">
            <div>
              <strong>${escapeHtml(p.name)}</strong> (${escapeHtml(p.noRM)})<br/>
              <span class="text-muted">NIK: ${escapeHtml(p.nik || '-')} • HP: ${escapeHtml(p.phone || '-')} • ${escapeHtml(p.category || 'Umum')}</span>
            </div>
            ${p.allergies ? `<span class="allergy-pill">${I('peringatan')} ALERGI: ${escapeHtml(p.allergies)}</span>` : '<span class="badge badge-success">Tidak ada alergi tercatat</span>'}
            ${(!p.nik || !p.dob || !p.address) ? `<button type="button" class="btn btn-sm btn-secondary" data-tpmb-act="openEditPatientModal" data-tpmb-a1="${escapeHtml(p.id)}">Lengkapi Identitas</button>` : ''}
          </div>
        ` : '<div class="text-muted">Belum ada pasien dipilih. Tambah pasien di menu <strong>Data Pasien</strong> bila masih kosong.</div>'}
      </div>
    `;

    return html;
  }

  function renderCurrent() {
    syncTopbar();
    const container = document.getElementById('main-content');
    const fn = handlers[activeTab];
    if (fn) fn(container);
    else container.innerHTML = '<div class="card">Modul tidak ditemukan.</div>';
  }

  // Hitungan tanggal kalender murni (tanpa jam), supaya "besok" dan
  // "terlewat 3 hari" tidak bergeser mengikuti jam layar dibuka.
  function addDaysISO(iso, days) {
    const d = new Date(iso + 'T00:00:00');
    d.setDate(d.getDate() + days);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }
  function daysFromToday(iso) {
    return Math.round((new Date(iso + 'T00:00:00') - new Date(S.todayISO() + 'T00:00:00')) / 86400000);
  }
  function dueLabel(iso) {
    const n = daysFromToday(iso);
    if (n < 0) return { text: `Terlewat ${-n} hari`, cls: 'badge-danger' };
    if (n === 0) return { text: 'Hari ini', cls: 'badge-warning' };
    if (n === 1) return { text: 'Besok', cls: 'badge-warning' };
    return { text: `${n} hari lagi`, cls: 'badge-muted' };
  }

  // Catatan suhu cold chain paling akhir. Peringatan suhunya menetap
  // selama catatan terakhir di luar 2-8°C: ia baru hilang sesudah ada
  // catatan baru yang normal, bukan sesudah toastnya lewat (20 Des 2026,
  // kemarin peringatan ini hanya toast sesaat yang gampang terlewat).
  function latestColdChain() {
    const logs = (S.getState().coldChainLogs || []).slice();
    if (!logs.length) return null;
    logs.sort((a, b) => String(b.date).localeCompare(String(a.date))
      || (b.shift === 'Sore' ? 1 : 0) - (a.shift === 'Sore' ? 1 : 0));
    const last = logs[0];
    const temp = Number(last.temp);
    return { ...last, temp, ok: temp >= 2 && temp <= 8 };
  }
  function coldChainAlertHtml(withButton) {
    const last = latestColdChain();
    if (!last || last.ok) return '';
    return `
      <div class="alert alert-danger flex justify-between items-center flex-wrap gap-8" role="alert">
        <span>${I('peringatan')} <strong>Suhu lemari vaksin di luar 2-8°C.</strong>
        Catatan terakhir ${escapeHtml(last.temp)}°C (${escapeHtml(last.shift || '')}, ${S.formatDateID(last.date)}).
        Periksa lemari dan keadaan vaksin sebelum dipakai; peringatan ini tinggal sampai ada catatan suhu baru yang normal.</span>
        ${withButton ? '<button class="btn btn-sm btn-danger" data-tpmb-act="navigate" data-tpmb-a1="imunisasi">Catat Suhu Sekarang</button>' : ''}
      </div>`;
  }

  // ==================== 1. BERANDA ====================
  registerModule('beranda', (el) => {
    const st = S.getState();
    const today = S.todayISO();
    const monthPrefix = today.slice(0, 7);

    const todayQueues = st.queues.filter((q) => q.date === today);
    const activeQueues = todayQueues.filter((q) => q.status === 'menunggu' || q.status === 'diperiksa');

    const todayIncome = st.invoices
      .filter((inv) => inv.status === 'lunas' && inv.date === today)
      .reduce((s, inv) => s + Number(inv.paidAmount || inv.total || 0), 0);

    const monthIncome = st.invoices
      .filter((inv) => inv.status === 'lunas' && (inv.date || '').startsWith(monthPrefix))
      .reduce((s, inv) => s + Number(inv.paidAmount || inv.total || 0), 0);

    const unpaidCount = st.invoices.filter((inv) => inv.status === 'belum_lunas').length;

    // Pengingat WA: hanya jendela yang masuk akal untuk dihubungi
    // sekarang, yaitu terlewat paling lama 7 hari sampai 7 hari ke
    // depan (20 Des 2026). Sebelumnya komentarnya mengaku menyaring
    // tanggal padahal kodenya mengambil semuanya lalu memotong 8 yang
    // paling tua, jadi kartunya penuh jadwal tahun lalu. Per pasien dan
    // per jenis hanya catatan paling barunya yang dihitung, karena
    // kunjungan berikutnya selalu menggantikan jadwal sebelumnya.
    const windowStart = addDaysISO(today, -7);
    const windowEnd = addDaysISO(today, 7);
    const latestByPatient = (records) => {
      const byId = {};
      records.forEach((r) => {
        const cur = byId[r.patientId];
        if (!cur || String(r.date || '') > String(cur.date || '')) byId[r.patientId] = r;
      });
      return Object.values(byId);
    };
    const reminders = [];
    const collect = (records, type, noteOf) => {
      latestByPatient(records).forEach((r) => {
        if (!r.nextVisitDate || r.nextVisitDate < windowStart || r.nextVisitDate > windowEnd) return;
        const pat = S.getPatient(r.patientId);
        if (!pat || pat.archived) return;
        reminders.push({ type, patientId: r.patientId, date: r.nextVisitDate, note: noteOf(r) });
      });
    };
    collect(st.ancRecords, 'ANC', (r) => `Kontrol ANC (${r.visitLabel || 'K'})`);
    collect(st.kbRecords, 'KB', (r) => `Kunjungan ulang KB ${r.method}`);
    collect(st.immunizations, 'Imunisasi', () => 'Jadwal imunisasi lanjutan');
    reminders.sort((a, b) => a.date.localeCompare(b.date));

    // HPL mendekat: dari catatan ANC paling baru tiap ibu, taksiran
    // persalinan 14 hari yang lalu sampai 30 hari ke depan. Ibu yang
    // persalinannya sudah tercatat sesudah ANC itu tidak ditampilkan
    // lagi, supaya kartunya tidak menyuruh menyiapkan persalinan yang
    // sudah terjadi.
    const hplSoon = latestByPatient(st.ancRecords.filter((r) => r.hpl))
      .filter((r) => r.hpl >= addDaysISO(today, -14) && r.hpl <= addDaysISO(today, 30))
      .filter((r) => !st.deliveries.some((d) => d.patientId === r.patientId && String(d.date || '') >= String(r.date || '')))
      .map((r) => ({ record: r, patient: S.getPatient(r.patientId) }))
      .filter((x) => x.patient && !x.patient.archived)
      .sort((a, b) => a.record.hpl.localeCompare(b.record.hpl));

    const pendingBookingCount = (st.bookings || []).filter((b) => b.status === 'menunggu').length;

    // Stok: yang sudah kedaluwarsa dipisah dari yang hampir. Dulu
    // keduanya satu daftar "hampir kedaluwarsa", jadi batch yang sudah
    // tidak boleh diserahkan terlihat sama mendesaknya dengan yang
    // masih punya waktu dua bulan.
    const expLimitISO = addDaysISO(today, 60);
    const expiredBatches = st.pharmacyBatches
      .filter((b) => S.isBatchExpired(b) && Number(b.qty) > 0)
      .sort((a, b) => String(a.expiryDate).localeCompare(String(b.expiryDate)));
    const nearExp = st.pharmacyBatches
      .filter((b) => b.expiryDate && !S.isBatchExpired(b) && b.expiryDate <= expLimitISO && Number(b.qty) > 0)
      .sort((a, b) => String(a.expiryDate).localeCompare(String(b.expiryDate)));
    const lowStock = st.pharmacyBatches.filter((b) => !S.isBatchExpired(b) && Number(b.qty) <= Number(b.minStock || 5));

    el.innerHTML = `
      ${!S.isAuthConfigured() ? `
        <div class="alert alert-info flex justify-between items-center flex-wrap gap-8">
          <span><strong>Keamanan PIN Belum Diatur:</strong> Aplikasi terbuka tanpa layar kunci. Disarankan mengatur PIN Bidan &amp; Asisten di menu Pengaturan.</span>
          <button class="btn btn-sm btn-primary" data-tpmb-act="navigate" data-tpmb-a1="pengaturan">Atur PIN Sekarang</button>
        </div>
      ` : ''}
      ${coldChainAlertHtml(true)}
      ${pendingBookingCount ? `
        <div class="alert alert-info flex justify-between items-center flex-wrap gap-8">
          <span>${I('kalender')} <strong>${pendingBookingCount} booking online menunggu konfirmasi.</strong> Pasiennya belum tahu jadwalnya diterima atau tidak.</span>
          <button class="btn btn-sm btn-primary" data-tpmb-act="navigate" data-tpmb-a1="antrean">Tinjau Booking</button>
        </div>
      ` : ''}
      ${!st.settings.bidanName ? `
        <div class="alert alert-warning flex justify-between items-center flex-wrap gap-8">
          <span><strong>Identitas Praktik Belum Lengkap:</strong> Silakan isi nama bidan, SIPB, dan alamat praktik di menu Pengaturan agar kop surat tercetak lengkap.</span>
          <button class="btn btn-sm btn-warning" data-tpmb-act="navigate" data-tpmb-a1="pengaturan">Buka Pengaturan</button>
        </div>
      ` : ''}

      <div class="stat-row mb-12">
        <div class="stat-card is-primary">
          <div class="stat-label">${I('ticket')} Antrean Hari Ini</div>
          <div class="stat-value">${todayQueues.length}</div>
          <p class="stat-sub">${activeQueues.length} masih aktif menunggu atau diperiksa</p>
        </div>
        <div class="stat-card">
          <div class="stat-label">Pendapatan Hari Ini</div>
          <div class="stat-value">${S.isBidan() ? S.formatRupiah(todayIncome) : 'Terbatas'}</div>
          ${S.isBidan() ? '' : '<p class="stat-sub">Khusus Bidan Pemilik</p>'}
        </div>
        <div class="stat-card">
          <div class="stat-label">Pendapatan Bulan Ini</div>
          <div class="stat-value">${S.isBidan() ? S.formatRupiah(monthIncome) : 'Terbatas'}</div>
          ${S.isBidan() ? '' : '<p class="stat-sub">Khusus Bidan Pemilik</p>'}
        </div>
        <div class="stat-card">
          <div class="stat-label">Total Pasien / Tagihan Belum Lunas</div>
          <div class="stat-value">${st.patients.length}</div>
          <p class="stat-sub${unpaidCount ? ' is-alert' : ''}">${unpaidCount} tagihan belum lunas</p>
        </div>
      </div>

      <div class="grid-2">
        <div class="card">
          <div class="card-header">
            <h2 class="card-title">${I('ticket')} Antrean Hari Ini</h2>
            <button class="btn btn-sm btn-primary" data-tpmb-act="navigate" data-tpmb-a1="antrean">Kelola Antrean</button>
          </div>
          ${todayQueues.length === 0 ? '<p class="text-muted">Belum ada antrean hari ini.</p>' : `
            <div class="table-wrap">
              <table>
                <thead><tr><th>No</th><th>Pasien</th><th>Layanan</th><th>Status</th><th>Aksi</th></tr></thead>
                <tbody>
                  ${todayQueues.slice(0, 6).map((q) => {
                    const p = S.getPatient(q.patientId);
                    return `<tr>
                      <td><strong>#${escapeHtml(q.number)}</strong></td>
                      <td>${p ? escapeHtml(p.name) : '-'}</td>
                      <td>${escapeHtml(q.room || 'Poli KIA')}</td>
                      <td><span class="badge ${q.status === 'selesai' ? 'badge-success' : q.status === 'diperiksa' ? 'badge-info' : 'badge-warning'}">${escapeHtml(q.status)}</span></td>
                      <td><button class="btn btn-sm btn-secondary" data-tpmb-act="startExamFromQueue" data-tpmb-a1="${escapeHtml(q.id)}" data-tpmb-a2="${escapeHtml(q.patientId)}">Periksa</button></td>
                    </tr>`;
                  }).join('')}
                </tbody>
              </table>
            </div>
          `}
        </div>

        <div class="card">
          <div class="card-header">
            <h2 class="card-title">${I('chat')} Pengingat Kontrol WhatsApp (1-Klik)</h2>
          </div>
          <p class="text-muted mb-8">Jadwal terlewat sampai 7 hari dan 7 hari ke depan, yang terdekat duluan.</p>
          ${reminders.length === 0 ? '<p class="text-muted">Tidak ada jadwal kontrol dalam 7 hari ini.</p>' : `
            <div class="table-wrap">
              <table>
                <thead><tr><th>Pasien</th><th>Jenis</th><th>Jadwal</th><th>WA</th></tr></thead>
                <tbody>
                  ${reminders.slice(0, 8).map((rm) => {
                    const p = S.getPatient(rm.patientId);
                    if (!p) return '';
                    const due = dueLabel(rm.date);
                    const msg = `Halo Ibu ${p.name}, kami dari ${st.settings.practiceName} mengingatkan jadwal ${rm.note} pada tanggal ${S.formatDateID(rm.date)}. Terima kasih.`;
                    return `<tr>
                      <td>${escapeHtml(p.name)}</td>
                      <td><span class="badge badge-info">${escapeHtml(rm.type)}</span></td>
                      <td>${S.formatDateID(rm.date)}<br/><span class="badge ${due.cls}">${due.text}</span></td>
                      <td>${p.phone ? `<a class="btn btn-sm btn-wa" target="_blank" rel="noopener noreferrer" href="${S.buildWaLink(p.phone, msg)}">Kirim WA</a>` : '<span class="text-muted">No HP -</span>'}</td>
                    </tr>`;
                  }).join('')}
                </tbody>
              </table>
            </div>
          `}
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <h2 class="card-title">${I('bayi')} HPL Mendekat (30 Hari)</h2>
          <button class="btn btn-sm btn-secondary" data-tpmb-act="navigate" data-tpmb-a1="anc">Buka ANC</button>
        </div>
        ${hplSoon.length === 0 ? '<p class="text-muted">Tidak ada taksiran persalinan dalam 30 hari ini.</p>' : `
          <div class="table-wrap">
            <table>
              <thead><tr><th>Ibu</th><th>HPL</th><th>ANC Terakhir</th><th>Risiko</th><th>Aksi</th></tr></thead>
              <tbody>
                ${hplSoon.slice(0, 8).map(({ record: r, patient: p }) => {
                  const due = dueLabel(r.hpl);
                  const ksprGrp = String(r.ksprGroup || '').toUpperCase();
                  const ksprScore = Number(r.ksprScore);
                  const ksprDanger = ksprGrp.includes('KRST') || ksprGrp.includes('KRT') || ksprGrp.includes('SANGAT') || ksprGrp.includes('TINGGI') || (r.ksprScore !== '' && r.ksprScore !== null && r.ksprScore !== undefined && Number.isFinite(ksprScore) && ksprScore >= 6);
                  return `<tr>
                    <td><strong>${escapeHtml(p.name)}</strong><br/><span class="text-muted">${escapeHtml(p.noRM || '')}${p.phone ? ' • ' + escapeHtml(p.phone) : ''}</span></td>
                    <td><strong>${S.formatDateID(r.hpl)}</strong><br/><span class="badge ${due.cls}">${daysFromToday(r.hpl) < 0 ? 'Lewat HPL ' + (-daysFromToday(r.hpl)) + ' hari' : due.text}</span></td>
                    <td>${S.formatDateID(r.date)}${r.visitLabel ? '<br/><span class="text-muted">' + escapeHtml(r.visitLabel) + '</span>' : ''}</td>
                    <td>${r.ksprGroup ? `<span class="badge ${ksprDanger ? 'badge-danger' : 'badge-muted'}">KSPR ${escapeHtml(r.ksprScore ?? '')} · ${escapeHtml(r.ksprGroup)}</span>` : '<span class="text-muted">-</span>'}</td>
                    <td class="flex gap-8 flex-wrap">
                      <button class="btn btn-sm btn-secondary" data-tpmb-act="navigate" data-tpmb-a1="anc" data-tpmb-a2="${escapeHtml(p.id)}">ANC</button>
                      ${p.phone ? `<a class="btn btn-sm btn-wa" target="_blank" rel="noopener noreferrer" href="${S.buildWaLink(p.phone, `Halo Ibu ${p.name}, taksiran persalinan Ibu di ${st.settings.practiceName} sekitar ${S.formatDateID(r.hpl)}. Silakan kontrol dan siapkan perlengkapan persalinan, dan segera datang bila ada tanda persalinan. Terima kasih.`)}">Kirim WA</a>` : ''}
                    </td>
                  </tr>`;
                }).join('')}
              </tbody>
            </table>
          </div>
          ${hplSoon.length > 8 ? `<p class="text-muted mt-8">Ditampilkan 8 yang terdekat dari ${hplSoon.length} ibu.</p>` : ''}
        `}
      </div>

      <div class="card">
        <div class="card-header">
          <h2 class="card-title">${I('peringatan')} Peringatan Stok Farmasi &amp; Kedaluwarsa</h2>
          <button class="btn btn-sm btn-secondary" data-tpmb-act="navigate" data-tpmb-a1="farmasi">Buka Farmasi</button>
        </div>
        <div class="grid-2">
          <div>
            <strong>Stok Menipis (${lowStock.length}):</strong>
            ${lowStock.length === 0 ? '<p class="text-muted">Semua stok aman.</p>' : `<ul>${lowStock.map((b) => `<li>${escapeHtml(b.name)} (Batch ${escapeHtml(b.batchNumber)}): sisa <strong>${escapeHtml(b.qty)} ${escapeHtml(b.unit || '')}</strong></li>`).join('')}</ul>`}
          </div>
          <div>
            <strong>Sudah Kedaluwarsa, Tidak Boleh Diserahkan (${expiredBatches.length}):</strong>
            ${expiredBatches.length === 0 ? '<p class="text-muted">Tidak ada batch kedaluwarsa yang masih berstok.</p>' : `
              <ul>${expiredBatches.map((b) => `<li><span class="badge badge-danger">Kedaluwarsa</span> ${escapeHtml(b.name)} (Batch ${escapeHtml(b.batchNumber)}), sisa ${escapeHtml(b.qty)} ${escapeHtml(b.unit || '')}: ED <strong>${S.formatDateID(b.expiryDate)}</strong></li>`).join('')}</ul>
              <p class="text-muted">Batch ini otomatis dilewati FEFO dan tidak dihitung stok tersedia. Keluarkan lewat Stock Opname atau hapus batchnya.</p>`}
            <strong class="u-block mt-12">Hampir Kedaluwarsa &le; 60 Hari (${nearExp.length}):</strong>
            ${nearExp.length === 0 ? '<p class="text-muted">Tidak ada batch mendekati kedaluwarsa.</p>' : `<ul>${nearExp.map((b) => `<li>${escapeHtml(b.name)} (Batch ${escapeHtml(b.batchNumber)}), sisa ${escapeHtml(b.qty)}: ED <strong>${S.formatDateID(b.expiryDate)}</strong> (${daysFromToday(b.expiryDate)} hari lagi)</li>`).join('')}</ul>`}
          </div>
        </div>
      </div>
    `;
  });

  // ==================== 2. ANTREAN HARIAN ====================
  registerModule('antrean', (el) => {
    const st = S.getState();
    const today = S.todayISO();
    const todayQueues = st.queues.filter((q) => q.date === today);
    const pendingBookings = (st.bookings || []).filter((b) => b.status === 'menunggu');
    const speechOn = !st.queueDisplay || st.queueDisplay.speechEnabled !== false;

    el.innerHTML = `
      <div class="card">
        <div class="card-header">
          <h2 class="card-title">Tambah Antrean Hari Ini (${S.formatDateID(today)})</h2>
          <div class="flex gap-8 flex-wrap">
            <button type="button" class="btn btn-sm ${speechOn ? 'btn-primary' : 'btn-secondary'}" id="btn-toggle-speech">
              ${I(speechOn ? 'suara' : 'suara-mati')} Suara Panggil: ${speechOn ? 'ON' : 'OFF'}
            </button>
            <a href="#display" target="_blank" rel="noopener noreferrer" class="btn btn-sm btn-secondary">${I('layar')} Layar Ruang Tunggu</a>
            <a href="#booking" target="_blank" rel="noopener noreferrer" class="btn btn-sm btn-secondary">${I('kalender')} Link Booking Pasien</a>
          </div>
        </div>
        <form id="form-add-queue" class="grid-3">
          <div class="form-group">
            ${renderPatientSearchField({ id: 'q-patient', label: 'Pilih Pasien *', required: true })}
          </div>
          <div class="form-group">
            <label for="q-room">Unit / Ruang Layanan PMB</label>
            <select id="q-room">
              <option value="Ruang Bidan Poli KIA">Ruang Bidan Poli KIA</option>
              <option value="Ruang Persalinan / PONED">Ruang Persalinan / PONED</option>
              <option value="Ruang Imunisasi & Tumbuh Kembang">Ruang Imunisasi &amp; Tumbuh Kembang</option>
              <option value="Ruang Baby Spa & Home Care">Ruang Baby Spa &amp; Home Care</option>
              <option value="Ruang USG Kebidanan">Ruang USG Kebidanan</option>
            </select>
          </div>
          <div class="form-group">
            <label for="q-service">Jenis Layanan / Tarif</label>
            <select id="q-service">
              <option value="">-- Layanan Umum / Pemeriksaan --</option>
              ${st.settings.tariffs.map((t) => `<option value="${escapeHtml(t.name)}" data-price="${escapeHtml(t.price)}" data-cat="${escapeHtml(t.category)}">${escapeHtml(t.name)} (${S.formatRupiah(t.price)})</option>`).join('')}
            </select>
          </div>
          <div class="form-group u-form-foot">
            <button type="submit" class="btn btn-primary u-full">+ Terbitkan Nomor Antrean</button>
          </div>
        </form>
      </div>

      <div class="card">
        <div class="card-header">
          <h2 class="card-title">Daftar Antrean Hari Ini (${todayQueues.length})</h2>
        </div>
        ${todayQueues.length === 0 ? '<p class="text-muted">Belum ada antrean hari ini.</p>' : `
          <div class="table-wrap">
            <table>
              <thead><tr><th>No</th><th>No. RM &amp; Nama</th><th>Ruangan &amp; Layanan</th><th>Jam Daftar</th><th>Status</th><th>Aksi</th></tr></thead>
              <tbody>
                ${todayQueues.map((q) => {
                  const p = S.getPatient(q.patientId);
                  const msg = p ? `Halo ${p.name}, nomor antrean Anda di ${st.settings.practiceName} adalah #${q.number} (${q.room}${q.serviceName ? ' - ' + q.serviceName : ''}).` : '';
                  return `<tr>
                    <td><strong>#${escapeHtml(q.number)}</strong></td>
                    <td>${p ? `<strong>${escapeHtml(p.name)}</strong><br/><span class="text-muted">${escapeHtml(p.noRM)}</span>` : '-'}</td>
                    <td>${escapeHtml(q.room)}${q.serviceName ? `<br/><span class="badge badge-info">${escapeHtml(q.serviceName)}</span>` : ''}</td>
                    <td>${escapeHtml(q.time || '-')}</td>
                    <td>
                      <select class="q-status-sel u-auto" data-id="${escapeHtml(q.id)}" aria-label="Status antrean nomor ${escapeHtml(q.number)}${p ? ', ' + escapeHtml(p.name) : ''}">
                        <option value="menunggu" ${q.status === 'menunggu' ? 'selected' : ''}>Menunggu</option>
                        <option value="diperiksa" ${q.status === 'diperiksa' ? 'selected' : ''}>Diperiksa</option>
                        <option value="selesai" ${q.status === 'selesai' ? 'selected' : ''}>Selesai</option>
                        <option value="batal" ${q.status === 'batal' ? 'selected' : ''}>Batal</option>
                      </select>
                    </td>
                    <td class="flex gap-8 flex-wrap">
                      <button class="btn btn-sm btn-secondary" data-tpmb-act="callQueuePatient" data-tpmb-a1="${escapeHtml(q.id)}">${I('panggil')} Panggil</button>
                      <button class="btn btn-sm btn-primary" data-tpmb-act="startExamFromQueue" data-tpmb-a1="${escapeHtml(q.id)}" data-tpmb-a2="${escapeHtml(q.patientId)}">Periksa</button>
                      ${q.servicePrice > 0 && !q.billed ? `<button class="btn btn-sm btn-secondary" data-tpmb-act="billQueueToCashier" data-tpmb-a1="${escapeHtml(q.id)}">Tagih Kasir</button>` : ''}
                      ${p && p.phone ? `<a class="btn btn-sm btn-wa" target="_blank" rel="noopener noreferrer" href="${S.buildWaLink(p.phone, msg)}">${I('chat')} WA</a>` : ''}
                    </td>
                  </tr>`;
                }).join('')}
              </tbody>
            </table>
          </div>
        `}
      </div>

      <div class="card">
        <div class="card-header">
          <h2 class="card-title">Booking Masuk dari Halaman Publik (${pendingBookings.length} menunggu)</h2>
        </div>
        ${(st.bookings || []).length === 0 ? '<p class="text-muted">Belum ada permintaan booking online.</p>' : `
          <div class="table-wrap">
            <table>
              <thead><tr><th>Tanggal &amp; Jam</th><th>Pasien &amp; No. HP</th><th>Layanan</th><th>Catatan</th><th>Status</th><th>Aksi</th></tr></thead>
              <tbody>
                ${st.bookings.slice(0, 30).map((b) => `<tr>
                  <td><strong>${S.formatDateID(b.date)}</strong><br/><span class="badge badge-info">${escapeHtml(b.time || 'Jam diatur bidan')}</span></td>
                  <td><strong>${escapeHtml(b.name)}</strong><br/><span class="text-muted">${escapeHtml(b.phone)}</span></td>
                  <td>${escapeHtml(b.serviceName || 'Belum ditentukan bidan')}</td>
                  <td>${escapeHtml(b.note || '-')}</td>
                  <td>
                    <span class="badge ${b.status === 'dikonfirmasi' ? 'badge-success' : (b.status === 'ditolak' ? 'badge-danger' : 'badge-warning')}">
                      ${escapeHtml(b.status)}
                    </span>
                  </td>
                  <td class="flex gap-8 flex-wrap">
                    ${b.status === 'menunggu' ? `
                      <button type="button" class="btn btn-sm btn-primary" data-tpmb-act="confirmBooking" data-tpmb-a1="${escapeHtml(b.id)}">${I('centang')} Konfirmasi</button>
                      <button type="button" class="btn btn-sm btn-danger" data-tpmb-act="rejectBooking" data-tpmb-a1="${escapeHtml(b.id)}">${I('silang')} Tolak</button>
                    ` : '<span class="text-muted">-</span>'}
                  </td>
                </tr>`).join('')}
              </tbody>
            </table>
          </div>
        `}
      </div>
    `;

    const toggleSpeechBtn = document.getElementById('btn-toggle-speech');
    if (toggleSpeechBtn) {
      toggleSpeechBtn.addEventListener('click', () => {
        if (!st.queueDisplay) st.queueDisplay = { currentCall: null, history: [], speechEnabled: true };
        st.queueDisplay.speechEnabled = st.queueDisplay.speechEnabled === false;
        S.saveState();
        renderCurrent();
      });
    }

    const qSvcEl = document.getElementById('q-service');
    const qRoomEl = document.getElementById('q-room');
    qSvcEl.addEventListener('change', () => {
      const opt = qSvcEl.selectedOptions[0];
      if (opt && opt.dataset.cat === 'Wellness / Home Care') {
        qRoomEl.value = 'Ruang Baby Spa & Home Care';
      } else if (opt && opt.dataset.cat === 'USG') {
        qRoomEl.value = 'Ruang USG Kebidanan';
      }
    });

    document.getElementById('form-add-queue').addEventListener('submit', (e) => {
      e.preventDefault();
      const patientId = document.getElementById('q-patient').value;
      const room = qRoomEl.value;
      const svcOpt = qSvcEl.selectedOptions[0];
      const serviceName = svcOpt && svcOpt.value ? svcOpt.value : '';
      const serviceCategory = svcOpt && svcOpt.dataset.cat ? svcOpt.dataset.cat : '';
      const servicePrice = svcOpt && svcOpt.dataset.price ? Number(svcOpt.dataset.price) : 0;
      if (!patientId) return;
      const nextNum = S.nextQueueNumber(today);
      const p = S.getPatient(patientId);
      st.queues.push({
        id: S.uid('q'),
        date: today,
        time: S.nowTime(),
        number: nextNum,
        patientId,
        room,
        serviceName,
        serviceCategory,
        servicePrice,
        billed: false,
        status: 'menunggu'
      });
      S.addAuditLog('Antrean', 'Tambah', `#${nextNum} ${p ? p.name : ''} · ${room}${serviceName ? ' (' + serviceName + ')' : ''}`);
      S.saveState();
      S.showToast(`Antrean #${nextNum} diterbitkan.`, 'success');
      renderCurrent();
    });

    document.querySelectorAll('.q-status-sel').forEach((sel) => {
      sel.addEventListener('change', (e) => {
        const q = st.queues.find((x) => x.id === e.target.dataset.id);
        if (q) {
          q.status = e.target.value;
          S.saveState();
          S.showToast('Status antrean diperbarui.');
        }
      });
    });
  });

  function callQueuePatient(queueId) {
    const st = S.getState();
    const q = st.queues.find((x) => x.id === queueId);
    if (!q) return;
    const p = S.getPatient(q.patientId);
    if (!st.queueDisplay) st.queueDisplay = { currentCall: null, history: [], speechEnabled: true };
    const callObj = {
      queueId: q.id,
      date: q.date,
      number: q.number,
      patientName: p ? p.name : 'Pasien',
      room: q.room,
      serviceName: q.serviceName || '',
      calledAt: S.nowTime(),
      calledTimestamp: Date.now()
    };
    st.queueDisplay.currentCall = callObj;
    st.queueDisplay.history = [callObj, ...(st.queueDisplay.history || []).filter((h) => h.queueId !== q.id)].slice(0, 20);
    S.addAuditLog('Antrean', 'Panggil', `#${q.number} ${callObj.patientName} -> ${q.room}`);
    S.saveState();
    if (window.TPMB_TAHAP4 && st.queueDisplay.speechEnabled !== false) window.TPMB_TAHAP4.speakQueueCall(callObj);
    S.showToast(`Memanggil Antrean #${q.number} (${callObj.patientName}).`, 'success');
  }

  async function confirmBooking(bookingId) {
    const st = S.getState();
    const b = (st.bookings || []).find((x) => x.id === bookingId);
    if (!b || b.status !== 'menunggu') return;

    // Nomor HP yang cocok tidak lagi otomatis menempel ke rekam pasien
    // (20 Des 2026). Satu nomor sering dipakai bergantian di keluarga,
    // dan booking publik bisa memakai nomor orang lain, jadi bila namanya
    // berbeda bidan yang memutuskan: rekam lama atau pasien baru.
    const norm = (v) => {
      let d = String(v || '').replace(/[^0-9]/g, '');
      if (d.startsWith('62')) d = '0' + d.slice(2);
      return d;
    };
    const normPhone = norm(b.phone);
    let pat = st.patients.find((p) => normPhone && norm(p.phone) === normPhone);
    const sameName = (x, y) =>
      String(x || '').trim().toLowerCase().replace(/\s+/g, ' ') ===
      String(y || '').trim().toLowerCase().replace(/\s+/g, ' ');
    if (pat && !sameName(pat.name, b.name)) {
      const choice = await new Promise((resolve) => {
        openModal('Nomor HP sama, nama berbeda', `
          <p>Nomor <strong>${escapeHtml(b.phone)}</strong> sudah terdaftar atas nama
          <strong>${escapeHtml(pat.name)}</strong> (${escapeHtml(pat.noRM || 'tanpa No. RM')}),
          sedangkan booking ini atas nama <strong>${escapeHtml(b.name)}</strong>.</p>
          <p class="text-muted">Booking tidak ditempelkan sendiri ke rekam lama. Pilih yang benar:</p>
          <div class="flex gap-8 flex-wrap mt-12">
            <button type="button" class="btn btn-primary" id="bk-use-old">Pasien yang sama, pakai rekam ${escapeHtml(pat.noRM || 'lama')}</button>
            <button type="button" class="btn btn-secondary" id="bk-use-new">Orang berbeda, buat pasien baru</button>
            <button type="button" class="btn btn-secondary" id="bk-cancel-confirm">Batal</button>
          </div>`);
        document.getElementById('bk-use-old').addEventListener('click', () => { closeModal(); resolve('lama'); });
        document.getElementById('bk-use-new').addEventListener('click', () => { closeModal(); resolve('baru'); });
        document.getElementById('bk-cancel-confirm').addEventListener('click', () => { closeModal(); resolve(''); });
      });
      if (!choice) return;
      if (choice === 'baru') pat = null;
    }
    if (!pat) {
      pat = {
        id: S.uid('pat'),
        noRM: S.generateNoRM(),
        name: b.name,
        nik: '',
        dob: '',
        sex: 'P',
        phone: b.phone,
        bloodType: '',
        category: 'Umum',
        bpjsNumber: '',
        spouseName: '',
        allergies: '',
        address: '',
        createdAt: new Date().toISOString()
      };
      st.patients.unshift(pat);
    }

    const nextNum = S.nextQueueNumber(b.date);
    let room = 'Ruang Bidan Poli KIA';
    if (b.serviceCategory === 'Wellness / Home Care') room = 'Ruang Baby Spa & Home Care';
    else if (b.serviceCategory === 'USG') room = 'Ruang USG Kebidanan';
    else if (b.serviceCategory === 'Imunisasi') room = 'Ruang Imunisasi & Tumbuh Kembang';

    st.queues.push({
      id: S.uid('q'),
      date: b.date,
      time: b.time,
      bookingTime: b.time,
      number: nextNum,
      patientId: pat.id,
      room,
      serviceName: b.serviceName || '',
      serviceCategory: b.serviceCategory || '',
      servicePrice: Number(b.servicePrice || 0),
      billed: false,
      status: 'menunggu'
    });
    b.status = 'dikonfirmasi';
    S.addAuditLog('Booking Online', 'Konfirmasi', `${b.name} (${b.date}${b.time ? ' ' + b.time : ''}) -> Antrean #${nextNum}`);
    S.saveState();
    S.showToast(`Booking ${b.name} dikonfirmasi menjadi Antrean #${nextNum}.`, 'success');
    renderCurrent();
  }

  async function rejectBooking(bookingId) {
    const st = S.getState();
    const b = (st.bookings || []).find((x) => x.id === bookingId);
    if (!b || b.status !== 'menunggu') return;
    // Menolak booking kemarin sekali ketuk langsung jadi, padahal
    // tombolnya bersebelahan dengan Konfirmasi.
    if (!(await confirmAction({
      title: 'Tolak booking ini?',
      message: `Booking ${b.name} untuk ${b.serviceName || 'layanan'} pada ${S.formatDateID(b.date)}${b.time ? ' jam ' + b.time : ''} akan ditandai ditolak. Pasien tidak menerima kabar otomatis, jadi beri tahu lewat WhatsApp ${b.phone || ''} bila perlu.`,
      confirmLabel: 'Ya, Tolak Booking'
    }))) return;
    b.status = 'ditolak';
    S.addAuditLog('Booking Online', 'Tolak', `${b.name} (${b.date}${b.time ? ' ' + b.time : ''})`);
    S.saveState();
    S.showToast(`Booking ${b.name} ditolak.`, 'success');
    renderCurrent();
  }

  function startExamFromQueue(queueId, patientId) {
    const st = S.getState();
    const q = st.queues.find((x) => x.id === queueId);
    if (q && q.status === 'menunggu') {
      q.status = 'diperiksa';
      S.saveState();
    }
    if (q && q.serviceCategory === 'Wellness / Home Care') {
      pendingQueueExam = null;
      navigate('wellness', patientId);
    } else if (q && q.serviceCategory === 'USG') {
      pendingQueueExam = null;
      navigate('usg', patientId);
    } else {
      pendingQueueExam = q && String(q.serviceName || '').trim() ? {
        queueId: q.id,
        patientId: q.patientId || patientId,
        serviceName: String(q.serviceName || '').trim(),
        serviceCategory: String(q.serviceCategory || '').trim(),
        servicePrice: Number(q.servicePrice || 0),
        billed: Boolean(q.billed)
      } : null;
      navigate('workstation', patientId);
    }
  }

  function billQueueToCashier(queueId) {
    const st = S.getState();
    const q = st.queues.find((x) => x.id === queueId);
    if (!q || q.billed) return;
    S.addInvoiceFromClinical({
      patientId: q.patientId,
      date: q.date,
      sourceLabel: `Antrean #${q.number}`,
      items: [{ name: q.serviceName || q.room, qty: 1, price: Number(q.servicePrice || 0) }]
    });
    q.billed = true;
    S.addAuditLog('Antrean', 'Kirim ke Kasir', `Antrean #${q.number}: ${q.serviceName || q.room}`);
    S.saveState();
    S.showToast('Tagihan layanan dikirim ke Kasir.', 'success');
    renderCurrent();
  }

  // ==================== 3. DATA PASIEN ====================
  let patientSearch = '';
  registerModule('pasien', (el) => {
    const st = S.getState();
    const q = patientSearch.toLowerCase();
    const filtered = st.patients.filter((p) =>
      !q ||
      (p.name || '').toLowerCase().includes(q) ||
      (p.noRM || '').toLowerCase().includes(q) ||
      (p.nik || '').toLowerCase().includes(q) ||
      (p.phone || '').toLowerCase().includes(q)
    );

    el.innerHTML = `
      <div class="card">
        <div class="card-header">
          <h2 class="card-title">Registrasi Pasien Baru</h2>
        </div>
        <form id="form-patient">
          <div class="grid-3">
            <div class="form-group">
              <label for="p-name">Nama Lengkap *</label>
              <input type="text" id="p-name" required placeholder="Nama ibu / anak" />
            </div>
            <div class="form-group">
              <label for="p-nik">NIK (16 digit)</label>
              <input type="text" id="p-nik" inputmode="numeric" autocomplete="off" placeholder="Opsional, persis 16 digit bila diisi" />
            </div>
            <div class="form-group">
              <label for="p-dob">Tanggal Lahir *</label>
              <input type="date" id="p-dob" required />
            </div>
            <div class="form-group">
              <label for="p-sex">Jenis Kelamin</label>
              <select id="p-sex">
                <option value="P">Perempuan</option>
                <option value="L">Laki-laki</option>
              </select>
            </div>
            <div class="form-group">
              <label for="p-phone">No. HP / WhatsApp</label>
              <input type="tel" id="p-phone" placeholder="08xxxxxxxxxx" />
            </div>
            <div class="form-group">
              <label for="p-cat">Kategori Pasien</label>
              <select id="p-cat">
                <option value="Umum">Umum</option>
                <option value="BPJS">BPJS</option>
              </select>
            </div>
            <div class="form-group">
              <label for="p-bpjs">No. Kartu BPJS (jika BPJS)</label>
              <input type="text" id="p-bpjs" placeholder="Opsional" />
            </div>
            <div class="form-group">
              <label for="p-spouse">Nama Suami / Orang Tua</label>
              <input type="text" id="p-spouse" placeholder="Nama penanggung jawab" />
            </div>
            <div class="form-group">
              <label for="p-allergy">Alergi Obat / Makanan</label>
              <input type="text" id="p-allergy" placeholder="Kosongkan jika tidak ada" />
            </div>
            <div class="form-group">
              <label for="p-blood">Golongan Darah</label>
              <select id="p-blood">
                <option value="">-</option>
                <option value="A">A</option>
                <option value="B">B</option>
                <option value="AB">AB</option>
                <option value="O">O</option>
              </select>
            </div>
          </div>
          <div class="form-group">
            <label for="p-address">Alamat Lengkap</label>
            <input type="text" id="p-address" placeholder="Alamat domisili" />
          </div>
          <button type="submit" class="btn btn-primary">+ Simpan Pasien Baru (No. RM Otomatis)</button>
        </form>
      </div>

      <div class="card">
        <div class="card-header">
          <h2 class="card-title">Daftar Pasien Terdaftar (${st.patients.length})</h2>
          <input class="input-capped" type="search" id="p-search" aria-label="Cari pasien berdasarkan nama, nomor rekam medis, NIK, atau nomor HP" value="${escapeHtml(patientSearch)}" placeholder="Cari Nama / No. RM / NIK / HP..." />
        </div>
        ${filtered.length === 0 ? (patientSearch ? `<p class="text-muted">Tidak ada pasien yang cocok dengan pencarian &quot;${escapeHtml(patientSearch)}&quot;. Periksa ejaannya atau kosongkan pencarian untuk melihat semua pasien.</p>` : '<p class="text-muted">Belum ada data pasien terdaftar.</p>') : `
          <div class="table-wrap">
            <table>
              <thead><tr><th>No. RM</th><th>Nama &amp; Usia</th><th>NIK / HP</th><th>Alergi</th><th>Aksi</th></tr></thead>
              <tbody>
                ${filtered.map((p) => {
                  const pBlood = resolvePatientBloodType(st, p);
                  return `<tr>
                  <td><strong>${escapeHtml(p.noRM)}</strong><br/><span class="badge badge-muted">${escapeHtml(p.category || 'Umum')}</span></td>
                  <td><strong>${escapeHtml(p.name)}</strong>${p.sex ? ` (${escapeHtml(p.sex)})` : ''}${pBlood ? ` <span class="badge badge-info">Gol. ${escapeHtml(pBlood)}</span>` : ''}${p.archived ? ' <span class="badge badge-danger">Diarsipkan</span>' : ''}<br/><span class="text-muted">${S.calcAgeYears(p.dob)} th • Lahir ${S.formatDateID(p.dob)}</span>${p.archived && p.archiveReason ? `<br/><span class="text-muted">Alasan: ${escapeHtml(p.archiveReason)}</span>` : ''}</td>
                  <td>NIK: ${escapeHtml(p.nik || '-')}<br/>HP: ${escapeHtml(p.phone || '-')}</td>
                  <td>${p.allergies ? `<span class="badge badge-danger">${escapeHtml(p.allergies)}</span>` : '<span class="text-muted">-</span>'}</td>
                  <td class="flex gap-8 flex-wrap">
                    <button class="btn btn-sm btn-secondary" data-tpmb-act="openPatientHistory" data-tpmb-a1="${escapeHtml(p.id)}">Riwayat</button>
                    <button class="btn btn-sm btn-secondary" data-tpmb-act="openEditPatientModal" data-tpmb-a1="${escapeHtml(p.id)}">${I('ubah')} Ubah</button>
                    <button class="btn btn-sm btn-primary" data-tpmb-act="navigate" data-tpmb-a1="workstation" data-tpmb-a2="${escapeHtml(p.id)}">SOAP</button>
                    <button class="btn btn-sm btn-secondary" data-tpmb-act="navigate" data-tpmb-a1="anc" data-tpmb-a2="${escapeHtml(p.id)}">ANC</button>
                    <button class="btn btn-sm btn-secondary" data-tpmb-act="navigate" data-tpmb-a1="kb" data-tpmb-a2="${escapeHtml(p.id)}">KB</button>
                    <button class="btn btn-sm btn-secondary" data-tpmb-act="navigate" data-tpmb-a1="imunisasi" data-tpmb-a2="${escapeHtml(p.id)}">Imunisasi</button>
                    ${S.isBidan() ? (p.archived
                      ? `<button class="btn btn-sm btn-secondary" data-tpmb-act="restorePatient" data-tpmb-a1="${escapeHtml(p.id)}">Aktifkan Lagi</button>`
                      : `<button class="btn btn-sm btn-danger" data-tpmb-act="archivePatient" data-tpmb-a1="${escapeHtml(p.id)}">Arsipkan</button>`) : ''}
                  </td>
                </tr>`;
                }).join('')}
              </tbody>
            </table>
          </div>
        `}
      </div>

      ${window.TPMB_TAHAP4 ? window.TPMB_TAHAP4.renderCsvImportCard() : ''}
    `;

    document.getElementById('form-patient').addEventListener('submit', (e) => {
      e.preventDefault();
      const nikVal = document.getElementById('p-nik').value.trim().replace(/[\s.]/g, '');
      const phoneVal = document.getElementById('p-phone').value.trim();
      const dobVal = document.getElementById('p-dob').value;
      const invalid = S.validatePatientFields({ nik: nikVal, phone: phoneVal, dob: dobVal, requireDob: true });
      if (invalid) { S.showToast(invalid, 'danger'); return; }
      if (nikVal && st.patients.some((x) => (x.nik || '') === nikVal)) {
        const dup = st.patients.find((x) => (x.nik || '') === nikVal);
        S.showToast(`NIK itu sudah terdaftar atas nama ${dup.name} (${dup.noRM}). Pakai rekam yang ada supaya riwayatnya tidak terpecah.`, 'danger');
        return;
      }
      const noRM = S.generateNoRM();
      const newP = {
        id: S.uid('pat'),
        noRM,
        name: document.getElementById('p-name').value.trim(),
        nik: nikVal,
        dob: dobVal,
        sex: document.getElementById('p-sex').value,
        phone: phoneVal,
        category: document.getElementById('p-cat').value,
        bpjsNumber: document.getElementById('p-bpjs').value.trim(),
        spouseName: document.getElementById('p-spouse').value.trim(),
        allergies: document.getElementById('p-allergy').value.trim(),
        bloodType: document.getElementById('p-blood').value,
        address: document.getElementById('p-address').value.trim(),
        createdAt: new Date().toISOString()
      };
      st.patients.unshift(newP);
      S.addAuditLog('Pasien', 'Tambah', `${newP.noRM} · ${newP.name}`);
      S.saveState();
      setSelectedPatientId(newP.id);
      S.showToast(`Pasien ${newP.name} tersimpan (${noRM}).`, 'success');
      renderCurrent();
    });

    document.getElementById('p-search').addEventListener('input', (e) => {
      patientSearch = e.target.value;
      renderCurrent();
      const inp = document.getElementById('p-search');
      if (inp) {
        inp.focus();
        inp.setSelectionRange(inp.value.length, inp.value.length);
      }
    });

    if (window.TPMB_TAHAP4) window.TPMB_TAHAP4.bindCsvImportEvents();
  });

  // Pasien tidak pernah dihapus (20 Des 2026). Menghapus baris pasien
  // akan meninggalkan ANC, persalinan, tagihan, dan audit yang menunjuk
  // ke orang yang tidak ada lagi, dan rekam medis memang wajib disimpan.
  // Yang disediakan adalah pengarsipan khusus Bidan dengan alasan
  // tertulis: pasiennya hilang dari semua box pencarian dan pengingat,
  // riwayatnya tetap utuh, dan ia bisa diaktifkan lagi kapan saja.
  async function archivePatient(id) {
    if (!guardBidanAction('mengarsipkan pasien')) return;
    const st = S.getState();
    const pat = st.patients.find((x) => x.id === id);
    if (!pat || pat.archived) return;
    const reason = await confirmAction({
      title: 'Arsipkan pasien ini?',
      message: `${pat.name} (${pat.noRM}) tidak akan muncul lagi di box pencarian, antrean, dan pengingat. Seluruh rekam medis, tagihan, dan riwayatnya tetap disimpan utuh, dan Bidan bisa mengaktifkannya lagi dari daftar ini. Ini bukan penghapusan data.`,
      confirmLabel: 'Ya, Arsipkan',
      reasonLabel: 'Alasan mengarsipkan (tercatat di audit)',
      reasonPlaceholder: 'Misal: pindah domisili, rekam ganda dengan RM-2026-0007, meninggal dunia…'
    });
    if (!reason) return;
    pat.archived = true;
    pat.archiveReason = reason;
    pat.archivedAt = new Date().toISOString();
    if (selectedPatientId === id) setSelectedPatientId('');
    S.addAuditLog('Pasien', 'Arsipkan', `${pat.noRM} · ${pat.name}: ${reason}`);
    S.saveState();
    S.showToast(`Pasien ${pat.name} diarsipkan. Riwayatnya tetap tersimpan.`, 'success');
    renderCurrent();
  }

  async function restorePatient(id) {
    if (!guardBidanAction('mengaktifkan lagi pasien')) return;
    const st = S.getState();
    const pat = st.patients.find((x) => x.id === id);
    if (!pat || !pat.archived) return;
    if (!(await confirmAction({
      title: 'Aktifkan lagi pasien ini?',
      message: `${pat.name} (${pat.noRM}) akan muncul lagi di box pencarian dan pengingat, lengkap dengan riwayat lamanya. Alasan arsip sebelumnya: ${pat.archiveReason || '-'}.`,
      confirmLabel: 'Ya, Aktifkan Lagi',
      danger: false
    }))) return;
    pat.archived = false;
    pat.archiveReason = '';
    pat.archivedAt = '';
    S.addAuditLog('Pasien', 'Aktifkan Lagi', `${pat.noRM} · ${pat.name}`);
    S.saveState();
    S.showToast(`Pasien ${pat.name} aktif lagi.`, 'success');
    renderCurrent();
  }

  function openEditPatientModal(patientId) {
    const st = S.getState();
    const pat = st.patients.find((x) => x.id === patientId);
    if (!pat) return;
    const cats = ['Umum', 'Ibu Hamil', 'Ibu Nifas', 'Akseptor KB', 'Bayi / Balita', 'BPJS'];
    const bloods = ['', 'A', 'B', 'AB', 'O'];
    openModal(`Ubah Identitas Pasien (${pat.noRM})`, `
      <form id="form-edit-patient">
        <div class="grid-3">
          <div class="form-group">
            <label for="ep-rm">No. RM (tetap)</label>
            <input type="text" id="ep-rm" value="${escapeHtml(pat.noRM || '')}" readonly disabled />
          </div>
          <div class="form-group">
            <label for="ep-name">Nama Lengkap *</label>
            <input type="text" id="ep-name" required value="${escapeHtml(pat.name || '')}" />
          </div>
          <div class="form-group">
            <label for="ep-nik">NIK (16 digit)</label>
            <input type="text" id="ep-nik" value="${escapeHtml(pat.nik || '')}" placeholder="Kosongkan jika belum tahu" />
          </div>
          <div class="form-group">
            <label for="ep-dob">Tanggal Lahir</label>
            <input type="date" id="ep-dob" value="${escapeHtml(pat.dob || '')}" />
          </div>
          <div class="form-group">
            <label for="ep-sex">Jenis Kelamin</label>
            <select id="ep-sex">
              <option value="P" ${pat.sex !== 'L' ? 'selected' : ''}>Perempuan (P)</option>
              <option value="L" ${pat.sex === 'L' ? 'selected' : ''}>Laki-laki (L)</option>
            </select>
          </div>
          <div class="form-group">
            <label for="ep-phone">No. HP / WhatsApp</label>
            <input type="text" id="ep-phone" value="${escapeHtml(pat.phone || '')}" placeholder="08xxxxxxxxxx" />
          </div>
          <div class="form-group">
            <label for="ep-cat">Kategori</label>
            <select id="ep-cat">
              ${cats.map((c) => `<option value="${escapeHtml(c)}" ${(pat.category || 'Umum') === c ? 'selected' : ''}>${escapeHtml(c)}</option>`).join('')}
            </select>
          </div>
          <div class="form-group">
            <label for="ep-bpjs">No. Kartu BPJS</label>
            <input type="text" id="ep-bpjs" value="${escapeHtml(pat.bpjsNumber || '')}" />
          </div>
          <div class="form-group">
            <label for="ep-spouse">Nama Suami / Orang Tua</label>
            <input type="text" id="ep-spouse" value="${escapeHtml(pat.spouseName || '')}" />
          </div>
          <div class="form-group">
            <label for="ep-allergy">Alergi Obat / Makanan</label>
            <input type="text" id="ep-allergy" value="${escapeHtml(pat.allergies || '')}" />
          </div>
          <div class="form-group">
            <label for="ep-blood">Golongan Darah</label>
            <select id="ep-blood">
              ${bloods.map((b) => `<option value="${b}" ${(pat.bloodType || '') === b ? 'selected' : ''}>${b || '-'}</option>`).join('')}
            </select>
          </div>
        </div>
        <div class="form-group">
          <label for="ep-address">Alamat Lengkap</label>
          <input type="text" id="ep-address" value="${escapeHtml(pat.address || '')}" placeholder="Alamat domisili" />
        </div>
        <div class="flex gap-8 u-actions-end">
          <button type="button" class="btn btn-secondary" data-tpmb-act="closeModal">Batal</button>
          <button type="submit" class="btn btn-primary">Simpan Perubahan</button>
        </div>
      </form>
    `);
    document.getElementById('form-edit-patient').addEventListener('submit', (e) => {
      e.preventDefault();
      const nameVal = document.getElementById('ep-name').value.trim();
      const nikVal = document.getElementById('ep-nik').value.trim().replace(/[\s.]/g, '');
      const dobVal = document.getElementById('ep-dob').value;
      const sexVal = document.getElementById('ep-sex').value;
      const phoneVal = document.getElementById('ep-phone').value.trim();
      if (!nameVal) { S.showToast('Nama pasien wajib diisi.', 'danger'); return; }
      const bad = S.validatePatientFields({ nik: nikVal, phone: phoneVal, dob: dobVal, requireDob: false });
      if (bad) { S.showToast(bad, 'danger'); return; }
      if (nikVal && st.patients.some((x) => x.id !== patientId && String(x.nik || '').replace(/[\s.]/g, '') === nikVal)) {
        S.showToast(`NIK ${nikVal} sudah terdaftar pada pasien lain.`, 'danger');
        return;
      }
      if (sexVal === 'L') {
        const hasOb = [st.ancRecords, st.deliveries, st.nifasRecords, st.ivaRecords, st.sadanisRecords]
          .some((arr) => Array.isArray(arr) && arr.some((r) => r.patientId === patientId));
        if (hasOb) {
          S.showToast('Jenis kelamin tidak dapat diubah menjadi Laki-laki karena pasien sudah memiliki riwayat kebidanan/IVA/SADANIS.', 'danger');
          return;
        }
      }
      if (Array.isArray(st.stuntingRecords) && st.stuntingRecords.some((r) => r.patientId === patientId && r.sex && r.sex !== sexVal)) {
        S.showToast('Jenis kelamin bertentangan dengan riwayat pengukuran stunting pasien ini.', 'danger');
        return;
      }
      pat.name = nameVal;
      pat.nik = nikVal;
      pat.dob = dobVal;
      pat.sex = sexVal;
      pat.phone = phoneVal;
      pat.category = document.getElementById('ep-cat').value;
      pat.bpjsNumber = document.getElementById('ep-bpjs').value.trim();
      pat.spouseName = document.getElementById('ep-spouse').value.trim();
      pat.allergies = document.getElementById('ep-allergy').value.trim();
      pat.bloodType = document.getElementById('ep-blood').value;
      pat.address = document.getElementById('ep-address').value.trim();
      S.addAuditLog('Pasien', 'Ubah', `${pat.noRM} · ${pat.name}`);
      S.saveState();
      closeModal();
      S.showToast(`Identitas pasien ${pat.name} diperbarui.`, 'success');
      renderCurrent();
    });
  }

  // ==================== 3b. RIWAYAT PASIEN ====================
  // Satu halaman semua kunjungan pasien dari semua menu (23 Des 2026,
  // permintaan pemilik). Hanya membaca data tersimpan: tidak ada skema,
  // logika simpan, atau data baru. Pasien arsip tetap bisa dilihat,
  // Asisten bisa melihat sama seperti menu klinis lain.
  let historyPatientId = '';
  let historyFilter = 'semua';
  let expandedHistoryKey = '';

  const HISTORY_FILTERS = [
    ['semua', 'Semua'], ['anc', 'ANC'], ['soap', 'SOAP'], ['kb', 'KB'],
    ['imunisasi', 'Imunisasi'], ['lab', 'Lab'], ['kasir', 'Kasir'],
    ['persalinan', 'Persalinan'], ['nifas', 'Nifas & BBL'], ['usg', 'USG'],
    ['iva', 'IVA & SADANIS'], ['wellness', 'Baby Spa']
  ];
  const HISTORY_ALWAYS = ['semua', 'anc', 'soap', 'kb', 'imunisasi', 'lab', 'kasir'];

  // Tanggal kalender apa adanya (YYYY-MM-DD = tanggal WITA saat dicatat),
  // diurai per bagian supaya tidak bergeser mengikuti zona waktu perangkat.
  function historyDateID(iso) {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''));
    if (!m) return '-';
    const bulan = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
    const bln = bulan[Number(m[2]) - 1];
    if (!bln || Number(m[3]) < 1 || Number(m[3]) > 31) return '-';
    return `${m[3]} ${bln} ${m[1]}`;
  }

  function histParts(parts) {
    return parts.filter((x) => x !== '' && x !== null && x !== undefined && x !== '-').join(' · ');
  }
  function histVal(label, value, suffix) {
    if ((typeof value !== 'string' && typeof value !== 'number') || value === '' || value === '-') return '';
    return `${label} ${value}${suffix || ''}`;
  }
  function histIcd(list) {
    const rows = Array.isArray(list) ? list : [];
    return rows.map((c) => c && c.code).filter(Boolean).join(', ');
  }
  function histDetail(pairs) {
    // Nilai rusak berbentuk objek tidak ditampilkan sebagai
    // "[object Object]"; array sederhana digabung koma.
    return pairs
      .map(([k, v]) => [k, Array.isArray(v) ? v.filter((x) => typeof x === 'string' || typeof x === 'number').join(', ') : v])
      .filter(([, v]) => (typeof v === 'string' || typeof v === 'number') && v !== '' && v !== '-');
  }

  function historyDateSortKey(dateStr) {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(dateStr || ''));
    if (!m) return '';
    const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
    return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3]
      ? `${m[1]}-${m[2]}-${m[3]}` : '';
  }
  function historyTimeSortKey(timeStr) {
    const m = /^(\d{1,2}):(\d{2})/.exec(String(timeStr || ''));
    return m ? `${m[1].padStart(2, '0')}:${m[2]}` : '';
  }
  function resolvePatientBloodType(st, patient) {
    if (!patient) return '';
    const direct = typeof patient.bloodType === 'string' ? patient.bloodType.trim() : '';
    if (direct && direct !== '-') return direct;
    const labs = Array.isArray(st && st.labRecords) ? st.labRecords : [];
    const candidates = [];
    labs.forEach((r, idx) => {
      if (!r || r.patientId !== patient.id) return;
      const tid = String(r.testId || '').trim().toLowerCase();
      const tname = String(r.testName || '').trim().toLowerCase();
      if (tid !== 'goldar' && tname !== 'golongan darah' && !tname.startsWith('golongan darah')) return;
      const val = (typeof r.result === 'string' || typeof r.result === 'number') ? String(r.result).trim() : '';
      if (!val || val === '-') return;
      candidates.push({ val, dateKey: historyDateSortKey(r.date), timeKey: historyTimeSortKey(r.time), idx });
    });
    if (!candidates.length) return '';
    candidates.sort((a, b) =>
      b.dateKey.localeCompare(a.dateKey) || b.timeKey.localeCompare(a.timeKey) || a.idx - b.idx);
    return candidates[0].val;
  }

  // Agregasi murni dari state: satu entri per catatan tersimpan milik
  // pasien ini, urut terbaru. Teks mentah di sini, escape saat render.
  function collectPatientHistory(st, patientId) {
    const out = [];
    const add = (type, label, tab, r, title, summary, detail) => {
      out.push({
        key: `${type}:${r.id || ''}:${out.length}`, type, label, tab,
        date: String(r.date || ''), time: String(r.time || ''),
        title, summary: summary || '-', detail: histDetail(detail || [])
      });
    };
    const mine = (list) => (Array.isArray(list) ? list : []).filter((r) => r && r.patientId === patientId);

    mine(st.ancRecords).forEach((r) => add('anc', 'ANC', 'anc', r,
      `ANC ${r.visitLabel || ''}`.trim(),
      histParts([histVal('TD', r.td), histVal('DJJ', r.djj), histVal('TFU', r.tfu, ' cm'),
        Number(r.fe) > 0 ? `Fe ${r.fe} tablet` : '', histVal('KSPR', r.ksprGroup),
        histIcd(r.icd10) ? `ICD-10 ${histIcd(r.icd10)}` : '']),
      [['Tanggal', historyDateID(r.date)], ['Jam', r.time], ['Kunjungan', r.visitLabel],
       ['GPA', r.gpa], ['HPHT', historyDateID(r.hpht)], ['HPL', historyDateID(r.hpl)],
       ['Usia kehamilan', r.ukWeeks ? `${r.ukWeeks} minggu` : ''], ['TD', r.td],
       ['BB/TB', r.bbtb], ['LILA', r.lila], ['TFU', r.tfu], ['DJJ', r.djj],
       ['Presentasi', r.presentasi], ['TT', r.tt], ['Tablet Fe', r.fe],
       ['Hb', r.hb], ['Protein urine', r.proteinUrine],
       ['Skor KSPR', r.ksprScore], ['Kelompok risiko', r.ksprGroup],
       ['ICD-10', histIcd(r.icd10)], ['Kontrol berikutnya', historyDateID(r.nextVisitDate)],
       ['Catatan', r.note]]));

    mine(st.visits).forEach((r) => {
      const ttv = r.ttv || {};
      const rx = (Array.isArray(r.rxItems) ? r.rxItems : [])
        .map((x) => x ? histParts([x.name, x.qty ? `${x.qty}` : '', x.dose]) : '').join('; ');
      add('soap', 'SOAP', 'workstation', r,
        histParts(['SOAP', r.subjective]) || 'SOAP',
        histParts([histIcd(r.icd10) ? `Diagnosis ${histIcd(r.icd10)}` : '', rx,
          ttv.sys && ttv.dia ? `TD ${ttv.sys}/${ttv.dia}` : '']),
        [['Tanggal', historyDateID(r.date)], ['Jam', r.time], ['Keluhan (S)', r.subjective],
         ['Pemeriksaan (O)', r.objective], ['Diagnosis (A)', r.assessment],
         ['ICD-10', histIcd(r.icd10)], ['Rencana (P)', r.plan],
         ['TD', ttv.sys && ttv.dia ? `${ttv.sys}/${ttv.dia} mmHg` : ''],
         ['Nadi', ttv.hr], ['RR', ttv.rr], ['Suhu', ttv.temp], ['SpO2', ttv.spo2],
         ['BB', ttv.bb], ['TB', ttv.tb], ['IMT', ttv.imt], ['LILA', ttv.lila],
         ['Resep', rx], ['Resep luar', r.isExternalRx ? 'Ya' : '']]);
    });

    mine(st.kbRecords).forEach((r) => add('kb', 'KB', 'kb', r,
      histParts([`KB ${r.method || ''}`.trim(), r.actionType]),
      histParts([r.nextVisitDate ? `Kembali ${historyDateID(r.nextVisitDate)}` : '',
        histVal('TD', r.td), r.mecCategory !== undefined && r.mecCategory !== '' ? `WHO MEC ${r.mecCategory}` : '',
        histIcd(r.icd10) ? `ICD-10 ${histIcd(r.icd10)}` : '']),
      [['Tanggal', historyDateID(r.date)], ['Jam', r.time], ['Metode', r.method],
       ['Tindakan', r.actionType], ['Status akseptor', r.acceptorStatus],
       ['TD', r.td], ['BB', r.bb], ['Masa proteksi', r.protectionLabel],
       ['WHO MEC', r.mecCategory], ['Alasan kategori 3', r.mecOverrideReason],
       ['ICD-10', histIcd(r.icd10)], ['Kembali', historyDateID(r.nextVisitDate)],
       ['Catatan', r.note]]));

    mine(st.immunizations).forEach((r) => {
      const vac = (Array.isArray(r.vaccines) ? r.vaccines : [])
        .map((v) => v ? histParts([v.name, v.batch ? `batch ${v.batch}` : '']) : '').join('; ');
      add('imunisasi', 'Imunisasi', 'imunisasi', r,
        histParts(['Imunisasi', vac]),
        histParts([r.nextVisitDate ? `Kembali ${historyDateID(r.nextVisitDate)}` : '',
          histIcd(r.icd10) ? `ICD-10 ${histIcd(r.icd10)}` : '', r.note]),
        [['Tanggal', historyDateID(r.date)], ['Jam', r.time], ['Vaksin', vac],
         ['ICD-10', histIcd(r.icd10)], ['Kembali', historyDateID(r.nextVisitDate)],
         ['Catatan', r.note]]);
    });
    mine(st.stuntingRecords).forEach((r) => add('imunisasi', 'Imunisasi', 'imunisasi', r,
      'Stunting (Z-Score)',
      histParts([histVal('BB', r.bb, ' kg'), histVal('TB', r.tb, ' cm'),
        r.statusTBU ? `TB/U ${r.statusTBU}` : '']),
      [['Tanggal', historyDateID(r.date)], ['Umur', r.ageMonths !== undefined ? `${r.ageMonths} bulan` : ''],
       ['BB', r.bb], ['TB', r.tb], ['Z BB/U', r.zBBU], ['Status BB/U', r.statusBBU],
       ['Z TB/U', r.zTBU], ['Status TB/U', r.statusTBU], ['Z BB/TB', r.zBBTB],
       ['Status BB/TB', r.statusBBTB]]));
    mine(st.kpspRecords).forEach((r) => add('imunisasi', 'Imunisasi', 'imunisasi', r,
      'Skrining KPSP',
      histParts([r.score !== undefined ? `Skor Ya ${r.score}/10` : '', r.status]),
      [['Tanggal', historyDateID(r.date)],
       ['Kelompok umur', r.ageGroup !== undefined ? `${r.ageGroup} bulan` : ''],
       ['Skor Ya', r.score], ['Kesimpulan', r.status]]));
    mine(st.kipiRecords).forEach((r) => add('imunisasi', 'Imunisasi', 'imunisasi', r,
      histParts(['KIPI', r.vaccine]),
      histParts([r.symptoms, r.action]),
      [['Tanggal', historyDateID(r.date)], ['Vaksin', r.vaccine],
       ['Gejala', r.symptoms], ['Tindakan', r.action]]));

    mine(st.labRecords).forEach((r) => add('lab', 'Lab', 'lab', r,
      histParts(['Lab', r.testName]),
      histParts([histVal('Hasil', r.result, r.unit ? ` ${r.unit}` : ''), r.flag]),
      [['Tanggal', historyDateID(r.date)], ['Tes', r.testName], ['Hasil', r.result],
       ['Satuan', r.unit], ['Nilai rujukan', r.refValue], ['Penanda', r.flag],
       ['Pemeriksa', r.examiner], ['Catatan', r.notes]]));

    mine(st.invoices).forEach((r) => {
      const items = (Array.isArray(r.items) ? r.items : [])
        .map((x) => x ? histParts([x.name, Number(x.qty) > 1 ? `x${x.qty}` : '']) : '').join('; ');
      const status = r.status === 'lunas' ? 'Lunas' : 'Belum lunas';
      const totalText = r.total === null ? 'Terbatas' : S.formatRupiah(r.total);
      const paidText = r.paidAmount === null ? 'Terbatas' : (Number(r.paidAmount) > 0 ? S.formatRupiah(r.paidAmount) : '');
      add('kasir', 'Kasir', 'kasir', r,
        `Kasir — ${status}`,
        histParts([items, totalText]),
        [['Tanggal', historyDateID(r.date)], ['No. tagihan', r.invoiceNo],
         ['Sumber', r.sourceLabel], ['Item', items], ['Total', totalText],
         ['Terbayar', paidText],
         ['Metode', r.method], ['Status', status]]);
    });

    mine(st.deliveries).forEach((r) => add('persalinan', 'Persalinan', 'persalinan', r,
      histParts(['Persalinan', r.deliveryType]),
      histParts([r.babySex ? `Bayi ${r.babySex}` : '', histVal('BB', r.bb, ' gram'),
        histVal('PB', r.pb, ' cm'), histVal('APGAR', r.apgar),
        histIcd(r.icd10) ? `ICD-10 ${histIcd(r.icd10)}` : '']),
      [['Tanggal', historyDateID(r.date)], ['Jam', r.time], ['Jenis persalinan', r.deliveryType],
       ['Jenis kelamin bayi', r.babySex], ['Nama bayi', r.babyName],
       ['BB bayi', r.bb], ['PB bayi', r.pb], ['APGAR', r.apgar],
       ['IMD', r.imd ? 'Ya' : ''], ['Vitamin K1', r.vitK1 ? 'Ya' : ''],
       ['HB0', r.hb0 ? 'Ya' : ''], ['ICD-10', histIcd(r.icd10)], ['Catatan', r.note]]));

    mine(st.nifasRecords).forEach((r) => {
      const bbl = r.bbl || {};
      add('nifas', 'Nifas & BBL', 'nifas', r,
        histParts(['Nifas', r.stage]),
        histParts([histVal('TD', r.td), histVal('Suhu ibu', r.temp, '°C'),
          bbl.bb ? `BB bayi ${bbl.bb} gram` : '',
          histIcd(r.icd10) ? `ICD-10 ${histIcd(r.icd10)}` : '']),
        [['Tanggal', historyDateID(r.date)], ['Jam', r.time], ['Tahap', r.stage],
         ['TD ibu', r.td], ['Suhu ibu', r.temp], ['TFU', r.tfu], ['Lochea', r.lochea],
         ['Perineum', r.perineum], ['ASI', r.asi], ['Vitamin A', r.vitA ? 'Ya' : ''],
         ['Nama bayi', bbl.name], ['BB bayi', bbl.bb], ['PB bayi', bbl.pb],
         ['Suhu bayi', bbl.temp], ['Tali pusat', bbl.cord], ['Ikterus', bbl.ikterus],
         ['Menyusu', bbl.menyusu], ['ICD-10', histIcd(r.icd10)], ['Catatan', r.note]]);
    });

    mine(st.usgRecords).forEach((r) => add('usg', 'USG', 'usg', r,
      'USG Kebidanan',
      histParts([histVal('UK', r.gaUsg), histVal('EFW', r.efw, ' gram'), histVal('DJJ', r.djj)]),
      [['Tanggal', historyDateID(r.date)], ['Pemeriksa', r.examiner],
       ['Jumlah janin', r.fetusCount], ['Presentasi', r.presentation],
       ['BPD', r.bpd], ['HC', r.hc], ['AC', r.ac], ['FL', r.fl], ['EFW', r.efw],
       ['UK USG', r.gaUsg], ['HPL USG', historyDateID(r.eddUsg)],
       ['Plasenta', r.placenta], ['Cairan ketuban', r.sdp], ['DJJ', r.djj],
       ['Kesimpulan', r.conclusion]]));

    mine(st.ivaRecords).forEach((r) => add('iva', 'IVA & SADANIS', 'iva_sadanis', r,
      'IVA Test',
      histParts([r.result, r.action]),
      [['Tanggal', historyDateID(r.date)], ['Hasil', r.result], ['Detail lesi', r.lesion],
       ['Kelayakan krioterapi', r.cryoEligibility], ['Tindakan', r.action],
       ['Catatan', r.notes]]));
    mine(st.sadanisRecords).forEach((r) => add('iva', 'IVA & SADANIS', 'iva_sadanis', r,
      'SADANIS',
      histParts([r.result, r.finding]),
      [['Tanggal', historyDateID(r.date)], ['Hasil', r.result], ['Temuan', r.finding],
       ['Edukasi SADARI', r.sadariEducated ? 'Ya' : ''], ['Rencana', r.plan]]));

    mine(st.wellnessRecords).forEach((r) => add('wellness', 'Baby Spa', 'wellness', r,
      histParts(['Baby Spa & Home Care', r.serviceName]),
      histParts([r.location, Number(r.duration) > 0 ? `${r.duration} menit` : '',
        S.formatRupiah(r.price)]),
      [['Tanggal', historyDateID(r.date)], ['Layanan', r.serviceName],
       ['Lokasi', r.location], ['Durasi', r.duration], ['Terapis', r.therapist],
       ['Tarif', S.formatRupiah(r.price)], ['Catatan', r.notes]]));

    // Tanggal mustahil (2026-13-45, 31 Feb) dan tanggal rusak urut
    // paling bawah; jam lama tanpa nol depan (9:00) tetap urut benar.
    out.sort((a, b) => historyDateSortKey(b.date).localeCompare(historyDateSortKey(a.date))
      || historyTimeSortKey(b.time).localeCompare(historyTimeSortKey(a.time)));
    return out;
  }

  function openPatientHistory(id) {
    historyPatientId = id || '';
    historyFilter = 'semua';
    expandedHistoryKey = '';
    navigate('riwayat_pasien', historyPatientId);
  }
  function setHistoryFilter(filter) {
    historyFilter = filter || 'semua';
    expandedHistoryKey = '';
    renderCurrent();
  }
  function toggleHistoryEntry(key) {
    expandedHistoryKey = expandedHistoryKey === key ? '' : key;
    renderCurrent();
  }

  function historyAgeText(patient) {
    if (!patient.dob) return '-';
    const years = S.calcAgeYears(patient.dob);
    if (years === '' || years === undefined) return '-';
    if (Number(years) >= 1) return `${years} tahun`;
    return `${S.calcAgeMonths(patient.dob)} bulan`;
  }

  function printPatientHistory() {
    const st = S.getState();
    const patient = (st.patients || []).find((p) => p.id === historyPatientId);
    if (!patient) return;
    const bloodType = resolvePatientBloodType(st, patient);
    const all = collectPatientHistory(st, patient.id);
    const rows = historyFilter === 'semua' ? all : all.filter((e) => e.type === historyFilter);
    const filterLabel = (HISTORY_FILTERS.find(([k]) => k === historyFilter) || [])[1] || 'Semua';
    document.getElementById('print-area').innerHTML = `
      <div class="letter-sheet">
        ${buildKopHtml()}
        <div class="letter-title">RIWAYAT KUNJUNGAN PASIEN</div>
        <div class="letter-num">Dicetak: ${historyDateID(S.todayISO())} · Saringan: ${escapeHtml(filterLabel)}</div>
        <p><strong>${escapeHtml(patient.name)}</strong> (${escapeHtml(patient.noRM || '-')}) ·
          ${escapeHtml(historyAgeText(patient))} · HP ${escapeHtml(patient.phone || '-')} ·
          Gol. darah ${escapeHtml(bloodType || '-')} · Alergi: ${escapeHtml(patient.allergies || '-')}</p>
        ${rows.length === 0 ? '<p>Belum ada kunjungan tercatat.</p>' : `
          <table class="letter-table" style="width:100%;">
            <thead><tr><th>Tanggal</th><th>Jenis</th><th>Kunjungan</th><th>Ringkasan</th></tr></thead>
            <tbody>
              ${rows.map((e) => `<tr>
                <td>${escapeHtml(historyDateID(e.date))}${e.time ? `<br/>${escapeHtml(e.time)}` : ''}</td>
                <td>${escapeHtml(e.label)}</td>
                <td>${escapeHtml(e.title)}</td>
                <td>${escapeHtml(e.summary)}</td>
              </tr>`).join('')}
            </tbody>
          </table>`}
        ${buildSignatureHtml(S.todayISO())}
      </div>`;
    S.printWithToast('riwayat pasien');
  }

  registerModule('riwayat_pasien', (el) => {
    const st = S.getState();
    const patient = (st.patients || []).find((p) => p.id === historyPatientId);
    if (!patient) {
      el.innerHTML = `
        <div class="card">
          <h2 class="card-title">Riwayat Pasien</h2>
          <p class="text-muted">Pasien tidak ditemukan. Pilih pasien dari menu Data Pasien.</p>
          <button class="btn btn-primary" data-tpmb-act="navigate" data-tpmb-a1="pasien">Kembali ke Data Pasien</button>
        </div>`;
      return;
    }
    const bloodType = resolvePatientBloodType(st, patient);
    const all = collectPatientHistory(st, patient.id);
    const present = new Set(all.map((e) => e.type));
    const filters = HISTORY_FILTERS.filter(([k]) => HISTORY_ALWAYS.includes(k) || present.has(k));
    if (!filters.some(([k]) => k === historyFilter)) historyFilter = 'semua';
    const rows = historyFilter === 'semua' ? all : all.filter((e) => e.type === historyFilter);

    el.innerHTML = `
      <div class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">${escapeHtml(patient.name)}${patient.archived ? ' <span class="badge badge-danger">Diarsipkan</span>' : ''}</h2>
            <p class="text-muted">${escapeHtml(patient.noRM || '-')} · ${escapeHtml(historyAgeText(patient))} ·
              ${escapeHtml(patient.phone || '-')} · Gol. darah ${escapeHtml(bloodType || '-')} ·
              Alergi: ${escapeHtml(patient.allergies || '-')}</p>
            ${patient.archived && patient.archiveReason ? `<p class="text-muted">Alasan arsip: ${escapeHtml(patient.archiveReason)}</p>` : ''}
          </div>
          <div class="flex gap-8 flex-wrap">
            <button class="btn btn-secondary" data-tpmb-act="navigate" data-tpmb-a1="pasien">Kembali</button>
            <button class="btn btn-primary" data-tpmb-act="printPatientHistory">Cetak Riwayat</button>
          </div>
        </div>
        <div class="flex gap-8 flex-wrap" role="group" aria-label="Saringan jenis kunjungan">
          ${filters.map(([k, label]) => `
            <button class="btn btn-sm ${historyFilter === k ? 'btn-primary' : 'btn-secondary'}"
              data-tpmb-act="setHistoryFilter" data-tpmb-a1="${escapeHtml(k)}"
              aria-pressed="${historyFilter === k ? 'true' : 'false'}">${escapeHtml(label)}</button>`).join('')}
        </div>
      </div>

      ${rows.length === 0
        ? `<div class="card"><p class="text-muted">${all.length === 0
            ? 'Belum ada kunjungan tercatat untuk pasien ini.'
            : 'Tidak ada kunjungan pada saringan ini.'}</p></div>`
        : rows.map((e) => `
          <div class="card">
            <div class="flex gap-8 flex-wrap" style="align-items:flex-start;">
              <div style="min-width:96px;">
                <strong>${escapeHtml(historyDateID(e.date))}</strong>
                ${e.time ? `<br/><span class="text-muted">${escapeHtml(e.time)}</span>` : ''}
              </div>
              <div style="flex:1; min-width:200px;">
                <strong>${escapeHtml(e.title)}</strong>
                <span class="badge badge-info">${escapeHtml(e.label)}</span>
                <div class="text-muted">${escapeHtml(e.summary)}</div>
              </div>
              <button class="btn btn-sm btn-secondary" data-tpmb-act="toggleHistoryEntry"
                data-tpmb-a1="${escapeHtml(e.key)}"
                aria-expanded="${expandedHistoryKey === e.key ? 'true' : 'false'}">
                ${expandedHistoryKey === e.key ? 'Tutup Detail' : 'Detail'}</button>
            </div>
            ${expandedHistoryKey === e.key ? `
              <div class="table-wrap" style="margin-top:12px;">
                <table>
                  <tbody>
                    ${e.detail.length === 0 ? '<tr><td class="text-muted">Tidak ada detail tambahan.</td></tr>'
                      : e.detail.map(([k, v]) => `<tr><td style="min-width:160px;"><strong>${escapeHtml(k)}</strong></td><td>${escapeHtml(v)}</td></tr>`).join('')}
                  </tbody>
                </table>
              </div>
              <button class="btn btn-sm btn-primary" style="margin-top:12px;"
                data-tpmb-act="navigate" data-tpmb-a1="${escapeHtml(e.tab)}"
                data-tpmb-a2="${escapeHtml(patient.id)}">Buka Menu ${escapeHtml(e.label)}</button>
            ` : ''}
          </div>`).join('')}
    `;
  });

  // ==================== 4. FARMASI (FEFO PENUH) ====================
  let pharmacyTab = 'stok'; // 'stok' | 'eresep' | 'kartu' | 'opname'
  let kartuFilter = '';
  registerModule('farmasi', (el) => {
    const st = S.getState();
    const batches = S.getSortedBatches();
    const waitingRx = st.ePrescriptions.filter((x) => x.status === 'menunggu');
    const uniqueNames = Array.from(new Set(st.pharmacyBatches.map((b) => b.name).concat(st.stockMovements.map((m) => m.itemName)))).sort();

    let tabBody = '';

    if (pharmacyTab === 'stok') {
      tabBody = `
        <div class="card">
          <div class="card-header">
            <h2 class="card-title">Tambah Stok Obat / Vaksin / Alkon (Batch FEFO)</h2>
          </div>
          <form id="form-batch" class="grid-3">
            <div class="form-group autocomplete-wrap">
              <label for="b-name">Pilih Obat dari Katalog (Data Induk) *</label>
              <input type="text" id="b-name" required placeholder="Ketik untuk mencari obat di katalog…" autocomplete="off" />
              <div id="b-name-dropdown" class="autocomplete-list hidden"></div>
              ${S.isBidan() ? `<div class="flex gap-8 mt-8 u-align-center">
                <span class="text-muted">Tidak ada di katalog?</span>
                <button type="button" class="btn btn-sm btn-secondary" id="btn-quick-add-drug-batch">+ Tambah obat baru ke katalog</button>
              </div>` : ''}
            </div>
            <div class="form-group">
              <label for="b-cat">Kategori</label>
              <select id="b-cat">
                <option value="Obat">Obat</option>
                <option value="Vitamin/Suplemen">Vitamin / Suplemen</option>
                <option value="Vaksin">Vaksin</option>
                <option value="Alkon KB">Alkon KB</option>
              </select>
            </div>
            <div class="form-group">
              <label for="b-num">Nomor Batch *</label>
              <input type="text" id="b-num" required placeholder="Misal: B2026-01" />
            </div>
            <div class="form-group">
              <label for="b-exp">Tanggal Kedaluwarsa (ED) *</label>
              <input type="date" id="b-exp" required />
            </div>
            <div class="form-group">
              <label for="b-qty">Jumlah Stok *</label>
              <input type="number" id="b-qty" min="0" required value="" placeholder="-" />
            </div>
            <div class="form-group">
              <label for="b-unit">Bentuk Sediaan / Satuan</label>
              <select id="b-unit">
                ${['tablet','kapsul','sirup','vial','ampul','strip','tube','set','pcs','botol','sachet','suppositoria','tetes','salep'].map((f) => `<option value="${f}" ${f === 'tablet' ? 'selected' : ''}>${f}</option>`).join('')}
              </select>
            </div>
            <div class="form-group">
              <label for="b-price">Harga Jual (Rp) * <span class="text-muted">(otomatis dari katalog, bisa diubah)</span></label>
              <input type="number" id="b-price" min="0" required value="" placeholder="-" />
            </div>
            <div class="form-group">
              <label for="b-min">Stok Minimum Peringatan</label>
              <input type="number" id="b-min" min="0" value="" placeholder="-" />
            </div>
            <div class="form-group u-form-foot">
              <button type="submit" class="btn btn-primary u-full">+ Simpan Batch</button>
            </div>
          </form>
        </div>

        <div class="card">
          <div class="card-header">
            <h2 class="card-title">Daftar Stok Diurutkan FEFO (First Expired First Out)</h2>
          </div>
          ${batches.length === 0 ? '<p class="text-muted">Belum ada stok farmasi. Tambahkan batch obat/vaksin di atas.</p>' : `
            <div class="table-wrap">
              <table>
                <thead><tr><th>Nama Item</th><th>Kategori</th><th>Batch</th><th>Kedaluwarsa (ED)</th><th>Stok</th><th>Harga</th><th>Aksi</th></tr></thead>
                <tbody>
                  ${batches.map((b) => {
                    const expired = S.isBatchExpired(b);
                    const isLow = Number(b.qty) <= Number(b.minStock || 5);
                    return `<tr>
                      <td><strong>${escapeHtml(b.name)}</strong>${expired && Number(b.qty) > 0 ? '<br/><span class="badge badge-danger">Kedaluwarsa, tidak boleh diserahkan</span>' : ''}</td>
                      <td>${escapeHtml(b.category)}</td>
                      <td><code>${escapeHtml(b.batchNumber)}</code></td>
                      <td>${S.formatDateID(b.expiryDate)}</td>
                      <td><span class="badge ${expired ? 'badge-danger' : isLow ? 'badge-warning' : 'badge-success'}">${escapeHtml(b.qty)} ${escapeHtml(b.unit || '')}</span></td>
                      <td>${S.formatRupiah(b.price)}</td>
                      <td class="flex gap-8">
                        ${S.isBidan() ? `
                        <button class="btn btn-sm btn-secondary" data-tpmb-act="adjustBatch" data-tpmb-a1="${escapeHtml(b.id)}" data-tpmb-a2="1" aria-label="Tambah satu stok ${escapeHtml(b.name)} batch ${escapeHtml(b.batchNumber)}">+1</button>
                        <button class="btn btn-sm btn-secondary" data-tpmb-act="adjustBatch" data-tpmb-a1="${escapeHtml(b.id)}" data-tpmb-a2="-1" aria-label="Kurangi satu stok ${escapeHtml(b.name)} batch ${escapeHtml(b.batchNumber)}">-1</button>
                        <button class="btn btn-sm btn-danger" data-tpmb-act="deleteBatch" data-tpmb-a1="${escapeHtml(b.id)}">Hapus</button>` : '<span class="text-muted">Penyesuaian stok khusus Bidan</span>'}
                      </td>
                    </tr>`;
                  }).join('')}
                </tbody>
              </table>
            </div>
          `}
        </div>
      `;
    } else if (pharmacyTab === 'eresep') {
      tabBody = `
        <div class="card">
          <div class="card-header">
            <h2 class="card-title">Antrean E-Resep dari Workstation (${waitingRx.length} Menunggu)</h2>
          </div>
          ${st.ePrescriptions.length === 0 ? '<p class="text-muted">Belum ada E-Resep masuk dari Workstation SOAP.</p>' : `
            <div class="table-wrap">
              <table>
                <thead><tr><th>Tanggal &amp; Jam</th><th>Pasien</th><th>Rincian Obat &amp; Aturan Pakai</th><th>Status &amp; Batch FEFO</th><th>Aksi</th></tr></thead>
                <tbody>
                  ${st.ePrescriptions.map((rx) => {
                    const p = S.getPatient(rx.patientId);
                    return `<tr>
                      <td>${S.formatDateID(rx.date)}<br/><span class="text-muted">${escapeHtml(rx.time || '')}</span></td>
                      <td>${p ? `<strong>${escapeHtml(p.name)}</strong><br/><span class="text-muted">${escapeHtml(p.noRM)}</span>` : '-'}</td>
                      <td>
                        <ul class="plain-list">
                          ${rx.items.map((it) => `<li><strong>${escapeHtml(it.name)}</strong> x${escapeHtml(it.qty)}, <em>${escapeHtml(it.dose)}</em></li>`).join('')}
                        </ul>
                      </td>
                      <td>
                        ${rx.status === 'menunggu'
                          ? '<span class="badge badge-warning">Menunggu Diserahkan</span>'
                          : `<span class="badge badge-success">Diserahkan (FEFO)</span><br/><span class="text-muted">${(rx.dispensedDetail || []).map((d) => `${escapeHtml(d.name)}: ${d.batches.map((b) => `${escapeHtml(b.batchNumber)}(${escapeHtml(b.qty)})`).join(',')}`).join('; ')}</span>`}
                      </td>
                      <td class="flex gap-8 flex-wrap">
                        ${rx.status === 'menunggu' ? `<button class="btn btn-sm btn-success" data-tpmb-act="dispenseEPrescription" data-tpmb-a1="${escapeHtml(rx.id)}">${I('centang-lingkaran')} Serahkan (FEFO)</button>` : ''}
                        <button class="btn btn-sm btn-secondary" data-tpmb-act="printEtiket" data-tpmb-a1="${escapeHtml(rx.id)}">${I('etiket')} Cetak Etiket</button>
                      </td>
                    </tr>`;
                  }).join('')}
                </tbody>
              </table>
            </div>
          `}
        </div>
      `;
    } else if (pharmacyTab === 'kartu') {
      const movs = st.stockMovements.filter((m) => !kartuFilter || m.itemName.toLowerCase().includes(kartuFilter.toLowerCase()));
      tabBody = `
        <div class="card">
          <div class="card-header">
            <h2 class="card-title">Kartu Stok (Riwayat Mutasi Masuk / Keluar / Opname)</h2>
            <select id="kartu-filter" class="u-auto" aria-label="Saring kartu stok berdasarkan nama obat">
              <option value="">-- Semua Obat / Item --</option>
              ${uniqueNames.map((n) => `<option value="${escapeHtml(n)}" ${kartuFilter === n ? 'selected' : ''}>${escapeHtml(n)}</option>`).join('')}
            </select>
          </div>
          ${movs.length === 0 ? '<p class="text-muted">Belum ada mutasi stok tercatat.</p>' : `
            <div class="table-wrap">
              <table>
                <thead><tr><th>Tanggal &amp; Jam</th><th>Nama Item</th><th>Batch</th><th>Jenis</th><th>Mutasi</th><th>Sisa Batch</th><th>Keterangan</th></tr></thead>
                <tbody>
                  ${movs.slice(0, 200).map((m) => `
                    <tr>
                      <td>${S.formatDateID(m.date)} <span class="text-muted">${escapeHtml(m.time || '')}</span></td>
                      <td><strong>${escapeHtml(m.itemName)}</strong></td>
                      <td><code>${escapeHtml(m.batchNumber)}</code></td>
                      <td><span class="badge ${m.type === 'masuk' ? 'badge-success' : m.type === 'keluar' ? 'badge-danger' : 'badge-info'}">${escapeHtml(m.type.toUpperCase())}</span></td>
                      <td><strong>${(Number(m.qtyChange) || 0) > 0 ? '+' + (Number(m.qtyChange) || 0) : (Number(m.qtyChange) || 0)}</strong></td>
                      <td>${escapeHtml(m.balanceAfter)}</td>
                      <td>${escapeHtml(m.note)}</td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            </div>
          `}
        </div>
      `;
    } else if (pharmacyTab === 'opname') {
      tabBody = `
        <div class="card">
          <div class="card-header">
            <h2 class="card-title">Stock Opname (Penyesuaian Stok Fisik)</h2>
          </div>
          ${!S.isBidan() ? '<div class="alert alert-warning">Stock opname hanya untuk Bidan Pemilik, karena ia mengubah jumlah stok resmi. Riwayat opname di bawah tetap bisa dibaca.</div>' : batches.length === 0 ? '<p class="text-muted">Belum ada batch obat untuk di-opname.</p>' : `
            <form id="form-opname">
              <div class="table-wrap mb-12">
                <table>
                  <thead><tr><th>Nama Item</th><th>Batch</th><th>ED</th><th>Stok Sistem</th><th>Stok Fisik</th><th>Selisih</th><th>Catatan Opname</th></tr></thead>
                  <tbody>
                    ${batches.map((b) => `
                      <tr>
                        <td><strong>${escapeHtml(b.name)}</strong></td>
                        <td><code>${escapeHtml(b.batchNumber)}</code></td>
                        <td>${S.formatDateID(b.expiryDate)}</td>
                        <td>${escapeHtml(b.qty)} ${escapeHtml(b.unit || '')}</td>
                        <td><input type="number" min="0" class="opn-phys input-narrow" aria-label="Stok fisik ${escapeHtml(b.name)}" data-id="${escapeHtml(b.id)}" data-sys="${escapeHtml(b.qty)}" value="${escapeHtml(b.qty)}" /></td>
                        <td><span class="opn-diff badge badge-muted" data-diff-for="${escapeHtml(b.id)}">0</span></td>
                        <td><input type="text" class="opn-note" aria-label="Alasan selisih ${escapeHtml(b.name)}" data-note-for="${escapeHtml(b.id)}" placeholder="Alasan selisih (opsional)" /></td>
                      </tr>
                    `).join('')}
                  </tbody>
                </table>
              </div>
              <button type="submit" class="btn btn-primary">Simpan Penyesuaian Stock Opname</button>
            </form>
          `}
        </div>

        <div class="card">
          <div class="card-header"><h2 class="card-title">Riwayat Stock Opname (${st.stockOpnameLogs.length})</h2></div>
          ${st.stockOpnameLogs.length === 0 ? '<p class="text-muted">Belum ada riwayat stock opname.</p>' : `
            <div class="table-wrap">
              <table>
                <thead><tr><th>Tanggal</th><th>Item (Batch)</th><th>Sistem</th><th>Fisik</th><th>Selisih</th><th>Catatan</th></tr></thead>
                <tbody>
                  ${st.stockOpnameLogs.slice(0, 50).map((o) => `
                    <tr>
                      <td>${S.formatDateID(o.date)}</td>
                      <td><strong>${escapeHtml(o.itemName)}</strong> (<code>${escapeHtml(o.batchNumber)}</code>)</td>
                      <td>${escapeHtml(o.systemQty)}</td>
                      <td>${escapeHtml(o.physicalQty)}</td>
                      <td><span class="badge ${o.diff === 0 ? 'badge-muted' : o.diff > 0 ? 'badge-success' : 'badge-danger'}">${(Number(o.diff) || 0) > 0 ? '+' + (Number(o.diff) || 0) : (Number(o.diff) || 0)}</span></td>
                      <td>${escapeHtml(o.note || '-')}</td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            </div>
          `}
        </div>
      `;
    }

    el.innerHTML = `
      <div class="subtab-bar mb-12">
        <button class="btn ${pharmacyTab === 'stok' ? 'btn-primary' : 'btn-secondary'}" data-ptab="stok">${I('farmasi')} Stok Batch FEFO (${batches.length})</button>
        <button class="btn ${pharmacyTab === 'eresep' ? 'btn-primary' : 'btn-secondary'}" data-ptab="eresep">${I('pil')} Antrean E-Resep (${waitingRx.length})</button>
        <button class="btn ${pharmacyTab === 'kartu' ? 'btn-primary' : 'btn-secondary'}" data-ptab="kartu">${I('buku')} Kartu Stok</button>
        <button class="btn ${pharmacyTab === 'opname' ? 'btn-primary' : 'btn-secondary'}" data-ptab="opname">${I('papan')} Stock Opname</button>
      </div>
      ${tabBody}
    `;

    document.querySelectorAll('[data-ptab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        pharmacyTab = btn.dataset.ptab;
        renderCurrent();
      });
    });

    if (pharmacyTab === 'stok') {
      // Picker obat dengan pencarian dari Katalog (Data Induk) + stok lama
      setupDrugSearch(document.getElementById('b-name'), document.getElementById('b-name-dropdown'), (item) => {
        const catEl = document.getElementById('b-cat'); if (catEl) catEl.value = item.category || 'Obat';
        const unitEl = document.getElementById('b-unit'); if (unitEl) unitEl.value = item.form || 'tablet';
        const priceEl = document.getElementById('b-price'); if (priceEl) priceEl.value = item.price || 0;
      });
      const qaBtn = document.getElementById('btn-quick-add-drug-batch');
      if (qaBtn) {
        qaBtn.addEventListener('click', () => {
          openQuickAddDrugModal(document.getElementById('b-name').value.trim(), (entry) => {
            document.getElementById('b-name').value = entry.name;
            document.getElementById('b-cat').value = entry.category || 'Obat';
            document.getElementById('b-unit').value = entry.form || 'tablet';
            document.getElementById('b-price').value = entry.defaultPrice || 0;
          });
        });
      }
      document.getElementById('form-batch').addEventListener('submit', async (e) => {
        e.preventDefault();
        const name = document.getElementById('b-name').value.trim();
        const batchNumber = document.getElementById('b-num').value.trim();
        const qty = Number(document.getElementById('b-qty').value || 0);
        const unitVal = document.getElementById('b-unit').value;
        const priceVal = Number(document.getElementById('b-price').value || 0);
        const catVal = document.getElementById('b-cat').value;
        const expiryVal = document.getElementById('b-exp').value;
        const minVal = Number(document.getElementById('b-min').value || 0);
        const invalidBatch = (!document.getElementById('b-price').value.trim() ? 'Harga jual wajib diisi.' : '')
          || S.validateQtyPrice({ qty, price: priceVal, qtyLabel: 'Jumlah stok', priceLabel: 'Harga jual' })
          || (minVal < 0 ? 'Stok minimum tidak boleh negatif.' : '')
          || (!expiryVal ? 'Tanggal kedaluwarsa wajib diisi, FEFO tidak bisa bekerja tanpanya.' : '');
        if (invalidBatch) { S.showToast(invalidBatch, 'danger'); return; }
        if (expiryVal < S.todayISO() && !(await confirmAction({
          title: 'Batch ini sudah kedaluwarsa',
          message: `Tanggal kedaluwarsanya ${S.formatDateID(expiryVal)}, sudah lewat. Batchnya tetap bisa dicatat untuk keperluan pemusnahan, tetapi FEFO tidak akan pernah menyerahkannya ke pasien dan stoknya tidak dihitung tersedia. Periksa lagi tanggalnya bila ini salah ketik.`,
          confirmLabel: 'Tetap Catat Batch'
        }))) return;
        // Obat yang diketik tapi belum ada di katalog otomatis disimpan
        // sebagai data induk, supaya sekali jalan tetap bisa masuk.
        const isNewDrug = !S.findDrugByName(name);
        if (isNewDrug && S.isBidan()) {
          S.ensureDrugInCatalog({ name, form: unitVal, category: catVal, defaultPrice: priceVal });
        }
        const newBatchId = S.uid('bat');
        st.pharmacyBatches.push({
          id: newBatchId,
          name,
          category: catVal,
          batchNumber,
          expiryDate: expiryVal,
          qty,
          unit: unitVal || 'pcs',
          price: priceVal,
          minStock: minVal
        });
        S.recordStockMovement({
          itemName: name,
          batchNumber,
          batchId: newBatchId,
          type: 'masuk',
          qtyChange: qty,
          balanceAfter: qty,
          note: 'Stok batch baru'
        });
        S.addAuditLog('Farmasi', 'Tambah Batch', `${name} [${batchNumber}] qty=${qty}${isNewDrug ? ' (obat baru ditambahkan ke katalog)' : ''}`);
        S.saveState();
        S.showToast(isNewDrug ? `Batch ditambahkan & "${name}" disimpan ke Katalog Obat.` : 'Batch farmasi ditambahkan.', 'success');
        renderCurrent();
      });
    } else if (pharmacyTab === 'kartu') {
      document.getElementById('kartu-filter').addEventListener('change', (e) => {
        kartuFilter = e.target.value;
        renderCurrent();
      });
    } else if (pharmacyTab === 'opname') {
      const escapeCssAttr = (val) => (globalThis.CSS && CSS.escape)
        ? CSS.escape(String(val ?? ''))
        : String(val ?? '').replace(/["\\\[\]]/g, '\\$&');
      document.querySelectorAll('.opn-phys').forEach((inp) => {
        inp.addEventListener('input', () => {
          const diff = Number(inp.value || 0) - Number(inp.dataset.sys || 0);
          const badge = document.querySelector(`[data-diff-for="${escapeCssAttr(inp.dataset.id)}"]`);
          if (badge) {
            badge.textContent = diff > 0 ? `+${diff}` : String(diff);
            badge.className = `opn-diff badge ${diff === 0 ? 'badge-muted' : diff > 0 ? 'badge-success' : 'badge-danger'}`;
          }
        });
      });

      const opnForm = document.getElementById('form-opname');
      if (opnForm) {
        opnForm.addEventListener('submit', async (e) => {
          e.preventDefault();
          if (!guardBidanAction('melakukan stock opname')) return;
          // Selisihnya dikumpulkan dulu dan ditunjukkan sebelum
          // diterapkan: opname mengubah stok resmi banyak batch
          // sekaligus, jadi ia tidak boleh jalan dari satu ketukan
          // tanpa ringkasan.
          const changes = [];
          let invalidPhys = '';
          document.querySelectorAll('.opn-phys').forEach((inp) => {
            const b = st.pharmacyBatches.find((x) => x.id === inp.dataset.id);
            if (!b) return;
            const physQty = Number(inp.value);
            if (!Number.isFinite(physQty) || physQty < 0) {
              invalidPhys = `Stok fisik ${b.name} tidak boleh negatif atau kosong.`;
              return;
            }
            const sysQty = Number(b.qty);
            if (physQty !== sysQty) {
              changes.push({
                b, sysQty, physQty, diff: physQty - sysQty,
                note: document.querySelector(`[data-note-for="${escapeCssAttr(b.id)}"]`)?.value.trim() || 'Penyesuaian Stock Opname'
              });
            }
          });
          if (invalidPhys) { S.showToast(invalidPhys, 'danger'); return; }
          if (changes.length === 0) {
            S.showToast('Tidak ada selisih stok untuk disesuaikan.');
            return;
          }
          const summary = changes.slice(0, 8)
            .map((c) => `${c.b.name} [${c.b.batchNumber}] ${c.sysQty} menjadi ${c.physQty} (${c.diff > 0 ? '+' : ''}${c.diff})`)
            .join('; ');
          if (!(await confirmAction({
            title: 'Terapkan stock opname ini?',
            message: `${changes.length} batch akan diubah jumlah resminya mengikuti hitungan fisik: ${summary}${changes.length > 8 ? `; dan ${changes.length - 8} batch lain` : ''}. Selisihnya tercatat di kartu stok dan audit, dan tidak bisa dibatalkan kecuali lewat opname baru.`,
            confirmLabel: 'Ya, Terapkan Opname'
          }))) return;
          changes.forEach((c) => {
            c.b.qty = c.physQty;
            S.recordStockMovement({
              itemName: c.b.name, batchNumber: c.b.batchNumber, batchId: c.b.id, type: 'opname',
              qtyChange: c.diff, balanceAfter: c.physQty, note: c.note
            });
            st.stockOpnameLogs.unshift({
              id: S.uid('opn'), date: S.todayISO(), itemName: c.b.name,
              batchNumber: c.b.batchNumber, batchId: c.b.id, systemQty: c.sysQty,
              physicalQty: c.physQty, diff: c.diff, note: c.note
            });
          });
          S.addAuditLog('Farmasi', 'Stock Opname', `${changes.length} batch disesuaikan: ${summary}`);
          S.saveState();
          S.showToast(`${changes.length} batch disesuaikan melalui Stock Opname.`, 'success');
          renderCurrent();
        });
      }
    }
  });

  async function dispenseEPrescription(rxId) {
    const st = S.getState();
    const rx = st.ePrescriptions.find((x) => x.id === rxId);
    if (!rx || rx.status !== 'menunggu') return;
    const p = S.getPatient(rx.patientId);

    // Seluruh resep diperiksa DULU, sebelum satu batch pun terpotong
    // (20 Des 2026). Cara lama memotong seadanya lalu menandai resep
    // diserahkan dan menampilkan toast sukses, jadi resep yang stoknya
    // kurang, atau yang stoknya hanya batch kedaluwarsa, terlihat
    // beres padahal pasien tidak menerima obatnya.
    const needs = {};
    rx.items.forEach((it) => {
      const key = String(it.name || '').toLowerCase();
      needs[key] = needs[key] || { name: it.name, qty: 0 };
      needs[key].qty += Number(it.qty || 0);
    });
    const shortages = Object.values(needs)
      .map((n) => ({ ...n, ...S.checkPharmacyStock(n.name) }))
      .filter((n) => n.qty < 1 || n.available < n.qty);
    if (shortages.length) {
      openModal('E-Resep belum bisa diserahkan', `
        <div class="alert alert-danger" role="alert">
          <strong>Penyerahan dihentikan, tidak ada stok yang terpotong.</strong>
          Stok yang masih berlaku tidak mencukupi resep ini, dan batch
          kedaluwarsa tidak pernah dipakai untuk menutup kekurangannya.
        </div>
        <div class="table-wrap mb-12">
          <table>
            <thead><tr><th>Obat</th><th>Dibutuhkan</th><th>Tersedia (berlaku)</th><th>Terkunci kedaluwarsa</th></tr></thead>
            <tbody>
              ${shortages.map((n) => `<tr>
                <td><strong>${escapeHtml(n.name)}</strong></td>
                <td>${escapeHtml(n.qty)}</td>
                <td><span class="badge badge-danger">${escapeHtml(n.available)}</span></td>
                <td>${n.expiredQty ? `${escapeHtml(n.expiredQty)} (batch ${n.expiredBatches.map((x) => escapeHtml(x)).join(', ')})` : '-'}</td>
              </tr>`).join('')}
            </tbody>
          </table>
        </div>
        <p class="text-muted">Tambah stok batch yang masih berlaku di tab Stok Batch FEFO, atau ubah resepnya menjadi resep luar di Workstation. Resep ini tetap berstatus menunggu sampai stoknya cukup.</p>
        <div class="flex gap-8 u-actions-end mt-12">
          <button type="button" class="btn btn-primary" data-tpmb-act="closeModal">Mengerti</button>
        </div>`);
      S.showToast('E-Resep tidak diserahkan: stok yang masih berlaku tidak cukup.', 'danger');
      return;
    }

    const plan = Object.values(needs).map((n) => {
      let left = n.qty;
      const parts = [];
      S.usableBatchesFEFO(n.name).forEach((b) => {
        if (left <= 0) return;
        const take = Math.min(Number(b.qty), left);
        left -= take;
        parts.push(`${b.batchNumber} (${take}, ED ${S.formatDateID(b.expiryDate)})`);
      });
      return `${n.name} x${n.qty} dari batch ${parts.join(', ')}`;
    }).join('; ');
    if (!(await confirmAction({
      title: 'Serahkan e-resep ini?',
      message: `Untuk ${p ? p.name : 'pasien ini'}: ${plan}. Urutannya FEFO, batch yang kedaluwarsanya paling dekat tetapi masih berlaku dipakai duluan. Stok langsung terpotong dan resepnya ditandai diserahkan.`,
      confirmLabel: 'Ya, Serahkan Obat',
      danger: false
    }))) return;

    const details = [];
    rx.items.forEach((it) => {
      const res = S.deductPharmacyFEFO(it.name, it.qty, {
        note: `E-Resep ${p ? p.name : ''}`.trim(),
        ref: rx.id
      });
      details.push({ name: it.name, qty: it.qty, deducted: res.deducted, batches: res.batchesUsed });
    });
    rx.status = 'diserahkan';
    rx.dispensedAt = `${S.todayISO()}T${S.nowTime()}:00+08:00`;
    rx.dispensedDetail = details;
    S.addAuditLog('Farmasi', 'Serahkan E-Resep (FEFO)', `${p ? p.name : '-'}: ${details.map((d) => `${d.name} (${d.deducted} dari ${d.batches.map((b) => b.batchNumber).join(',')})`).join(', ')}`);
    S.saveState();
    S.showToast('E-Resep diserahkan & stok batch FEFO terpotong otomatis.', 'success');
    renderCurrent();
  }

  function printEtiket(rxId) {
    const st = S.getState();
    const rx = st.ePrescriptions.find((x) => x.id === rxId);
    if (!rx) return;
    const p = S.getPatient(rx.patientId);
    const set = st.settings;
    const printArea = document.getElementById('print-area');
    const etiketAddr = formatPracticeAddress(set.address);
    printArea.innerHTML = `
      <div class="etiket-grid">
        ${rx.items.map((it) => `
          <div class="etiket-card">
            <div class="etiket-head">
              <strong>${escapeHtml(set.practiceName || 'TPMB')}</strong>${etiketAddr ? `<br/><span>${escapeHtml(etiketAddr)}</span>` : ''}
            </div>
            <div class="etiket-meta">
              <div>Tgl: ${S.formatDateID(rx.date)}</div>
              <div>Pasien: <strong>${p ? escapeHtml(p.name) : '-'}</strong> (${p ? escapeHtml(p.noRM) : '-'})</div>
            </div>
            <div class="etiket-drug">
              <strong>${escapeHtml(it.name)}</strong> (Jml: ${escapeHtml(it.qty)})
            </div>
            <div class="etiket-dose">
              Aturan Pakai: <strong>${escapeHtml(it.dose)}</strong>
            </div>
          </div>
        `).join('')}
      </div>
    `;
    S.printWithToast('etiket obat');
  }

  function adjustBatch(id, delta) {
    if (!guardBidanAction('menyesuaikan stok batch')) return;
    const st = S.getState();
    const b = st.pharmacyBatches.find((x) => x.id === id);
    if (!b) return;
    if (delta < 0 && S.isBatchExpired(b)) {
      S.showToast('Batch kedaluwarsa tidak dikeluarkan lewat tombol -1 supaya tidak terbaca sebagai penyerahan. Keluarkan lewat Stock Opname dengan catatan pemusnahan, atau hapus batchnya.', 'danger');
      return;
    }
    const prev = Number(b.qty);
    b.qty = Math.max(0, prev + delta);
    const actualDelta = b.qty - prev;
    if (actualDelta !== 0) {
      S.recordStockMovement({
        itemName: b.name,
        batchNumber: b.batchNumber,
        batchId: b.id,
        type: actualDelta > 0 ? 'masuk' : 'keluar',
        qtyChange: actualDelta,
        balanceAfter: b.qty,
        note: 'Penyesuaian manual +/-'
      });
      S.addAuditLog('Farmasi', 'Ubah Stok', `${b.name} [${b.batchNumber}]: ${prev} -> ${b.qty}`);
      S.showToast(`Stok ${b.name} [${b.batchNumber}] sekarang ${b.qty}.`, 'success');
    }
    S.saveState();
    renderCurrent();
  }

  async function deleteBatch(id) {
    if (!guardBidanAction('menghapus batch farmasi')) return;
    const st = S.getState();
    const b = st.pharmacyBatches.find((x) => x.id === id);
    if (!b) return;
    if (!(await confirmAction({
      title: 'Hapus batch ini?',
      message: `${b.name} batch ${b.batchNumber} (sisa ${b.qty} ${b.unit || ''}, ED ${S.formatDateID(b.expiryDate)}) akan hilang dari stok. Kartu stok dan audit lamanya tetap tersimpan. Bila stok fisiknya memang sudah dimusnahkan atau habis, stock opname meninggalkan jejak yang lebih jelas daripada menghapus.`,
      confirmLabel: 'Ya, Hapus Batch'
    }))) return;
    st.pharmacyBatches = st.pharmacyBatches.filter((x) => x.id !== id);
    S.addAuditLog('Farmasi', 'Hapus Batch', `${b.name} [${b.batchNumber}] sisa ${b.qty}`);
    S.saveState();
    S.showToast(`Batch ${b.name} [${b.batchNumber}] dihapus dari stok.`, 'success');
    renderCurrent();
  }

  // ==================== 5. KASIR LENGKAP ====================
  registerModule('kasir', (el) => {
    const st = S.getState();
    const openPaidInvoices = st.invoices.filter((inv) => inv.status === 'lunas' && !inv.shiftId);
    // PERBAIKAN BUG SUMBER: kartu Booking Masuk di modul Kasir mereferensikan
    // `pendingBookings` yang di sumber hanya terdefinisi di modul Antrean,
    // sehingga halaman Kasir gagal total (ReferenceError). Definisi yang sama
    // ditambahkan di sini agar kartu tampil sesuai maksud sumber.
    const pendingBookings = (st.bookings || []).filter((b) => b.status === 'menunggu');
    const openShiftTotal = openPaidInvoices.reduce((s, inv) => s + Number(inv.paidAmount || inv.total || 0), 0);

    el.innerHTML = `
      <div class="card">
        <div class="card-header">
          <h2 class="card-title">Buat Tagihan Manual / Tambahan</h2>
          ${S.isBidan() ? `<button class="btn btn-secondary" data-tpmb-act="openShiftClosingModal">${I('kunci')} Tutup Kasir / Shift Closing (${openPaidInvoices.length} transaksi: ${S.formatRupiah(openShiftTotal)})</button>` : '<span class="badge badge-muted">Tutup Kasir khusus Bidan</span>'}
        </div>
        <form id="form-manual-inv">
          <div class="grid-4">
            <div class="form-group">
              ${renderPatientSearchField({ id: 'inv-pat', label: 'Pasien *', required: true })}
            </div>
            <div class="form-group">
              <label for="inv-item-type">Jenis Item (dari Data Induk)</label>
              <select id="inv-item-type">
                <option value="layanan">Layanan</option>
                <option value="obat">Obat</option>
              </select>
            </div>
            <div class="form-group" id="inv-wrap-tariff">
              <label for="inv-tariff">Layanan, dari Data Induk (Layanan &amp; Tarif)</label>
              <select id="inv-tariff">
                <option value="">-- Pilih Layanan --</option>
                ${st.settings.tariffs.map((t) => `<option value="${escapeHtml(t.id)}" data-price="${escapeHtml(t.price)}" data-name="${escapeHtml(t.name)}">${escapeHtml(t.name)} · ${escapeHtml(t.category)} (${S.formatRupiah(t.price)})</option>`).join('')}
              </select>
            </div>
            <div class="form-group autocomplete-wrap hidden" id="inv-wrap-drug">
              <label for="inv-drug-name">Obat, dari Katalog Obat / Stok</label>
              <input type="text" id="inv-drug-name" placeholder="Ketik untuk mencari obat…" autocomplete="off" />
              <div id="inv-drug-dropdown" class="autocomplete-list hidden"></div>
              ${S.isBidan() ? '<button type="button" class="btn btn-sm btn-secondary mt-8" id="btn-quick-add-drug-kasir">+ Tambah obat baru ke katalog</button>' : ''}
            </div>
          </div>
          <div class="grid-4">
            <div class="form-group">
              <label for="inv-qty">Jumlah (Qty)</label>
              <input type="number" id="inv-qty" min="1" required value="" placeholder="-" />
            </div>
            <div class="form-group">
              <label for="inv-price">Harga Satuan (Rp) * <span class="text-muted">(otomatis dari Data Induk)</span></label>
              <input type="number" id="inv-price" min="0" required value="" placeholder="Pilih layanan dulu" />
            </div>
            <div class="form-group u-form-foot">
              <button type="submit" class="btn btn-primary u-full">+ Buat Tagihan</button>
            </div>
          </div>
          <p class="text-muted">Pilih jenis item dulu: Layanan mengambil nama &amp; tarif dari Data Induk Layanan; Obat mengambil nama &amp; harga dari Katalog Obat / stok Farmasi. Tidak perlu ketik nama manual.</p>
        </form>
      </div>

      <div class="card">
        <div class="card-header">
          <h2 class="card-title">Daftar Tagihan &amp; Pembayaran (${st.invoices.length})</h2>
        </div>
        ${st.invoices.length === 0 ? '<p class="text-muted">Belum ada tagihan kasir. Tagihan otomatis muncul saat menyimpan pemeriksaan/resep atau dibuat manual di atas.</p>' : `
          <div class="table-wrap">
            <table>
              <thead><tr><th>No. Tagihan</th><th>Pasien</th><th>Rincian</th><th>Total</th><th>Status &amp; Metode</th><th>Aksi</th></tr></thead>
              <tbody>
                ${st.invoices.map((inv) => {
                  const p = S.getPatient(inv.patientId);
                  const isRedacted = inv.total === null;
                  const itemsSummary = inv.items.map((it) => `${it.name} x${escapeHtml(it.qty || 1)}`).join(', ');
                  const msg = p && !isRedacted ? `Halo ${p.name}, kuitansi pembayaran ${inv.invoiceNo} tgl ${S.formatDateID(inv.date)} di ${st.settings.practiceName} (${itemsSummary}) sebesar ${S.formatRupiah(inv.total)} (${inv.method || 'Lunas'}). Terima kasih.` : '';
                  return `<tr>
                    <td><strong>${escapeHtml(inv.invoiceNo || 'Tanpa nomor')}</strong><br/><span class="text-muted">${S.formatDateID(inv.date)}</span>${inv.locked ? `<br/><span class="badge badge-muted">${I('kunci')} Shift Terkunci</span>` : ''}</td>
                    <td>${p ? escapeHtml(p.name) : '-'}</td>
                    <td>
                      <ul class="plain-list">
                        ${inv.items.map((it) => `<li>${escapeHtml(it.name)} x${escapeHtml(it.qty || 1)} (${isRedacted || it.price === null ? 'Terbatas' : S.formatRupiah((it.price || 0) * (it.qty || 1))})</li>`).join('')}
                      </ul>
                    </td>
                    <td><strong>${isRedacted ? 'Terbatas' : S.formatRupiah(inv.total)}</strong>${(inv.corrections || []).length ? `<br/><span class="badge badge-warning">Dikoreksi ${inv.corrections.length}x</span>` : ''}</td>
                    <td>
                      ${inv.status === 'lunas'
                        ? `<span class="badge badge-success">Lunas (${escapeHtml(inv.method)})</span>`
                        : `<span class="badge badge-warning">Belum Lunas</span>`}
                    </td>
                    <td class="flex gap-8 flex-wrap">
                      ${inv.status !== 'lunas' ? `
                        <button class="btn btn-sm btn-success" data-tpmb-act="payInvoice" data-tpmb-a1="${escapeHtml(inv.id)}" data-tpmb-a2="Tunai">Tunai</button>
                        <button class="btn btn-sm btn-primary" data-tpmb-act="payWithQrisModal" data-tpmb-a1="${escapeHtml(inv.id)}">QRIS</button>
                        <button class="btn btn-sm btn-secondary" data-tpmb-act="payInvoice" data-tpmb-a1="${escapeHtml(inv.id)}" data-tpmb-a2="Transfer">Transfer</button>
                      ` : isRedacted ? '<span class="text-muted">Terbatas</span>' : `
                        <button class="btn btn-sm btn-secondary" data-tpmb-act="previewReceipt" data-tpmb-a1="${escapeHtml(inv.id)}">${I('cetak')} Struk</button>
                        ${p && p.phone ? `<a class="btn btn-sm btn-wa" target="_blank" rel="noopener noreferrer" href="${S.buildWaLink(p.phone, msg)}">${I('chat')} WA</a>` : ''}
                      `}
                      ${inv.status !== 'lunas' && !inv.locked
                        ? `<button class="btn btn-sm btn-secondary" data-tpmb-act="editInvoiceModal" data-tpmb-a1="${escapeHtml(inv.id)}">${I('ubah')} Edit</button>`
                        : S.isBidan()
                          ? `<button class="btn btn-sm btn-secondary" data-tpmb-act="editInvoiceModal" data-tpmb-a1="${escapeHtml(inv.id)}">${I('kunci')} Koreksi</button>`
                          : '<span class="text-muted">Lunas, koreksi khusus Bidan</span>'}
                    </td>
                  </tr>`;
                }).join('')}
              </tbody>
            </table>
          </div>
        `}
      </div>

      <div class="card">
        <div class="card-header"><h2 class="card-title">Riwayat Tutup Kasir / Shift Closing (${st.shiftClosings.length})</h2></div>
        ${st.shiftClosings.length === 0 ? '<p class="text-muted">Belum ada riwayat tutup kasir.</p>' : `
          <div class="table-wrap">
            <table>
              <thead><tr><th>Tanggal &amp; Jam</th><th>Petugas</th><th>Jml Transaksi</th><th>Tunai</th><th>QRIS</th><th>Transfer</th><th>Lainnya</th><th>Total Shift</th><th>Catatan</th></tr></thead>
              <tbody>
                ${st.shiftClosings.map((sh) => `
                  <tr>
                    <td>${S.formatDateID(sh.date)} <span class="text-muted">${escapeHtml(sh.time)}</span></td>
                    <td>${escapeHtml(sh.cashierName || '-')}</td>
                    <td>${escapeHtml(sh.txCount)}</td>
                    <td>${S.isBidan() ? S.formatRupiah(sh.byMethod.Tunai || 0) : 'Terbatas'}</td>
                    <td>${S.isBidan() ? S.formatRupiah(sh.byMethod.QRIS || 0) : 'Terbatas'}</td>
                    <td>${S.isBidan() ? S.formatRupiah(sh.byMethod.Transfer || 0) : 'Terbatas'}</td>
                    <td>${(sh.byMethod.Lainnya || 0) ? S.formatRupiah(sh.byMethod.Lainnya) + (sh.unknownMethods ? `<br/><span class="text-muted">${escapeHtml(sh.unknownMethods)}</span>` : '') : '-'}</td>
                    <td><strong>${S.isBidan() ? S.formatRupiah(sh.total) : 'Terbatas'}</strong></td>
                    <td>${escapeHtml(sh.note || '-')}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        `}
      </div>

      <div class="card">
        <div class="card-header">
          <h2 class="card-title">Booking Masuk dari Halaman Publik (${pendingBookings.length} menunggu)</h2>
        </div>
        ${(st.bookings || []).length === 0 ? '<p class="text-muted">Belum ada permintaan booking online.</p>' : `
          <div class="table-wrap">
            <table>
              <thead><tr><th>Tanggal &amp; Jam</th><th>Pasien &amp; No. HP</th><th>Layanan</th><th>Catatan</th><th>Status</th><th>Aksi</th></tr></thead>
              <tbody>
                ${st.bookings.slice(0, 30).map((b) => `<tr>
                  <td><strong>${S.formatDateID(b.date)}</strong><br/><span class="badge badge-info">${escapeHtml(b.time || 'Jam diatur bidan')}</span></td>
                  <td><strong>${escapeHtml(b.name)}</strong><br/><span class="text-muted">${escapeHtml(b.phone)}</span></td>
                  <td>${escapeHtml(b.serviceName || 'Belum ditentukan bidan')}</td>
                  <td>${escapeHtml(b.note || '-')}</td>
                  <td>
                    <span class="badge ${b.status === 'dikonfirmasi' ? 'badge-success' : (b.status === 'ditolak' ? 'badge-danger' : 'badge-warning')}">
                      ${escapeHtml(b.status)}
                    </span>
                  </td>
                  <td class="flex gap-8 flex-wrap">
                    ${b.status === 'menunggu' ? `
                      <button type="button" class="btn btn-sm btn-primary" data-tpmb-act="confirmBooking" data-tpmb-a1="${escapeHtml(b.id)}">${I('centang')} Konfirmasi</button>
                      <button type="button" class="btn btn-sm btn-danger" data-tpmb-act="rejectBooking" data-tpmb-a1="${escapeHtml(b.id)}">${I('silang')} Tolak</button>
                    ` : '<span class="text-muted">-</span>'}
                  </td>
                </tr>`).join('')}
              </tbody>
            </table>
          </div>
        `}
      </div>
    `;

    const toggleSpeechBtn = document.getElementById('btn-toggle-speech');
    if (toggleSpeechBtn) {
      toggleSpeechBtn.addEventListener('click', () => {
        if (!st.queueDisplay) st.queueDisplay = { currentCall: null, history: [], speechEnabled: true };
        st.queueDisplay.speechEnabled = st.queueDisplay.speechEnabled === false;
        S.saveState();
        renderCurrent();
      });
    }

    const invTypeEl = document.getElementById('inv-item-type');
    const invWrapTariff = document.getElementById('inv-wrap-tariff');
    const invWrapDrug = document.getElementById('inv-wrap-drug');
    const syncInvType = () => {
      const isDrug = invTypeEl.value === 'obat';
      invWrapTariff.classList.toggle('hidden', isDrug);
      invWrapDrug.classList.toggle('hidden', !isDrug);
    };
    if (invTypeEl) { invTypeEl.addEventListener('change', () => { syncInvType(); document.getElementById('inv-price').value = ''; }); syncInvType(); }
    document.getElementById('inv-tariff').addEventListener('change', (e) => {
      const opt = e.target.selectedOptions[0];
      document.getElementById('inv-price').value = opt && opt.dataset.price ? opt.dataset.price : '';
    });
    setupDrugSearch(document.getElementById('inv-drug-name'), document.getElementById('inv-drug-dropdown'), (item) => {
      document.getElementById('inv-price').value = item.price || 0;
    });
    const qaKasirBtn = document.getElementById('btn-quick-add-drug-kasir');
    if (qaKasirBtn) {
      qaKasirBtn.addEventListener('click', () => {
        openQuickAddDrugModal(document.getElementById('inv-drug-name').value.trim(), (entry) => {
          document.getElementById('inv-drug-name').value = entry.name;
          document.getElementById('inv-price').value = entry.defaultPrice || 0;
        });
      });
    }

    document.getElementById('form-manual-inv').addEventListener('submit', (e) => {
      e.preventDefault();
      const patientId = document.getElementById('inv-pat').value;
      const isDrug = invTypeEl && invTypeEl.value === 'obat';
      const qty = Number(document.getElementById('inv-qty').value);
      const price = Number(document.getElementById('inv-price').value);
      const invalidInv = S.validateQtyPrice({ qty, price, qtyLabel: 'Jumlah (qty)', priceLabel: 'Harga satuan' });
      if (invalidInv) { S.showToast(invalidInv, 'danger'); return; }
      let itemName = '';
      if (isDrug) {
        itemName = document.getElementById('inv-drug-name').value.trim();
        if (!itemName) { S.showToast('Pilih obat dari Katalog Obat terlebih dahulu (ketik lalu pilih dari daftar).', 'danger'); return; }
        if (!S.findDrugByName(itemName) && !st.pharmacyBatches.some((b) => b.name.toLowerCase() === itemName.toLowerCase())) {
          S.showToast('Obat itu belum ada di katalog/stok. Pakai tombol "+ Tambah obat baru ke katalog" dulu.', 'danger'); return;
        }
        itemName = `Obat: ${itemName}`;
      } else {
        const tSel = document.getElementById('inv-tariff');
        const opt = tSel.selectedOptions[0];
        if (!opt || !opt.value) { S.showToast('Pilih layanan dari Data Induk terlebih dahulu.', 'danger'); return; }
        itemName = opt.dataset.name;
      }
      const inv = S.addInvoiceFromClinical({
        patientId,
        date: S.todayISO(),
        sourceLabel: 'Kasir Manual',
        items: [{ name: itemName, qty, price }]
      });
      if (inv) S.addAuditLog('Kasir', 'Buat Tagihan', `${inv.invoiceNo}: ${itemName} x${qty} (${S.formatRupiah(price * qty)})`);
      S.showToast('Tagihan dibuat dari Data Induk.', 'success');
      renderCurrent();
    });
  });

  async function payInvoice(id, method) {
    const st = S.getState();
    const inv = st.invoices.find((x) => x.id === id);
    if (!inv) return;
    if (inv.locked || inv.shiftId) {
      S.showToast(`Tagihan ${inv.invoiceNo} sudah terkunci di shift yang ditutup. Pembayarannya tidak bisa diubah; Bidan bisa memakai jalur Koreksi bila memang salah catat.`, 'danger');
      return;
    }
    if (inv.status === 'lunas') {
      S.showToast(`Tagihan ${inv.invoiceNo} sudah lunas (${inv.method || '-'}), jadi tidak ditandai lunas dua kali.`, 'danger');
      return;
    }
    if (!['Tunai', 'QRIS', 'Transfer'].includes(method)) {
      S.showToast(`Metode pembayaran "${method}" tidak dikenal. Pakai Tunai, QRIS, atau Transfer supaya rekap tutup kasirnya benar.`, 'danger');
      return;
    }
    // Tunai dan Transfer kemarin sekali ketuk langsung lunas. QRIS
    // tidak ditanya dua kali karena tombolnya ada di dalam dialog QRIS
    // yang memang sudah jadi langkah konfirmasinya.
    if (method !== 'QRIS') {
      const pat = S.getPatient(inv.patientId);
      if (!(await confirmAction({
        title: `Tandai lunas via ${method}?`,
        message: `Tagihan ${inv.invoiceNo}${pat ? ' atas nama ' + pat.name : ''} sebesar ${S.formatRupiah(inv.total)} akan ditandai lunas (${method}). Sesudah lunas tagihannya tidak bisa diedit biasa; perbaikan hanya lewat Koreksi khusus Bidan dengan alasan tercatat.`,
        confirmLabel: `Ya, Lunas ${method}`,
        danger: false
      }))) return;
    }
    inv.status = 'lunas';
    inv.method = method;
    inv.paidAmount = inv.total;
    inv.paidAt = new Date().toISOString();
    S.addAuditLog('Kasir', 'Bayar', `${inv.invoiceNo} lunas via ${method} (${S.formatRupiah(inv.total)})`);
    S.saveState();
    S.showToast(`Tagihan ${inv.invoiceNo} lunas (${method}).`, 'success');
    closeModal();
    renderCurrent();
  }

  function payWithQrisModal(id) {
    const st = S.getState();
    const inv = st.invoices.find((x) => x.id === id);
    if (!inv) return;
    if (inv.status === 'lunas' || inv.locked) {
      S.showToast(`Tagihan ${inv.invoiceNo} sudah ${inv.locked ? 'terkunci' : 'lunas'}, QRIS baru tidak diterbitkan untuknya.`, 'danger');
      return;
    }
    const staticQris = (st.settings.qrisStatic || '').trim();
    let qrHtml = '';
    if (!staticQris) {
      qrHtml = `
        <div class="alert alert-warning">
          String QRIS Statis praktik belum diisi di <strong>Pengaturan</strong>. Anda tetap bisa mengonfirmasi pembayaran QRIS manual di bawah ini, atau isi QRIS Statis di Pengaturan agar QR dinamis otomatis muncul.
        </div>
      `;
    } else {
      try {
        const dynPayload = window.TPMB_QR.convertStaticQrisToDynamic(staticQris, inv.total);
        const svg = window.TPMB_QR.toSvg(dynPayload, 220);
        qrHtml = `
          <div class="text-center">
            <div class="qr-box">
              ${svg}
            </div>
            <p class="mt-8"><strong>Scan QRIS Dinamis. Nominal: ${S.formatRupiah(inv.total)}</strong></p>
            <div class="form-group" style="text-align:left;">
              <label for="qris-payload">Payload QRIS Dinamis (TLV + CRC16)</label>
              <textarea id="qris-payload" rows="2" readonly class="mono-small input-readonly">${escapeHtml(dynPayload)}</textarea>
            </div>
          </div>
        `;
      } catch (err) {
        qrHtml = `<div class="alert alert-danger">Gagal membentuk QRIS dinamis: ${escapeHtml(err.message)}</div>`;
      }
    }

    openModal(`Pembayaran QRIS: ${inv.invoiceNo}`, `
      ${qrHtml}
      <div class="flex gap-8 mt-12 u-actions-end">
        <button class="btn btn-secondary" data-tpmb-act="closeModal">Batal</button>
        <button class="btn btn-primary" data-tpmb-act="payInvoice" data-tpmb-a1="${escapeHtml(inv.id)}" data-tpmb-a2="QRIS">${I('centang-lingkaran')} Konfirmasi Pembayaran QRIS Lunas</button>
      </div>
    `);
  }

  function editInvoiceModal(id) {
    const st = S.getState();
    const inv = st.invoices.find((x) => x.id === id);
    if (!inv) return;
    // Tagihan lunas atau terkunci tidak punya jalur edit biasa lagi
    // (20 Des 2026). Satu-satunya jalan adalah koreksi khusus Bidan
    // dengan alasan tertulis; nilai sebelum dan sesudahnya masuk ke
    // catatan tagihan dan audit, dan server menolak perubahan tagihan
    // lunas yang datang tanpa catatan koreksi baru.
    const isCorrection = inv.status === 'lunas' || Boolean(inv.locked);
    if (isCorrection && !guardBidanAction('mengoreksi tagihan lunas')) return;
    const draftItems = inv.items.map((it) => ({ ...it }));

    const renderEditBody = () => {
      const total = draftItems.reduce((s, it) => s + Number(it.price || 0) * Number(it.qty || 1), 0);
      openModal(`${isCorrection ? 'Koreksi Tagihan Lunas' : 'Edit Tagihan'}: ${inv.invoiceNo}`, `
        <div id="edit-inv-wrap">
          ${isCorrection ? `<div class="alert alert-warning mb-12"><strong>Ini koreksi, bukan edit biasa.</strong> Tagihan ini sudah ${inv.locked ? 'terkunci di shift yang ditutup' : 'lunas'} (${escapeHtml(inv.method || '-')}, ${S.formatRupiah(inv.total)}). Alasan koreksinya wajib ditulis dan nilai lama-barunya tercatat permanen di audit.${(inv.corrections || []).length ? `<br/>Koreksi sebelumnya: ${inv.corrections.map((c) => escapeHtml(c.reason)).join(' | ')}` : ''}</div>` : ''}
          <div class="table-wrap mb-12">
            <table>
              <thead><tr><th>Item</th><th>Qty</th><th>Harga Satuan</th><th>Subtotal</th><th></th></tr></thead>
              <tbody>
                ${draftItems.map((it, idx) => `
                  <tr>
                    <td><input type="text" class="ei-name" aria-label="Nama item tagihan ${idx + 1}" data-idx="${idx}" value="${escapeHtml(it.name)}" /></td>
                    <td><input type="number" min="1" class="ei-qty input-qty" aria-label="Jumlah item tagihan ${idx + 1}" data-idx="${idx}" value="${escapeHtml(it.qty || 1)}" /></td>
                    <td><input type="number" min="0" class="ei-price input-price" aria-label="Harga item tagihan ${idx + 1}" data-idx="${idx}" value="${escapeHtml(it.price || 0)}" /></td>
                    <td>${S.formatRupiah((it.price || 0) * (it.qty || 1))}</td>
                    <td><button type="button" class="btn btn-sm btn-danger ei-rm" data-idx="${idx}" aria-label="Hapus item tagihan ini">${I('silang')}</button></td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
          <div class="flex gap-8 mb-12 flex-wrap">
            <select class="u-flex-1" id="ei-add-tariff" aria-label="Tambah item layanan dari Data Induk">
              <option value="">-- Tambah layanan dari Data Induk --</option>
              ${st.settings.tariffs.map((t) => `<option value="${escapeHtml(t.name)}" data-price="${escapeHtml(t.price)}">${escapeHtml(t.name)} (${S.formatRupiah(t.price)})</option>`).join('')}
            </select>
            <button type="button" class="btn btn-secondary" id="ei-btn-add">+ Tambah Layanan</button>
          </div>
          <div class="flex gap-8 mb-12 flex-wrap">
            <select class="u-flex-1" id="ei-add-drug" aria-label="Tambah item obat dari Katalog Obat">
              <option value="">-- Tambah obat dari Katalog Obat --</option>
              ${S.getDrugPickerList('').map((d) => `<option value="${escapeHtml(d.name)}" data-price="${escapeHtml(d.price)}">Obat: ${escapeHtml(d.name)} (${S.formatRupiah(d.price)})</option>`).join('')}
            </select>
            <button type="button" class="btn btn-secondary" id="ei-btn-add-drug">+ Tambah Obat</button>
          </div>
          <div class="grid-2 mb-12">
            <div class="form-group">
              <label for="ei-status">Status Pembayaran</label>
              <select id="ei-status">
                <option value="belum_lunas" ${inv.status === 'belum_lunas' ? 'selected' : ''}>Belum Lunas</option>
                <option value="lunas" ${inv.status === 'lunas' ? 'selected' : ''}>Lunas</option>
              </select>
            </div>
            <div class="form-group">
              <label for="ei-method">Metode Pembayaran</label>
              <select id="ei-method">
                <option value="">-- Belum dipilih --</option>
                <option value="Tunai" ${inv.method === 'Tunai' ? 'selected' : ''}>Tunai</option>
                <option value="QRIS" ${inv.method === 'QRIS' ? 'selected' : ''}>QRIS</option>
                <option value="Transfer" ${inv.method === 'Transfer' ? 'selected' : ''}>Transfer</option>
              </select>
            </div>
          </div>
          ${isCorrection ? `
            <div class="form-group">
              <label for="ei-reason">Alasan koreksi (wajib, tercatat di audit)</label>
              <textarea id="ei-reason" rows="2" maxlength="500" placeholder="Misal: salah pilih tarif, seharusnya ANC bukan USG; pasien sudah dikabari…"></textarea>
            </div>` : ''}
          <div class="flex justify-between items-center">
            <strong>Total Baru: <span id="ei-total">${S.formatRupiah(total)}</span></strong>
            <div class="flex gap-8">
              <button type="button" class="btn btn-secondary" data-tpmb-act="closeModal">Batal</button>
              <button type="button" class="btn btn-primary" id="ei-save">${isCorrection ? 'Simpan Koreksi' : 'Simpan Perubahan'}</button>
            </div>
          </div>
        </div>
      `);

      const syncTotal = () => {
        const t = draftItems.reduce((s, it) => s + Number(it.price || 0) * Number(it.qty || 1), 0);
        const totEl = document.getElementById('ei-total');
        if (totEl) totEl.textContent = S.formatRupiah(t);
      };
      document.querySelectorAll('.ei-name').forEach((el) => el.addEventListener('input', (e) => { draftItems[e.target.dataset.idx].name = e.target.value; }));
      document.querySelectorAll('.ei-qty').forEach((el) => el.addEventListener('input', (e) => { draftItems[e.target.dataset.idx].qty = Number(e.target.value || 1); syncTotal(); }));
      document.querySelectorAll('.ei-price').forEach((el) => el.addEventListener('input', (e) => { draftItems[e.target.dataset.idx].price = Number(e.target.value || 0); syncTotal(); }));
      document.querySelectorAll('.ei-rm').forEach((el) => el.addEventListener('click', (e) => { draftItems.splice(Number(e.currentTarget.dataset.idx), 1); renderEditBody(); }));

      document.getElementById('ei-btn-add').addEventListener('click', () => {
        const sel = document.getElementById('ei-add-tariff');
        const opt = sel.selectedOptions[0];
        if (!opt || !opt.value) { S.showToast('Pilih layanan dari Data Induk dulu.', 'danger'); return; }
        draftItems.push({
          name: opt.value,
          qty: 1,
          price: opt.dataset.price ? Number(opt.dataset.price) : 0
        });
        renderEditBody();
      });
      const eiDrugBtn = document.getElementById('ei-btn-add-drug');
      if (eiDrugBtn) {
        eiDrugBtn.addEventListener('click', () => {
          const sel = document.getElementById('ei-add-drug');
          const opt = sel.selectedOptions[0];
          if (!opt || !opt.value) { S.showToast('Pilih obat dari Katalog Obat dulu.', 'danger'); return; }
          draftItems.push({
            name: `Obat: ${opt.value}`,
            qty: 1,
            price: opt.dataset.price ? Number(opt.dataset.price) : 0
          });
          renderEditBody();
        });
      }

      document.getElementById('ei-save').addEventListener('click', () => {
        const items = draftItems.filter((it) => String(it.name || '').trim());
        if (!items.length) { S.showToast('Tagihan harus punya minimal satu item.', 'danger'); return; }
        for (const it of items) {
          const bad = S.validateQtyPrice({ qty: Number(it.qty), price: Number(it.price), qtyLabel: `Jumlah "${it.name}"`, priceLabel: `Harga "${it.name}"` });
          if (bad) { S.showToast(bad, 'danger'); return; }
        }
        const reason = isCorrection ? document.getElementById('ei-reason').value.trim() : '';
        if (isCorrection && reason.length < 4) {
          S.showToast('Alasan koreksi wajib ditulis dulu. Tagihan lunas tidak berubah tanpa jejak.', 'danger');
          document.getElementById('ei-reason').focus();
          return;
        }
        const before = { total: inv.total, status: inv.status, method: inv.method || '', items: JSON.parse(JSON.stringify(inv.items)) };
        inv.items = items;
        inv.total = inv.items.reduce((s, it) => s + Number(it.price || 0) * Number(it.qty || 1), 0);
        inv.status = document.getElementById('ei-status').value;
        inv.method = document.getElementById('ei-method').value || (inv.status === 'lunas' ? 'Tunai' : '');
        inv.paidAmount = inv.status === 'lunas' ? inv.total : 0;
        if (isCorrection) {
          inv.corrections = Array.isArray(inv.corrections) ? inv.corrections : [];
          inv.corrections.push({
            at: new Date().toISOString(), reason,
            before: { total: before.total, status: before.status, method: before.method },
            after: { total: inv.total, status: inv.status, method: inv.method }
          });
          S.addAuditLog('Kasir', 'Koreksi Tagihan Lunas', `${inv.invoiceNo}: ${S.formatRupiah(before.total)} (${before.status}/${before.method || '-'}) menjadi ${S.formatRupiah(inv.total)} (${inv.status}/${inv.method || '-'}). Alasan: ${reason}`);
        } else {
          S.addAuditLog('Kasir', 'Edit Tagihan', `${inv.invoiceNo}: total ${S.formatRupiah(inv.total)}, status ${inv.status}`);
        }
        S.saveState();
        S.showToast(isCorrection ? `Koreksi ${inv.invoiceNo} tersimpan dengan alasannya.` : 'Perubahan tagihan disimpan.', 'success');
        closeModal();
        renderCurrent();
      });
    };
    renderEditBody();
  }

  function previewReceipt(id) {
    const st = S.getState();
    const inv = st.invoices.find((x) => x.id === id);
    if (!inv) return;
    const p = S.getPatient(inv.patientId);
    const set = st.settings;
    const itemsSummary = inv.items.map((it) => `${it.name} x${escapeHtml(it.qty || 1)}`).join(', ');
    const waMsg = p ? `Halo ${p.name}, kuitansi pembayaran ${inv.invoiceNo} tgl ${S.formatDateID(inv.date)} di ${set.practiceName} (${itemsSummary}) sebesar ${S.formatRupiah(inv.total)} (${inv.method || 'Lunas'}). Terima kasih.` : '';

    const rcpAddr = formatPracticeAddress(set.address);
    const buildThermalHtml = (widthMm) => `
      <div class="receipt-thermal w-${widthMm}">
        ${set.logoDataUrl ? `<div style="text-align:center; margin-bottom:4px;"><img src="${escapeHtml(set.logoDataUrl)}" alt="Logo praktik" style="max-height:38px;" /></div>` : ''}
        <div style="text-align:center; font-weight:bold;">${escapeHtml(set.practiceName)}</div>
        <div style="text-align:center; font-size:11px;">${escapeHtml(set.bidanName || '')}${set.sipb ? ' • SIPB: ' + escapeHtml(set.sipb) : ''}</div>
        ${rcpAddr ? `<div style="text-align:center; font-size:11px;">${escapeHtml(rcpAddr)}</div>` : ''}
        <hr style="border:none; border-top:1px dashed #333; margin:6px 0;"/>
        <div>No: ${escapeHtml(inv.invoiceNo)}</div>
        <div>Tgl: ${S.formatDateID(inv.date)}</div>
        <div>Pasien: ${p ? escapeHtml(p.name) : '-'}</div>
        <hr style="border:none; border-top:1px dashed #333; margin:6px 0;"/>
        ${inv.items.map((it) => `<div style="display:flex; justify-content:space-between; gap:6px;"><span>${escapeHtml(it.name)} x${escapeHtml(it.qty || 1)}</span><span>${S.formatRupiah((it.price || 0) * (it.qty || 1))}</span></div>`).join('')}
        <hr style="border:none; border-top:1px dashed #333; margin:6px 0;"/>
        <div style="display:flex; justify-content:space-between; font-weight:bold;"><span>TOTAL (${escapeHtml(inv.method || '-')})</span><span>${S.formatRupiah(inv.total)}</span></div>
        <div style="text-align:center; margin-top:10px; font-size:11px;">Terima kasih atas kunjungan Anda</div>
      </div>
    `;

    openModal(`Struk Pembayaran: ${inv.invoiceNo}`, `
      <div class="flex gap-8 items-center mb-12">
        <label class="u-strong" for="rcp-width">Lebar Kertas Termal:</label>
        <select class="u-auto" id="rcp-width">
          <option value="58">58mm (Struk Mini)</option>
          <option value="80" selected>80mm (Standar)</option>
        </select>
        <button type="button" class="btn btn-primary" id="rcp-print">${I('cetak')} Cetak Struk Termal</button>
        ${p && p.phone ? `<a class="btn btn-wa" target="_blank" rel="noopener noreferrer" href="${S.buildWaLink(p.phone, waMsg)}">${I('chat')} Kirim WA</a>` : ''}
      </div>
      <div class="receipt-wrap" id="rcp-preview-wrap">
        ${buildThermalHtml('80')}
      </div>
    `);

    const wSel = document.getElementById('rcp-width');
    wSel.addEventListener('change', () => {
      document.getElementById('rcp-preview-wrap').innerHTML = buildThermalHtml(wSel.value);
    });
    document.getElementById('rcp-print').addEventListener('click', () => {
      document.getElementById('print-area').innerHTML = buildThermalHtml(wSel.value);
      S.printWithToast(`struk ${inv.invoiceNo}`);
    });
  }

  function openShiftClosingModal() {
    if (!guardBidanAction('membuka Tutup Kasir / Shift Closing')) return;
    const st = S.getState();
    const openPaid = st.invoices.filter((inv) => inv.status === 'lunas' && !inv.shiftId);
    if (openPaid.length === 0) {
      S.showToast('Tidak ada transaksi lunas baru untuk ditutup pada shift ini.');
      return;
    }
    // Metode yang tidak dikenal (data lama atau cadangan) tidak lagi
    // hilang dari rekap: dulu uangnya masuk total tetapi tidak muncul
    // di kolom mana pun, jadi tunai di laci tidak pernah cocok.
    const byMethod = { Tunai: 0, QRIS: 0, Transfer: 0, Lainnya: 0 };
    const unknown = new Set();
    let total = 0;
    openPaid.forEach((inv) => {
      const amt = Number(inv.paidAmount || inv.total || 0);
      const m = (inv.method || '').trim();
      if (['Tunai', 'QRIS', 'Transfer'].includes(m)) byMethod[m] += amt;
      else { byMethod.Lainnya += amt; unknown.add(m || 'Tanpa metode'); }
      total += amt;
    });
    const unknownMethods = Array.from(unknown).join(', ');

    openModal('Tutup Kasir / Shift Closing', `
      <p>Rekap transaksi lunas yang belum dikunci (${openPaid.length} transaksi):</p>
      <table class="mb-12">
        <tbody>
          <tr><td>Tunai</td><td><strong>${S.formatRupiah(byMethod.Tunai)}</strong></td></tr>
          <tr><td>QRIS</td><td><strong>${S.formatRupiah(byMethod.QRIS)}</strong></td></tr>
          <tr><td>Transfer</td><td><strong>${S.formatRupiah(byMethod.Transfer)}</strong></td></tr>
          ${byMethod.Lainnya ? `<tr><td>Lainnya <span class="text-muted">(${escapeHtml(unknownMethods)})</span></td><td><strong>${S.formatRupiah(byMethod.Lainnya)}</strong></td></tr>` : ''}
          <tr><td><strong>TOTAL SHIFT</strong></td><td><strong>${S.formatRupiah(total)}</strong></td></tr>
        </tbody>
      </table>
      <div class="form-group">
        <label for="sh-cashier">Nama Petugas / Kasir</label>
        <input type="text" id="sh-cashier" value="${escapeHtml(st.settings.assistantName || st.settings.bidanName || 'Bidan / Admin')}" />
      </div>
      <div class="form-group">
        <label for="sh-note">Catatan Shift</label>
        <input type="text" id="sh-note" placeholder="Misal: Shift Pagi selesai, uang tunai sesuai." />
      </div>
      <div class="flex gap-8 u-actions-end">
        <button class="btn btn-secondary" data-tpmb-act="closeModal">Batal</button>
        <button class="btn btn-primary" id="btn-confirm-shift">${I('kunci')} Konfirmasi Tutup Shift &amp; Kunci Transaksi</button>
      </div>
    `);

    document.getElementById('btn-confirm-shift').addEventListener('click', () => {
      const shift = {
        id: S.uid('shf'),
        date: S.todayISO(),
        time: S.nowTime(),
        cashierName: document.getElementById('sh-cashier').value.trim(),
        note: document.getElementById('sh-note').value.trim(),
        txCount: openPaid.length,
        byMethod,
        unknownMethods,
        total
      };
      st.shiftClosings.unshift(shift);
      openPaid.forEach((inv) => {
        inv.shiftId = shift.id;
        inv.locked = true;
      });
      S.addAuditLog('Kasir', 'Tutup Shift', `${openPaid.length} transaksi dikunci, total ${S.formatRupiah(total)}`);
      S.saveState();
      S.showToast('Shift kasir berhasil ditutup & transaksi dikunci.', 'success');
      closeModal();
      renderCurrent();
    });
  }

  // ==================== 6. PENGATURAN ====================
  registerModule('pengaturan', (el) => {
    if (!guardBidanAction('mengubah Pengaturan')) {
      el.innerHTML = '<div class="alert alert-danger">Akses ditolak: Pengaturan hanya dapat dibuka oleh Bidan Pemilik.</div>';
      return;
    }
    const st = S.getState();
    const set = st.settings;
    if (!Array.isArray(set.drugCatalog)) set.drugCatalog = S.getDrugCatalog();
    if (!Array.isArray(set.vaccines) || !set.vaccines.length) set.vaccines = S.getVaccines();
    const editingTariff = editingTariffId ? set.tariffs.find((x) => x.id === editingTariffId) : null;
    const editingDrug = editingDrugId ? (set.drugCatalog || []).find((x) => x.id === editingDrugId) : null;
    const editingVaccine = editingVaccineId ? S.getVaccines().find((x) => x.id === editingVaccineId) : null;
    const drugForms = (R.DRUG_FORMS || ['tablet', 'kapsul', 'sirup', 'vial', 'ampul', 'strip', 'set', 'pcs']);
    const qrisCheck = set.qrisStatic && window.TPMB_QR ? window.TPMB_QR.parseQris(set.qrisStatic) : null;

    el.innerHTML = `
      <div class="card">
        <div class="card-header">
          <h2 class="card-title">Identitas Praktik &amp; Bidan (Kop Surat Resmi)</h2>
        </div>
        <form id="form-settings">
          <div class="grid-3">
            <div class="form-group">
              <label for="s-pname">Nama Praktik (TPMB) *</label>
              <input type="text" id="s-pname" required value="${escapeHtml(set.practiceName)}" />
            </div>
            <div class="form-group">
              <label for="s-bname">Nama Bidan Penanggung Jawab *</label>
              <input type="text" id="s-bname" required value="${escapeHtml(set.bidanName)}" placeholder="Misal: Bdn. Siti Aminah, S.Tr.Keb" />
            </div>
            <div class="form-group">
              <label for="s-sipb">Nomor SIPB *</label>
              <input type="text" id="s-sipb" value="${escapeHtml(set.sipb)}" placeholder="Nomor SIPB aktif" />
            </div>
            <div class="form-group">
              <label for="s-str">Nomor STR</label>
              <input type="text" id="s-str" value="${escapeHtml(set.str)}" />
            </div>
            <div class="form-group">
              <label for="s-asst">Nama Asisten / Admin</label>
              <input type="text" id="s-asst" value="${escapeHtml(set.assistantName)}" />
            </div>
            <div class="form-group">
              <label for="s-phone">No. Telepon / WhatsApp Praktik</label>
              <input type="tel" id="s-phone" value="${escapeHtml(set.phone)}" />
            </div>
            <div class="form-group">
              <label for="s-city">Kota / Kabupaten</label>
              <input type="text" id="s-city" value="${escapeHtml(set.city)}" />
            </div>
            <div class="form-group">
              <label for="s-sched">Jadwal Operasional</label>
              <input type="text" id="s-sched" value="${escapeHtml(set.schedule)}" />
            </div>
            <div class="form-group">
              <label for="s-letter-format">Format Nomor Surat</label>
              <input type="text" id="s-letter-format" value="${escapeHtml(set.letterNumberFormat || 'SK/{tahun}/{bulan}/{urut}')}" placeholder="SK/{tahun}/{bulan}/{urut}" />
              <p class="text-muted mt-8">Penanda: {tahun} {bulan} {bulan-romawi} {urut} {jenis}. Contoh hasil: <strong id="s-letter-preview"></strong></p>
            </div>
          </div>
          <div class="form-group">
            <label for="s-addr">Alamat Lengkap Praktik</label>
            <input type="text" id="s-addr" value="${escapeHtml(set.address)}" />
          </div>
          <div class="form-group">
            <label for="s-qris">String QRIS Statis Praktik (Untuk QRIS Dinamis Otomatis di Kasir)</label>
            <textarea id="s-qris" rows="2" placeholder="Tempel string QRIS statis merchant Anda (dimulai 000201...)">${escapeHtml(set.qrisStatic || '')}</textarea>
            ${qrisCheck ? (qrisCheck.ok
              ? `<p class="text-muted mt-8">${I('centang-lingkaran')} QRIS tersimpan milik <strong>${escapeHtml(qrisCheck.merchant)}</strong>${qrisCheck.city ? ' · ' + escapeHtml(qrisCheck.city) : ''}. Kode pemeriksanya (CRC) cocok.</p>`
              : `<p class="alert alert-danger mt-8">QRIS yang tersimpan tidak lolos pemeriksaan: ${escapeHtml(qrisCheck.error)} Kasir tidak akan bisa membuat QR dinamis darinya.</p>`)
              : '<p class="text-muted mt-8">Saat disimpan, string ini diperiksa kode CRC-nya dan nama merchant-nya ditampilkan untuk Anda konfirmasi dulu.</p>'}
          </div>
          <button type="submit" class="btn btn-primary">Simpan Identitas Praktik</button>
        </form>
      </div>

      <div class="card">
        <div class="card-header">
          <h2 class="card-title">Identitas Visual (Logo, TTD Bidan, Stempel SIPB)</h2>
        </div>
        <div class="grid-3">
          <div class="form-group">
            <label for="up-logo">Logo Praktik (Tampil di Kop &amp; Struk)</label>
            <input type="file" id="up-logo" accept="image/*" />
            ${set.logoDataUrl ? `<div class="mt-8"><img class="preview-img" src="${escapeHtml(set.logoDataUrl)}" alt="Logo praktik" /><br/><button type="button" class="btn btn-sm btn-danger mt-8" id="rm-logo">Hapus Logo</button></div>` : '<p class="text-muted">Belum ada logo.</p>'}
          </div>
          <div class="form-group">
            <label for="up-ttd">Tanda Tangan (TTD) Bidan</label>
            <input type="file" id="up-ttd" accept="image/*" />
            ${set.ttdDataUrl ? `<div class="mt-8"><img class="preview-img" src="${escapeHtml(set.ttdDataUrl)}" alt="Tanda tangan bidan" /><br/><button type="button" class="btn btn-sm btn-danger mt-8" id="rm-ttd">Hapus TTD</button></div>` : '<p class="text-muted">Belum ada TTD.</p>'}
          </div>
          <div class="form-group">
            <label for="up-stamp">Stempel SIPB Praktik</label>
            <input type="file" id="up-stamp" accept="image/*" />
            ${set.stampDataUrl ? `<div class="mt-8"><img class="preview-img" src="${escapeHtml(set.stampDataUrl)}" alt="Stempel praktik" /><br/><button type="button" class="btn btn-sm btn-danger mt-8" id="rm-stamp">Hapus Stempel</button></div>` : '<p class="text-muted">Belum ada stempel.</p>'}
          </div>
        </div>
      </div>

      <div class="card" id="data-induk">
        <div class="card-header">
          <h2 class="card-title">${I('arsip')} Data Induk (Master Data)</h2>
          <span class="badge badge-info">Sumber semua dropdown layanan &amp; obat</span>
        </div>
        <p class="text-muted mb-12">Semua pilihan layanan, obat, dan vaksin di Antrean, Booking, Farmasi, E-Resep, Kasir, dan Imunisasi mengambil dari daftar di sini, bukan ketik bebas, supaya tidak ada salah tulis nama atau tarif. Ubah di sini, perubahan langsung tampil di semua menu tersebut.</p>

        <h3 class="section-head">A. Layanan &amp; Tarif</h3>
        <form id="form-add-tariff" class="grid-4 mb-12">
          <div class="form-group">
            <label for="t-name">Nama Layanan</label>
            <input type="text" id="t-name" required placeholder="Nama tindakan" value="${editingTariff ? escapeHtml(editingTariff.name) : ''}" />
          </div>
          <div class="form-group">
            <label for="t-cat">Kategori</label>
            <select id="t-cat">
              ${['ANC','Persalinan','Nifas','KB','Imunisasi','Lab','USG','Skrining','Wellness / Home Care','Umum'].map((c) => `<option value="${c}" ${editingTariff && editingTariff.category === c ? 'selected' : ''}>${c}</option>`).join('')}
            </select>
          </div>
          <div class="form-group">
            <label for="t-price">Tarif (Rp)</label>
            <input type="number" id="t-price" required min="0" placeholder="-" value="${editingTariff ? (Number(editingTariff.price) || 0) : ''}" />
          </div>
          <div class="form-group u-form-foot">
            <button type="submit" class="btn ${editingTariff ? 'btn-primary' : 'btn-secondary'} u-flex-1">${editingTariff ? 'Simpan Perubahan Tarif' : '+ Tambah Tarif'}</button>
            ${editingTariff ? '<button type="button" class="btn btn-secondary" data-tpmb-act="cancelEditTariff">Batal</button>' : ''}
          </div>
        </form>
        <div class="table-wrap mb-12">
          <table>
            <thead><tr><th>Layanan</th><th>Kategori</th><th>Tarif</th><th>Aksi</th></tr></thead>
            <tbody>
              ${set.tariffs.map((t) => `<tr>
                <td>${escapeHtml(t.name)}</td>
                <td><span class="badge badge-muted">${escapeHtml(t.category)}</span></td>
                <td>${S.formatRupiah(t.price)}</td>
                <td class="flex gap-8"><button class="btn btn-sm btn-secondary" data-tpmb-act="editTariff" data-tpmb-a1="${escapeHtml(t.id)}">${I('ubah')} Ubah</button><button class="btn btn-sm btn-danger" data-tpmb-act="deleteTariff" data-tpmb-a1="${escapeHtml(t.id)}">Hapus</button></td>
              </tr>`).join('')}
            </tbody>
          </table>
        </div>

        <h3 class="section-head">B. Katalog Obat</h3>
        <p class="text-muted mb-12">Nama obat, bentuk sediaan/satuan, dan harga jual default. Dipakai di Farmasi (tambah batch), Workstation E-Resep &amp; Resep Luar, dan Kasir.</p>
        <form id="form-add-drug" class="grid-4 mb-12">
          <div class="form-group">
            <label for="dc-name">Nama Obat *</label>
            <input type="text" id="dc-name" required placeholder="Misal: Paracetamol 500 mg" value="${editingDrug ? escapeHtml(editingDrug.name) : ''}" />
          </div>
          <div class="form-group">
            <label for="dc-form">Bentuk Sediaan / Satuan</label>
            <select id="dc-form">
              ${drugForms.map((f) => `<option value="${f}" ${editingDrug && editingDrug.form === f ? 'selected' : ''}>${f}</option>`).join('')}
            </select>
          </div>
          <div class="form-group">
            <label for="dc-cat">Kategori</label>
            <select id="dc-cat">
              ${['Obat','Vitamin/Suplemen','Vaksin','Alkon KB'].map((c) => `<option value="${c}" ${editingDrug && editingDrug.category === c ? 'selected' : ''}>${c}</option>`).join('')}
            </select>
          </div>
          <div class="form-group">
            <label for="dc-price">Harga Jual Default (Rp)</label>
            <input type="number" id="dc-price" required min="0" placeholder="-" value="${editingDrug ? (Number(editingDrug.defaultPrice) || 0) : ''}" />
          </div>
          <div class="form-group u-form-foot">
            <button type="submit" class="btn ${editingDrug ? 'btn-primary' : 'btn-secondary'} u-flex-1">${editingDrug ? 'Simpan Perubahan Obat' : '+ Tambah Obat ke Katalog'}</button>
            ${editingDrug ? '<button type="button" class="btn btn-secondary" data-tpmb-act="cancelEditDrug">Batal</button>' : ''}
          </div>
        </form>
        <div class="table-wrap mb-12">
          <table>
            <thead><tr><th>Nama Obat</th><th>Bentuk / Satuan</th><th>Kategori</th><th>Harga Default</th><th>Aksi</th></tr></thead>
            <tbody>
              ${(set.drugCatalog || []).map((d) => `<tr>
                <td><strong>${escapeHtml(d.name)}</strong></td>
                <td>${escapeHtml(d.form || '-')}</td>
                <td><span class="badge badge-muted">${escapeHtml(d.category || 'Obat')}</span></td>
                <td>${S.formatRupiah(d.defaultPrice)}</td>
                <td class="flex gap-8"><button class="btn btn-sm btn-secondary" data-tpmb-act="editDrug" data-tpmb-a1="${escapeHtml(d.id)}">${I('ubah')} Ubah</button><button class="btn btn-sm btn-danger" data-tpmb-act="deleteDrug" data-tpmb-a1="${escapeHtml(d.id)}">Hapus</button></td>
              </tr>`).join('')}
            </tbody>
          </table>
          ${(set.drugCatalog || []).length === 0 ? '<p class="text-muted">Katalog obat masih kosong. Tambah obat pertama di atas.</p>' : ''}
        </div>

        <h3 class="section-head">C. Daftar Vaksin (Imunisasi)</h3>
        <p class="text-muted mb-12">Nama vaksin yang muncul sebagai pilihan di menu Imunisasi &amp; pencatatan KIPI.</p>
        <form id="form-add-vaccine" class="grid-3 mb-12">
          <div class="form-group">
            <label for="vc-name">Nama Vaksin *</label>
            <input type="text" id="vc-name" required placeholder="Misal: DPT-HB-Hib 1" value="${editingVaccine ? escapeHtml(editingVaccine.name) : ''}" />
          </div>
          <div class="form-group u-form-foot">
            <button type="submit" class="btn ${editingVaccine ? 'btn-primary' : 'btn-secondary'} u-flex-1">${editingVaccine ? 'Simpan Perubahan Vaksin' : '+ Tambah Vaksin'}</button>
            ${editingVaccine ? '<button type="button" class="btn btn-secondary" data-tpmb-act="cancelEditVaccine">Batal</button>' : ''}
          </div>
        </form>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Nama Vaksin</th><th>Aksi</th></tr></thead>
            <tbody>
              ${S.getVaccines().map((v) => `<tr>
                <td>${escapeHtml(v.name)}</td>
                <td class="flex gap-8"><button class="btn btn-sm btn-secondary" data-tpmb-act="editVaccine" data-tpmb-a1="${escapeHtml(v.id)}">${I('ubah')} Ubah</button><button class="btn btn-sm btn-danger" data-tpmb-act="deleteVaccine" data-tpmb-a1="${escapeHtml(v.id)}">Hapus</button></td>
              </tr>`).join('')}
            </tbody>
          </table>
        </div>
      </div>

      ${window.TPMB_TAHAP4 ? window.TPMB_TAHAP4.renderSecurityAndBackupCards() : ''}

      <div class="card">
        <div class="card-header">
          <h2 class="card-title">Manajemen Data Lokal</h2>
        </div>
        <button class="btn btn-danger" id="btn-reset-all">Hapus Seluruh Data Aplikasi (Reset Kosong)</button>
      </div>
    `;

    const letterFormatEl = document.getElementById('s-letter-format');
    const letterPreviewEl = document.getElementById('s-letter-preview');
    const renderLetterPreview = () => {
      if (letterPreviewEl) letterPreviewEl.textContent =
        S.formatLetterNumber(letterFormatEl.value.trim(), S.todayISO(), 1, 'skl');
    };
    if (letterFormatEl) letterFormatEl.addEventListener('input', renderLetterPreview);
    renderLetterPreview();

    document.getElementById('form-settings').addEventListener('submit', async (e) => {
      e.preventDefault();
      // QRIS diperiksa sebelum apa pun tersimpan (20 Des 2026): string
      // rusak ditolak dengan sebabnya, dan string yang lolos tetap
      // harus diakui bidan nama merchant-nya, karena QR milik orang
      // lain pun CRC-nya bisa sempurna.
      const qrisRaw = document.getElementById('s-qris').value.trim();
      let qrisToSave = '';
      if (qrisRaw) {
        const check = window.TPMB_QR.parseQris(qrisRaw);
        if (!check.ok) {
          S.showToast('QRIS tidak disimpan: ' + check.error, 'danger');
          document.getElementById('s-qris').focus();
          return;
        }
        qrisToSave = check.raw;
        if (qrisToSave !== (set.qrisStatic || '') && !(await confirmAction({
          title: 'Benar QRIS praktik Anda?',
          message: `String ini lolos pemeriksaan struktur dan kode CRC. Nama merchant di dalamnya: "${check.merchant}"${check.city ? `, kota ${check.city}` : ''}${check.postalCode ? ` ${check.postalCode}` : ''}. Semua pembayaran QRIS kasir akan masuk ke merchant itu.${check.hasAmount ? ' Perhatian: string ini sudah membawa nominal tetap, biasanya itu QR dinamis dari satu transaksi, bukan QRIS statis praktik.' : ''} Simpan hanya bila nama itu memang praktik Anda.`,
          confirmLabel: `Ya, Itu ${check.merchant}`,
          danger: false
        }))) return;
      }
      set.practiceName = document.getElementById('s-pname').value.trim();
      set.bidanName = document.getElementById('s-bname').value.trim();
      set.sipb = document.getElementById('s-sipb').value.trim();
      set.str = document.getElementById('s-str').value.trim();
      set.assistantName = document.getElementById('s-asst').value.trim();
      set.phone = document.getElementById('s-phone').value.trim();
      set.city = document.getElementById('s-city').value.trim();
      set.schedule = document.getElementById('s-sched').value.trim();
      const letterFormat = document.getElementById('s-letter-format').value.trim();
      if (letterFormat && !letterFormat.includes('{urut}')) {
        S.showToast('Format nomor surat wajib memuat {urut} supaya nomor tidak dobel.', 'danger');
        document.getElementById('s-letter-format').focus();
        return;
      }
      set.letterNumberFormat = letterFormat || 'SK/{tahun}/{bulan}/{urut}';
      set.address = document.getElementById('s-addr').value.trim();
      set.qrisStatic = qrisToSave;
      S.addAuditLog('Pengaturan', 'Ubah Identitas', `${set.practiceName} (${set.bidanName})`);
      S.saveState();
      syncTopbar();
      S.showToast('Identitas praktik disimpan.', 'success');
    });

    const handleImageUpload = (inputId, targetKey, label) => {
      const inp = document.getElementById(inputId);
      if (!inp) return;
      inp.addEventListener('change', (e) => {
        const file = e.target.files[0];
        if (!file) return;
        if (!/^image\/(png|jpeg|gif|webp)$/.test(file.type)) {
          S.showToast('Berkas harus gambar PNG, JPG, GIF, atau WebP. SVG tidak diterima karena bisa membawa skrip.', 'danger');
          e.target.value = '';
          return;
        }
        if (file.size > 5 * 1024 * 1024) {
          S.showToast('Gambar terlalu besar (maksimal 5 MB).', 'danger');
          e.target.value = '';
          return;
        }
        const reader = new FileReader();
        reader.onload = (ev) => {
          const img = new Image();
          img.onload = () => {
            const maxW = 320;
            const scale = img.width > maxW ? maxW / img.width : 1;
            const canvas = document.createElement('canvas');
            canvas.width = Math.round(img.width * scale);
            canvas.height = Math.round(img.height * scale);
            const ctx = canvas.getContext('2d');
            ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
            const dataUrl = canvas.toDataURL('image/png');
            // Batas yang sama dengan pemeriksaan simpan: gambar
            // hasil kecilkan yang masih terlalu besar ditolak di
            // sini, sebelum apa pun tersimpan.
            if (dataUrl.length > 1500000) {
              S.showToast(`${label} terlalu besar sesudah dikecilkan. Pakai gambar yang lebih sederhana/kecil (maksimal sekitar 1 MB).`, 'danger');
              e.target.value = '';
              return;
            }
            set[targetKey] = dataUrl;
            S.addAuditLog('Pengaturan', 'Unggah Gambar', `${label} diperbarui`);
            S.saveState();
            S.showToast(`${label} berhasil diunggah.`, 'success');
            renderCurrent();
          };
          img.src = ev.target.result;
        };
        reader.readAsDataURL(file);
      });
    };
    handleImageUpload('up-logo', 'logoDataUrl', 'Logo Praktik');
    handleImageUpload('up-ttd', 'ttdDataUrl', 'TTD Bidan');
    handleImageUpload('up-stamp', 'stampDataUrl', 'Stempel SIPB');

    const bindRmImg = (btnId, key, label) => {
      const btn = document.getElementById(btnId);
      if (btn) {
        btn.addEventListener('click', async () => {
          if (!(await confirmAction({
            title: `Hapus ${label}?`,
            message: `${label} akan hilang dari kop surat, struk, dan dokumen cetak berikutnya. Dokumen yang sudah pernah dicetak tidak berubah, dan gambarnya harus diunggah lagi bila nanti dibutuhkan.`,
            confirmLabel: 'Ya, Hapus Gambar'
          }))) return;
          set[key] = '';
          S.addAuditLog('Pengaturan', 'Hapus Gambar', `${label} dihapus`);
          S.saveState();
          S.showToast(`${label} dihapus.`, 'success');
          renderCurrent();
        });
      }
    };
    bindRmImg('rm-logo', 'logoDataUrl', 'Logo Praktik');
    bindRmImg('rm-ttd', 'ttdDataUrl', 'TTD Bidan');
    bindRmImg('rm-stamp', 'stampDataUrl', 'Stempel SIPB');

    document.getElementById('form-add-tariff').addEventListener('submit', (e) => {
      e.preventDefault();
      const name = document.getElementById('t-name').value.trim();
      const price = Number(document.getElementById('t-price').value);
      const cat = document.getElementById('t-cat').value;
      const badTariff = (!document.getElementById('t-price').value.trim() ? 'Tarif wajib diisi.' : '') || S.validateQtyPrice({ price, priceLabel: 'Tarif' });
      if (badTariff) { S.showToast(badTariff, 'danger'); return; }
      if (editingTariffId) {
        const t = set.tariffs.find((x) => x.id === editingTariffId);
        if (t) { t.name = name; t.price = price; t.category = cat; }
        S.addAuditLog('Data Induk', 'Ubah Tarif', `${name} (${S.formatRupiah(price)})`);
        editingTariffId = '';
        S.showToast('Tarif diperbarui. Tarif baru langsung tampil di Antrean, Booking, Workstation & Kasir.', 'success');
      } else {
        set.tariffs.push({ id: S.uid('trf'), name, category: cat, price });
        S.addAuditLog('Data Induk', 'Tambah Tarif', `${name} (${S.formatRupiah(price)})`);
        S.showToast('Tarif ditambahkan ke Data Induk.', 'success');
      }
      S.saveState();
      renderCurrent();
    });

    const drugFormEl = document.getElementById('form-add-drug');
    if (drugFormEl) {
      drugFormEl.addEventListener('submit', (e) => {
        e.preventDefault();
        const name = document.getElementById('dc-name').value.trim();
        const formVal = document.getElementById('dc-form').value;
        const catVal = document.getElementById('dc-cat').value;
        const priceVal = Number(document.getElementById('dc-price').value);
        const badDrug = (!document.getElementById('dc-price').value.trim() ? 'Harga jual default wajib diisi.' : '') || S.validateQtyPrice({ price: priceVal, priceLabel: 'Harga jual default' });
        if (badDrug) { S.showToast(badDrug, 'danger'); return; }
        if (!Array.isArray(set.drugCatalog)) set.drugCatalog = [];
        if (editingDrugId) {
          const d = set.drugCatalog.find((x) => x.id === editingDrugId);
          if (d) { d.name = name; d.form = formVal; d.category = catVal; d.defaultPrice = priceVal; }
          S.addAuditLog('Data Induk', 'Ubah Obat', name);
          editingDrugId = '';
          S.showToast('Obat di katalog diperbarui, langsung tampil di dropdown Farmasi, E-Resep & Kasir.', 'success');
        } else {
          if (S.findDrugByName(name)) { S.showToast('Nama obat itu sudah ada di katalog. Gunakan tombol Ubah untuk menggantinya.', 'danger'); return; }
          set.drugCatalog.push({ id: S.uid('drug'), name, form: formVal, category: catVal, defaultPrice: priceVal });
          S.addAuditLog('Data Induk', 'Tambah Obat', `${name} (${formVal})`);
          S.showToast('Obat ditambahkan ke Katalog. Sekarang muncul di dropdown Farmasi, E-Resep & Kasir.', 'success');
        }
        S.saveState();
        renderCurrent();
      });
    }

    const vacFormEl = document.getElementById('form-add-vaccine');
    if (vacFormEl) {
      vacFormEl.addEventListener('submit', (e) => {
        e.preventDefault();
        const name = document.getElementById('vc-name').value.trim();
        if (!Array.isArray(set.vaccines)) set.vaccines = S.getVaccines();
        if (editingVaccineId) {
          const v = set.vaccines.find((x) => x.id === editingVaccineId);
          if (v) v.name = name;
          S.addAuditLog('Data Induk', 'Ubah Vaksin', name);
          editingVaccineId = '';
          S.showToast('Nama vaksin diperbarui.', 'success');
        } else {
          set.vaccines.push({ id: S.uid('vac'), name });
          S.addAuditLog('Data Induk', 'Tambah Vaksin', name);
          S.showToast('Vaksin ditambahkan, muncul di pilihan Imunisasi.', 'success');
        }
        S.saveState();
        renderCurrent();
      });
    }

    document.getElementById('btn-reset-all').addEventListener('click', async () => {
      if (!guardBidanAction('menghapus seluruh data')) return;
      const agreed = await confirmAction({
        title: 'Reset seluruh data?',
        message: 'Yakin hapus seluruh data pasien, kunjungan, farmasi, kasir, dan booking? Data yang terhapus tidak bisa dikembalikan, kecuali dari berkas cadangan yang pernah diunduh. PIN Bidan/Asisten tetap berlaku, client secret SATUSEHAT ikut terhapus, semua sesi dicabut sehingga semua wajib masuk lagi, dan catatan audit reset ini tetap tersimpan.',
        confirmLabel: 'Ya, Reset Data'
      });
      if (agreed) {
        try {
          await window.__TPMB_RESET_DATA__();
          window.location.hash = '';
          window.location.reload();
        } catch (err) {
          S.showToast('Reset ditolak: ' + err.message, 'danger');
        }
      }
    });

    if (window.TPMB_TAHAP4) window.TPMB_TAHAP4.bindSecurityAndBackupEvents();
  });

  async function deleteTariff(id) {
    if (!guardBidanAction('menghapus tarif')) return;
    const st = S.getState();
    const t = st.settings.tariffs.find((x) => x.id === id);
    if (!t) return;
    if (!(await confirmAction({
      title: 'Hapus layanan dan tarif ini?',
      message: `"${t.name}" (${S.formatRupiah(t.price)}) akan hilang dari pilihan Antrean, Booking online, Workstation, dan Kasir. Tagihan dan laporan lama yang sudah memakainya tidak berubah.`,
      confirmLabel: 'Ya, Hapus Tarif'
    }))) return;
    st.settings.tariffs = st.settings.tariffs.filter((x) => x.id !== id);
    S.addAuditLog('Pengaturan', 'Hapus Tarif', t.name);
    S.saveState();
    S.showToast(`Tarif "${t.name}" dihapus dari Data Induk.`, 'success');
    renderCurrent();
  }

  function editTariff(id) {
    editingTariffId = id;
    renderCurrent();
    setTimeout(() => { const el = document.getElementById('t-name'); if (el) { el.focus(); el.scrollIntoView({ behavior: 'smooth', block: 'center' }); } }, 50);
  }
  function cancelEditTariff() { editingTariffId = ''; renderCurrent(); }
  function editDrug(id) {
    editingDrugId = id;
    renderCurrent();
    setTimeout(() => { const el = document.getElementById('dc-name'); if (el) { el.focus(); el.scrollIntoView({ behavior: 'smooth', block: 'center' }); } }, 50);
  }
  function cancelEditDrug() { editingDrugId = ''; renderCurrent(); }
  async function deleteDrug(id) {
    if (!guardBidanAction('menghapus obat dari katalog')) return;
    const st = S.getState();
    const d = (st.settings.drugCatalog || []).find((x) => x.id === id);
    if (!d) return;
    const stockLeft = st.pharmacyBatches
      .filter((b) => b.name.toLowerCase() === d.name.toLowerCase())
      .reduce((n, b) => n + Number(b.qty || 0), 0);
    if (!(await confirmAction({
      title: 'Hapus obat dari katalog?',
      message: `"${d.name}" akan hilang dari pilihan resep dan kasir.${stockLeft > 0 ? ` Stok batch-nya masih ${stockLeft} dan tetap ada di Farmasi, jadi obat ini masih bisa muncul dari stok lama sampai batch-nya habis.` : ''} Resep dan tagihan lama tidak berubah.`,
      confirmLabel: 'Ya, Hapus Obat'
    }))) return;
    st.settings.drugCatalog = (st.settings.drugCatalog || []).filter((x) => x.id !== id);
    if (editingDrugId === id) editingDrugId = '';
    S.addAuditLog('Data Induk', 'Hapus Obat', d.name);
    S.saveState();
    S.showToast(`Obat "${d.name}" dihapus dari katalog.`, 'success');
    renderCurrent();
  }
  function editVaccine(id) {
    editingVaccineId = id;
    renderCurrent();
    setTimeout(() => { const el = document.getElementById('vc-name'); if (el) { el.focus(); el.scrollIntoView({ behavior: 'smooth', block: 'center' }); } }, 50);
  }
  function cancelEditVaccine() { editingVaccineId = ''; renderCurrent(); }
  async function deleteVaccine(id) {
    if (!guardBidanAction('menghapus vaksin dari data induk')) return;
    const st = S.getState();
    const v = S.getVaccines().find((x) => x.id === id);
    if (!v) return;
    if (!(await confirmAction({
      title: 'Hapus vaksin dari daftar?',
      message: `"${v.name}" tidak akan muncul lagi sebagai pilihan di Imunisasi dan KIPI. Catatan imunisasi yang sudah ada tetap utuh.`,
      confirmLabel: 'Ya, Hapus Vaksin'
    }))) return;
    st.settings.vaccines = S.getVaccines().filter((x) => x.id !== id);
    if (editingVaccineId === id) editingVaccineId = '';
    S.addAuditLog('Data Induk', 'Hapus Vaksin', v.name);
    S.saveState();
    S.showToast(`Vaksin "${v.name}" dihapus dari daftar.`, 'success');
    renderCurrent();
  }


  // Pemilih ICD-10 bersama untuk SOAP dan lima menu layanan utama.
  // Kode bawaan hanyalah titik awal yang terlihat: bidan bisa menghapusnya,
  // mengganti diagnosis utama, dan menambah penyulit. Formulir harian tidak
  // pernah ditolak hanya karena daftar ini kosong; kewajiban kode utama baru
  // diperiksa server ketika kunjungan dimasukkan ke antrean SATUSEHAT.
  function renderIcdPicker(id, label) {
    return `
      <div class="form-group autocomplete-wrap icd-picker">
        <label for="${escapeHtml(id)}-search">${escapeHtml(label || 'Diagnosis ICD-10')}</label>
        <div class="icd-search-wrap"><input type="text" id="${escapeHtml(id)}-search" placeholder="Ketik kode, diagnosis, kelompok, atau trimester (mis: O14.1, anemia, trimester 1)..." autocomplete="off" />
        <div id="${escapeHtml(id)}-dropdown" class="autocomplete-list hidden"></div></div>
        <div id="${escapeHtml(id)}-selected" class="icd-selected mt-8"></div>
        <p class="text-muted mt-8">Satu kode ditandai diagnosis utama; kode lain menjadi diagnosis tambahan. Boleh dikosongkan untuk pencatatan harian, tetapi kunjungan belum bisa masuk antrean SATUSEHAT sampai kode utamanya ada.</p>
      </div>`;
  }

  function setupIcdPicker(id, defaultCode, initialList) {
    const input = document.getElementById(`${id}-search`);
    const drop = document.getElementById(`${id}-dropdown`);
    const selectedWrap = document.getElementById(`${id}-selected`);
    if (!input || !drop || !selectedWrap) return { get: () => [], setDefault: () => {} };
    let touched = false;
    let selected = Array.isArray(initialList) ? initialList.map((x) => ({ code: x.code, name: x.name, primary: Boolean(x.primary) })) : [];
    if (selected.length) touched = true;
    const byCode = (code) => (R.ICD10_LIST || []).find((x) => x.code === code);
    const normalize = () => {
      if (selected.length && !selected.some((x) => x.primary)) selected[0].primary = true;
      let seenPrimary = false;
      selected.forEach((x) => {
        if (x.primary && seenPrimary) x.primary = false;
        if (x.primary) seenPrimary = true;
      });
    };
    const render = () => {
      normalize();
      if (!selected.length) {
        selectedWrap.innerHTML = '<p class="text-muted">Belum ada kode ICD-10. Pencatatan kunjungan tetap bisa disimpan.</p>';
        return;
      }
      selectedWrap.innerHTML = selected.map((c, idx) => `
        <div class="icd-chip">
          <span><strong>${escapeHtml(c.code)}</strong> · ${escapeHtml(c.name)} <span class="badge ${c.primary ? 'badge-success' : 'badge-muted'}">${c.primary ? 'Utama' : 'Tambahan'}</span></span>
          <span class="flex gap-8 flex-wrap">
            ${c.primary ? '' : `<button type="button" class="btn btn-sm btn-secondary" data-icd-primary="${idx}">Jadikan utama</button>`}
            <button type="button" class="btn btn-sm btn-danger" data-icd-remove="${idx}" aria-label="Hapus kode ${escapeHtml(c.code)}">Hapus</button>
          </span>
        </div>`).join('');
      selectedWrap.querySelectorAll('[data-icd-primary]').forEach((b) => b.addEventListener('click', () => {
        touched = true;
        selected.forEach((x, i) => { x.primary = i === Number(b.dataset.icdPrimary); });
        render();
      }));
      selectedWrap.querySelectorAll('[data-icd-remove]').forEach((b) => b.addEventListener('click', () => {
        touched = true;
        selected.splice(Number(b.dataset.icdRemove), 1);
        render();
      }));
    };
    const setDefault = (code) => {
      if (touched || !code || selected.length > 0) return;
      const found = byCode(code);
      selected = found ? [{ code: found.code, name: found.name, primary: true }] : [];
      render();
    };
    const renderList = () => {
      const q = input.value.trim().toLowerCase();
      if (!q) { drop.classList.add('hidden'); drop.innerHTML = ''; return; }
      const trimesterMatch = q.match(/trimester\s*(2\s*[-–]\s*3|[123])\b/);
      const wantedTrimester = trimesterMatch ? trimesterMatch[1].replace(/\s+/g, '').replace('–', '-') : '';
      const words = q.replace(/trimester\s*(2\s*[-–]\s*3|[123])\b/g, ' ').split(/\s+/).filter(Boolean);
      const matches = (R.ICD10_LIST || []).filter((x) => {
        if (wantedTrimester) {
          const actual = String(x.trimester || '');
          const trimesterOk = wantedTrimester === '1' ? actual === '1'
            : wantedTrimester === '2-3' ? actual === '2-3'
            : actual === '2-3';
          if (!trimesterOk) return false;
        }
        const hay = `${x.code} ${x.name} ${x.group || ''}`.toLowerCase();
        return words.every((w) => hay.includes(w));
      }).slice(0, 12);
      drop.innerHTML = matches.length
        ? matches.map((m) => `<button type="button" class="autocomplete-item" data-code="${escapeHtml(m.code)}"><strong>${escapeHtml(m.code)}</strong> · ${escapeHtml(m.name)}<br/><span class="text-muted">${escapeHtml(m.group || '')}${m.trimester ? ` · Trimester ${escapeHtml(m.trimester)}` : ''}</span></button>`).join('')
        : '<p class="text-muted autocomplete-empty">Kode tidak ditemukan di daftar pelayanan TPMB. Coba kode atau kata diagnosis lain.</p>';
      drop.classList.remove('hidden');
      drop.querySelectorAll('.autocomplete-item').forEach((item) => item.addEventListener('click', () => {
        const found = byCode(item.dataset.code);
        if (found) {
          touched = true;
          if (!selected.some((x) => x.code === found.code)) {
            selected.push({ code: found.code, name: found.name, primary: selected.length === 0 });
            render();
          }
        }
        input.value = '';
        drop.classList.add('hidden');
        input.focus();
      }));
    };
    input.addEventListener('input', renderList);
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') drop.classList.add('hidden');
      if (e.key === 'ArrowDown') {
        const first = drop.querySelector('.autocomplete-item');
        if (first) { e.preventDefault(); first.focus(); }
      }
    });
    drop.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { drop.classList.add('hidden'); input.focus(); }
    });
    const closeIfFocusLeft = () => setTimeout(() => {
      if (!drop.contains(document.activeElement) && document.activeElement !== input) drop.classList.add('hidden');
    }, 120);
    input.addEventListener('blur', closeIfFocusLeft);
    drop.addEventListener('focusout', closeIfFocusLeft);
    setDefault(defaultCode);
    render();
    return {
      get: () => selected.map((x) => ({ ...x })),
      setDefault,
      clear: () => { touched = false; selected = []; render(); }
    };
  }

  function icdBadgesHtml(list) {
    const rows = Array.isArray(list) ? list : [];
    if (!rows.length) return '<span class="text-muted">ICD-10 belum diisi</span>';
    return rows.map((c, i) => `<span class="badge ${c.primary || (!rows.some((x) => x.primary) && i === 0) ? 'badge-success' : 'badge-info'}">${escapeHtml(c.code)}${c.primary || (!rows.some((x) => x.primary) && i === 0) ? ' utama' : ''}</span>`).join(' ');
  }

  // Komponen pilih-dengan-pencarian untuk obat: ketik di input, pilih dari
  // daftar katalog+stok yang muncul. onSelect(item) dipanggil saat dipilih.
  function setupDrugSearch(inputEl, dropdownEl, onSelect) {
    if (!inputEl || !dropdownEl) return;
    const renderList = () => {
      const q = inputEl.value.trim();
      const list = S.getDrugPickerList(q).slice(0, 10);
      if (list.length === 0) { dropdownEl.classList.add('hidden'); dropdownEl.innerHTML = ''; return; }
      dropdownEl.innerHTML = list.map((it) => `<button type="button" class="autocomplete-item" data-name="${escapeHtml(it.name)}" data-price="${escapeHtml(it.price)}" data-form="${escapeHtml(it.form || 'tablet')}" data-cat="${escapeHtml(it.category || 'Obat')}" data-stock="${escapeHtml(it.stockQty)}"><strong>${escapeHtml(it.name)}</strong> <span class="text-muted">${escapeHtml(it.form || '')} • ${it.source === 'katalog' ? 'Katalog' : 'Stok: ' + escapeHtml(it.stockQty)} • ${S.formatRupiah(it.price)}</span></button>`).join('');
      dropdownEl.classList.remove('hidden');
      dropdownEl.querySelectorAll('.autocomplete-item').forEach((item) => {
        item.addEventListener('click', () => {
          inputEl.value = item.dataset.name;
          dropdownEl.classList.add('hidden');
          if (onSelect) onSelect({ name: item.dataset.name, price: Number(item.dataset.price || 0), form: item.dataset.form, category: item.dataset.cat, stockQty: Number(item.dataset.stock || 0) });
        });
      });
    };
    inputEl.addEventListener('input', renderList);
    inputEl.addEventListener('focus', renderList);
    // Pilihan obat berupa tombol asli, jadi keyboard bisa men-Tab masuk
    // dan memilihnya. Daftar hanya menutup bila fokus benar-benar pergi.
    const closeIfFocusLeft = () => setTimeout(() => {
      if (!dropdownEl.contains(document.activeElement) && document.activeElement !== inputEl) {
        dropdownEl.classList.add('hidden');
      }
    }, 120);
    inputEl.addEventListener('blur', closeIfFocusLeft);
    dropdownEl.addEventListener('focusout', closeIfFocusLeft);
    inputEl.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') dropdownEl.classList.add('hidden');
    });
  }

  // Jalan pintas "tambah obat baru ke katalog" dari formulir mana pun.
  function openQuickAddDrugModal(prefillName, onAdded) {
    if (!guardBidanAction('menambah obat baru ke katalog')) return;
    const forms = (R.DRUG_FORMS || ['tablet', 'kapsul', 'sirup', 'vial', 'ampul', 'strip', 'set', 'pcs']);
    openModal('Tambah Obat Baru ke Katalog (Data Induk)', `
      <p class="text-muted mb-12">Obat yang ditambah di sini langsung tersimpan sebagai Data Induk dan muncul di semua dropdown obat (Farmasi, E-Resep, Kasir).</p>
      <form id="form-quick-drug">
        <div class="form-group"><label for="qa-name">Nama Obat *</label><input type="text" id="qa-name" required value="${escapeHtml(prefillName || '')}" placeholder="Misal: Paracetamol 500 mg" /></div>
        <div class="grid-3">
          <div class="form-group"><label for="qa-form">Bentuk Sediaan / Satuan</label><select id="qa-form">${forms.map((f) => `<option value="${f}">${f}</option>`).join('')}</select></div>
          <div class="form-group"><label for="qa-cat">Kategori</label><select id="qa-cat"><option value="Obat">Obat</option><option value="Vitamin/Suplemen">Vitamin / Suplemen</option><option value="Vaksin">Vaksin</option><option value="Alkon KB">Alkon KB</option></select></div>
          <div class="form-group"><label for="qa-price">Harga Jual Default (Rp)</label><input type="number" id="qa-price" min="0" required value="" placeholder="-" /></div>
        </div>
        <div class="flex gap-8 u-actions-end">
          <button type="button" class="btn btn-secondary" data-tpmb-act="closeModal">Batal</button>
          <button type="submit" class="btn btn-primary">Simpan ke Katalog</button>
        </div>
      </form>
    `);
    document.getElementById('form-quick-drug').addEventListener('submit', (e) => {
      e.preventDefault();
      const qaPrice = Number(document.getElementById('qa-price').value);
      const badQa = (!document.getElementById('qa-price').value.trim() ? 'Harga jual default wajib diisi.' : '') || S.validateQtyPrice({ price: qaPrice, priceLabel: 'Harga jual default' });
      if (badQa) { S.showToast(badQa, 'danger'); return; }
      const entry = S.ensureDrugInCatalog({
        name: document.getElementById('qa-name').value.trim(),
        form: document.getElementById('qa-form').value,
        category: document.getElementById('qa-cat').value,
        defaultPrice: qaPrice
      });
      S.addAuditLog('Data Induk', 'Tambah Obat (Cepat)', entry ? entry.name : '');
      S.saveState();
      S.showToast(`Obat "${entry ? entry.name : ''}" ditambahkan ke Katalog Obat.`, 'success');
      closeModal();
      if (onAdded && entry) onAdded(entry);
    });
  }

  function handleRoute() {
    const hash = window.location.hash || '';
    const pubEl = document.getElementById('public-view');
    const lockEl = document.getElementById('lock-screen');
    const appShell = document.getElementById('app-shell');

    if (window.TPMB_TAHAP4) window.TPMB_TAHAP4.stopDisplaySync();

    if (hash === '#booking' && window.TPMB_TAHAP4) {
      window.TPMB_TAHAP4.renderBookingPage();
      return;
    }
    if (hash === '#display' && window.TPMB_TAHAP4) {
      window.TPMB_TAHAP4.renderDisplayPage();
      window.TPMB_TAHAP4.startDisplaySync();
      return;
    }

    if ((hash === '#booking' || hash === '#display') && !window.TPMB_TAHAP4) {
      // Modul tahap 4 dimuat paling akhir; App.tsx memanggil rute ini lagi
      // sesudah semua modul siap. Tanpa jeda ini, membuka #booking
      // langsung jatuh ke aplikasi klinik (bug lama).
      return;
    }
    if (!S.getSessionRole()) {
      // Halaman publik tanpa sesi tidak punya data klinik sama sekali.
      // Kembali ke aplikasi berarti memuat ulang, dan layar kunci server
      // di App.tsx yang menyambut. Kartu publik sengaja TIDAK disembunyikan
      // sebelum muat ulang: ia bingkai terakhir yang terlihat sampai kartu
      // kunci tampil, jadi perpindahannya tidak berkedip kosong/siluet.
      window.location.reload();
      return;
    }
    if (pubEl) pubEl.classList.add('hidden');

    if (lockEl) lockEl.classList.add('hidden');
    if (appShell) appShell.classList.remove('hidden');
    renderCurrent();
  }

  function init() {
    // Satu pendengar klik untuk semua tombol aksi (20 Des 2026). Dulu
    // tombol-tombol ini memakai onclick sebaris dengan id mentah di dalam
    // string JavaScript, jadi id dari berkas cadangan bisa keluar dari
    // kutipnya dan menjalankan kode. Sekarang id hanya pernah jadi nilai
    // atribut data yang ter-escape.
    const CLICK_ACTIONS = {
      navigate, callQueuePatient, startExamFromQueue, billQueueToCashier,
      confirmBooking, rejectBooking, archivePatient, restorePatient, openEditPatientModal, openPatientHistory,
      setHistoryFilter, toggleHistoryEntry, printPatientHistory, adjustBatch, deleteBatch,
      dispenseEPrescription, printEtiket, openShiftClosingModal, payInvoice,
      payWithQrisModal, previewReceipt, editInvoiceModal, closeModal,
      cancelEditTariff, editTariff, deleteTariff, cancelEditDrug, editDrug,
      deleteDrug, cancelEditVaccine, editVaccine, deleteVaccine, renderCurrent
    };
    document.addEventListener('click', (e) => {
      const el = e.target.closest ? e.target.closest('[data-tpmb-act]') : null;
      if (!el) return;
      const fn = CLICK_ACTIONS[el.dataset.tpmbAct];
      if (!fn) return;
      const a1 = el.dataset.tpmbA1;
      const a2 = el.dataset.tpmbAct === 'adjustBatch' ? Number(el.dataset.tpmbA2) : el.dataset.tpmbA2;
      fn(a1, a2);
    });
    document.querySelectorAll('.nav-item').forEach((btn) => {
      btn.addEventListener('click', () => navigate(btn.dataset.tab));
    });
    document.getElementById('btn-toggle-sidebar').addEventListener('click', () => {
      document.getElementById('sidebar').classList.toggle('open');
    });
    const lockBtn = document.getElementById('btn-lock-app');
    if (lockBtn) {
      lockBtn.addEventListener('click', async () => {
        if (!(await confirmAction({
          title: 'Keluar dan kunci aplikasi?',
          message: 'Sesi di tab ini sudah berakhir, jadi PIN harus dimasukkan lagi untuk membuka data klinik. Perubahan yang sudah tersimpan tidak hilang; periksa penanda di atas bertuliskan Tersimpan sebelum keluar.',
          confirmLabel: 'Ya, Keluar',
          danger: false
        }))) return;
        // Token dicabut di server, bukan hanya layar yang dikunci.
        if (typeof window.__TPMB_LOGOUT__ === 'function') await window.__TPMB_LOGOUT__();
      });
    }
    document.getElementById('modal-close').addEventListener('click', closeModal);
    wireModalDismiss();
    window.addEventListener('hashchange', handleRoute);
    window.addEventListener('storage', (e) => {
      if (e.key === S.STORAGE_KEY && window.location.hash === '#display' && window.TPMB_TAHAP4) {
        window.TPMB_TAHAP4.renderDisplayPage();
      }
    });
    handleRoute();
  }

  // PORT: modul dimuat dinamis oleh App.tsx sesudah DOM siap & state server
  // termuat, jadi init dijalankan langsung bila DOMContentLoaded sudah lewat.
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  return {
    registerModule,
    navigate,
    renderCurrent,
    syncAuthUI,
    guardBidanAction,
    renderPatientSelector,
    renderPatientSearchField,
    getSelectedPatientId,
    setSelectedPatientId,
    getPendingQueueExam,
    clearPendingQueueExam,
    onPatientChange,
    openModal,
    closeModal,
    confirmAction,
    coldChainAlertHtml,
    latestColdChain,
    addDaysISO,
    escapeHtml,
    formatPracticeAddress,
    buildKopHtml,
    buildSignatureHtml,
    callQueuePatient,
    confirmBooking,
    rejectBooking,
    startExamFromQueue,
    billQueueToCashier,
    adjustBatch,
    deleteBatch,
    dispenseEPrescription,
    printEtiket,
    payInvoice,
    payWithQrisModal,
    editInvoiceModal,
    previewReceipt,
    openShiftClosingModal,
    deleteTariff,
    editTariff,
    cancelEditTariff,
    editDrug,
    cancelEditDrug,
    deleteDrug,
    editVaccine,
    cancelEditVaccine,
    deleteVaccine,
    resolvePatientBloodType,
    collectPatientHistory,
    openPatientHistory,
    openEditPatientModal,
    setupDrugSearch,
    renderIcdPicker,
    setupIcdPicker,
    icdBadgesHtml,
    openQuickAddDrugModal
  };
})();
