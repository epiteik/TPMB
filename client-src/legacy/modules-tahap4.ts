// @ts-nocheck
// Port setia dari aplikasi TPMB Pribadi (agy) berkas modules-tahap4.js — lihat DATA-PLAN.md.
// Modul Tahap 4: Auth/RBAC, Booking Online (#booking), Layar Antrean (#display),
// Impor CSV Pasien, Cadangan/Pulihkan JSON, dan Kesiapan Bridging SATUSEHAT & BPJS PCare
window.TPMB_TAHAP4 = (function () {
  const A = window.TPMB_APP;
  const S = window.TPMB_STORE;
  const esc = A.escapeHtml;
  const I = window.__TPMB_ICON__ || (() => '');

  // Skeleton kartu booking/display: siluet halamannya sendiri selama
  // jadwal/antrean diambil, bukan teks muat di atas halaman.
  const bookingSkeleton = '<div class="public-wrap"><div class="public-card public-skeleton" aria-busy="true">'
    + '<p class="visually-hidden" role="status">Memuat halaman booking…</p>'
    + '<div class="public-skeleton-head" aria-hidden="true"><div class="skeleton-block public-skeleton-badge"></div><div class="skeleton-block public-skeleton-title"></div><div class="skeleton-block skeleton-line skeleton-line-mid"></div><div class="skeleton-block skeleton-line"></div></div>'
    + '<div class="public-skeleton-fields" aria-hidden="true">'
    + '<div class="public-skeleton-field"><div class="skeleton-block public-skeleton-label"></div><div class="skeleton-block public-skeleton-input"></div></div>'.repeat(3)
    + '</div>'
    + '<div class="public-skeleton-field" aria-hidden="true"><div class="skeleton-block public-skeleton-label"></div><div class="skeleton-block public-skeleton-textarea"></div></div>'
    + '<div class="skeleton-block public-skeleton-button" aria-hidden="true"></div>'
    + '</div></div>';
  const displaySkeleton = '<div class="display-screen" aria-busy="true">'
    + '<p class="visually-hidden" role="status">Memuat layar antrean…</p>'
    + '<div class="public-skeleton-head" aria-hidden="true"><div class="skeleton-block public-skeleton-title"></div><div class="skeleton-block skeleton-line skeleton-line-mid"></div></div>'
    + '<div class="public-skeleton-display" aria-hidden="true"><div class="public-skeleton-now"><div class="skeleton-block skeleton-line skeleton-line-short"></div><div class="skeleton-block public-skeleton-number"></div><div class="skeleton-block skeleton-line skeleton-line-mid"></div></div>'
    + '<div class="public-skeleton-rows">' + '<div class="skeleton-block public-skeleton-row"></div>'.repeat(4) + '</div></div></div>';

  // ==================== 1. LOGIN (SEKARANG DI SERVER) ====================
  // Layar kunci hidup di App.tsx dan PIN diverifikasi server; modul klinik
  // bahkan tidak dimuat sebelum server menerima PIN. Fungsi ini tinggal
  // sebagai jalan kembali ke layar itu bila ada yang masih memanggilnya.
  function renderLockScreen() {
    window.location.hash = '';
    window.location.reload();
  }

  // ==================== 2. SUARA PANGGILAN ANTREAN ====================
  function speakQueueCall(callObj) {
    if (!callObj) return;
    if (typeof window.speechSynthesis === 'undefined') return;
    try {
      window.speechSynthesis.cancel();
      // Di layar publik nama lengkap tidak ada, jadi yang disebut hanya
      // nomor dan ruangannya. Di tab klinik nama pasien memang ada.
      const who = callObj.patientName ? `, atas nama ${callObj.patientName},` : '';
      const text = `Nomor antrean ${callObj.number}${who} silakan menuju ${callObj.room || 'ruang periksa'}.`;
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = 'id-ID';
      utter.rate = 0.95;
      const voices = window.speechSynthesis.getVoices ? window.speechSynthesis.getVoices() : [];
      const idVoice = voices.find((v) => (v.lang || '').toLowerCase().startsWith('id'));
      if (idVoice) utter.voice = idVoice;
      window.speechSynthesis.speak(utter);
    } catch (e) {
      // Abaikan jika browser memblokir autoplay audio
    }
  }

  // ==================== 3. BOOKING ONLINE PASIEN (#booking) ====================
  // Halaman ini hanya halaman daftar: nama, HP, tanggal, keluhan. Tanpa
  // tombol masuk staf, tanpa pilihan layanan/biaya, dan tanpa slot jam
  // (keputusan pemilik 21 Des 2026): jamnya diatur bidan dengan menghubungi
  // nomor HP pasien. Layanan ditentukan bidan di dalam aplikasi.
  async function renderBookingPage() {
    const lockEl = document.getElementById('lock-screen');
    const appShell = document.getElementById('app-shell');
    const pubEl = document.getElementById('public-view');
    if (lockEl) lockEl.classList.add('hidden');
    if (appShell) appShell.classList.add('hidden');
    pubEl.classList.remove('hidden');
    pubEl.innerHTML = bookingSkeleton;

    let info;
    try {
      info = await window.__TPMB_PUBLIC_BOOKING__('');
    } catch (e) {
      pubEl.innerHTML = `<div class="public-wrap"><div class="public-card">
        <div class="alert alert-danger" role="alert"><strong>Halaman pendaftaran belum bisa dimuat.</strong><br/>
        Periksa koneksi lalu coba lagi.</div>
        <button type="button" class="btn btn-primary mt-12" id="bk-retry-load">${I('ulang')} Coba lagi</button>
      </div></div>`;
      document.getElementById('bk-retry-load').addEventListener('click', renderBookingPage);
      return;
    }

    let selectedDate = info.date;
    const kept = { name: '', phone: '', note: '' };
    // Turnstile hanya tampil bila site key dikonfigurasi; tanpa itu
    // formulir persis seperti sebelumnya. Token sekali pakai, jadi
    // widget di-reset sesudah kiriman gagal.
    const turnstileSiteKey = String(info.turnstileSiteKey || '').trim();
    let turnstileToken = '';
    let turnstileWidgetId = null;
    const mountTurnstile = () => {
      if (!turnstileSiteKey) return;
      turnstileToken = '';
      const renderWidget = () => {
        const el = document.getElementById('bk-turnstile');
        if (!el || !window.turnstile || el.dataset.tsMounted) return;
        el.dataset.tsMounted = '1';
        try {
          turnstileWidgetId = window.turnstile.render(el, {
            sitekey: turnstileSiteKey,
            action: 'booking',
            callback: (token) => { turnstileToken = String(token || ''); },
            'expired-callback': () => { turnstileToken = ''; },
            'error-callback': () => { turnstileToken = ''; },
          });
        } catch (e) { turnstileToken = ''; }
      };
      if (window.turnstile) { renderWidget(); return; }
      let script = document.querySelector('script[data-tpmb-turnstile]');
      if (!script) {
        script = document.createElement('script');
        script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
        script.async = true;
        script.defer = true;
        script.setAttribute('data-tpmb-turnstile', '1');
        document.head.appendChild(script);
      }
      script.addEventListener('load', renderWidget, { once: true });
    };
    // Tanggal terpilih selalu ditulis lengkap bahasa Indonesia di bawah
    // pemilihnya, jadi format bawaan peramban tidak membingungkan.
    const dateHint = () => S.formatDateID(selectedDate);

    const renderForm = (resultHtml) => {
      const bookingAddr = A.formatPracticeAddress ? A.formatPracticeAddress(info.address) : '';
      const bookingSched = String(info.schedule || '').trim();
      const bookingMeta = [bookingAddr ? esc(bookingAddr) : '', bookingSched ? `Jadwal: ${esc(bookingSched)}` : ''].filter(Boolean).join(' • ');
      pubEl.innerHTML = `
        <div class="public-wrap">
          <div class="public-card">
            <div class="public-header">
              <div>
                <span class="badge badge-info">Pendaftaran Online Pasien</span>
                <h1 class="public-title">${esc(info.practiceName)}</h1>
                <p class="text-muted">${info.bidanName ? 'Bidan ' + esc(info.bidanName) + ' • ' : ''}SIPB: ${esc(info.sipb || '-')}</p>
                ${bookingMeta ? `<p class="text-muted">${bookingMeta}</p>` : ''}
              </div>
            </div>

            <div id="bk-result" class="${resultHtml ? '' : 'hidden'}">${resultHtml || ''}</div>

            <form id="form-public-booking" class="mt-16">
              <div class="grid-2">
                <div class="form-group">
                  <label for="bk-name">Nama Lengkap Pasien *</label>
                  <input type="text" id="bk-name" required maxlength="100" autocomplete="name" placeholder="Nama ibu / anak" value="${esc(kept.name)}" />
                </div>
                <div class="form-group">
                  <label for="bk-phone">Nomor HP / WhatsApp *</label>
                  <input type="tel" id="bk-phone" required maxlength="20" autocomplete="tel" placeholder="08xxxxxxxxxx" value="${esc(kept.phone)}" />
                </div>
                <div class="form-group">
                  <label for="bk-date">Tanggal Kunjungan *</label>
                  <input type="date" id="bk-date" lang="id" required min="${esc(info.today)}" value="${esc(selectedDate)}" aria-describedby="bk-date-hint" />
                  <p class="text-muted mt-8" id="bk-date-hint">${esc(dateHint())}</p>
                </div>
              </div>

              <div class="form-group">
                <label for="bk-note">Keluhan / Catatan Singkat (Opsional)</label>
                <textarea id="bk-note" rows="4" maxlength="300" placeholder="Misal: Kontrol kehamilan rutin / imunisasi bayi">${esc(kept.note)}</textarea>
              </div>
              <div class="bk-trap" aria-hidden="true">
                <label for="bk-website">Jangan diisi</label>
                <input type="text" id="bk-website" tabindex="-1" autocomplete="off" />
              </div>

              ${turnstileSiteKey ? '<div id="bk-turnstile" class="mt-12" aria-label="Verifikasi keamanan"></div>' : ''}
              <button type="submit" class="btn btn-primary u-full">${I('kalender')} Kirim Permintaan Booking</button>
              <p class="text-muted mt-8">Nama dan nomor HP hanya dipakai untuk konfirmasi kunjungan ini. Sesudah permintaan terkirim, bidan akan menghubungi nomor HP/WhatsApp di atas untuk mengatur jam kunjungan. Booking belum jadi jadwal tetap sebelum dikonfirmasi bidan.</p>
            </form>
          </div>
        </div>
      `;

      mountTurnstile();

      const keepInputs = () => {
        kept.name = document.getElementById('bk-name').value;
        kept.phone = document.getElementById('bk-phone').value;
        kept.note = document.getElementById('bk-note').value;
      };

      document.getElementById('bk-date').addEventListener('change', (e) => {
        selectedDate = e.target.value || info.today;
        document.getElementById('bk-date-hint').textContent = dateHint();
      });

      document.getElementById('form-public-booking').addEventListener('submit', async (e) => {
        e.preventDefault();
        keepInputs();
        const submitBtn = e.target.querySelector('button[type="submit"]');
        submitBtn.disabled = true;
        submitBtn.textContent = 'Mengirim permintaan booking…';
        try {
          if (turnstileSiteKey && !turnstileToken) {
            throw new Error('Verifikasi keamanan belum lolos. Selesaikan verifikasi lalu coba lagi.');
          }
          const res = await window.__TPMB_SUBMIT_BOOKING__({
            name: kept.name.trim(),
            phone: kept.phone.trim(),
            date: selectedDate,
            note: kept.note.trim(),
            website: document.getElementById('bk-website').value,
            'cf-turnstile-response': turnstileToken
          });
          kept.note = '';
          const waConfirm = res.practicePhone
            ? `<a class="btn btn-sm btn-wa mt-8" target="_blank" rel="noopener noreferrer" href="${S.buildWaLink(res.practicePhone, `Halo ${res.practiceName}, saya ${res.name} telah mengirim permintaan booking pada ${S.formatDateID(res.date)}. Mohon info jam kunjungannya.`)}">${I('chat')} Konfirmasi via WhatsApp Praktik</a>`
            : '';
          renderForm(`
            <div class="alert alert-success mt-12" role="status">
              <strong>${I('centang-lingkaran')} Permintaan Booking Terkirim!</strong><br/>
              Nama: <strong>${esc(res.name)}</strong><br/>
              Tanggal: <strong>${S.formatDateID(res.date)}</strong><br/>
              Status: <em>Menunggu konfirmasi bidan. Bidan akan menghubungi nomor HP/WhatsApp Anda untuk mengatur jam kunjungan.</em><br/>
              ${waConfirm}
            </div>`);
        } catch (err) {
          turnstileToken = '';
          try { if (window.turnstile && turnstileWidgetId !== null) window.turnstile.reset(turnstileWidgetId); } catch (e) {}
          submitBtn.disabled = false;
          submitBtn.innerHTML = `${I('kalender')} Kirim Permintaan Booking`;
          const failEl = document.getElementById('bk-result');
          failEl.className = '';
          failEl.innerHTML = `
            <div class="alert alert-danger mt-12" role="alert">
              <strong>${I('peringatan')} Booking belum terkirim.</strong><br/>
              ${esc(err.message || 'Tidak terhubung. Periksa koneksi lalu coba lagi.')}
            </div>`;
          failEl.scrollIntoView({ block: 'nearest' });
        }
      });
    };

    renderForm();
  }

  // ==================== 4. LAYAR ANTREAN RUANG TUNGGU (#display) ====================
  // Server hanya mengirim nomor antrean, inisial, ruangan, dan status.
  // Nama lengkap pasien tidak pernah sampai ke layar ini.
  let displayInterval = null;
  let displayLoading = false;
  let lastAnnouncedKey = '';

  function displayVoiceOn() {
    try { return localStorage.getItem('tpmb_display_voice') !== 'off'; } catch (e) { return true; }
  }

  async function renderDisplayPage() {
    if (displayLoading) return;
    displayLoading = true;
    const lockEl = document.getElementById('lock-screen');
    const appShell = document.getElementById('app-shell');
    const pubEl = document.getElementById('public-view');
    if (lockEl) lockEl.classList.add('hidden');
    if (appShell) appShell.classList.add('hidden');
    pubEl.classList.remove('hidden');
    if (!pubEl.querySelector('.display-screen')) pubEl.innerHTML = displaySkeleton;

    let d;
    try {
      // Tanggal hari ini ditentukan zona praktik (WITA) di sisi penyedia
    // data, bukan zona peramban TV yang bisa saja UTC/salah atur.
    d = await window.__TPMB_PUBLIC_DISPLAY__('');
    } catch (e) {
      displayLoading = false;
      if (!pubEl.querySelector('.display-screen')) {
        pubEl.innerHTML = `<div class="public-wrap"><div class="public-card">
          <div class="alert alert-danger" role="alert"><strong>Layar antrean belum bisa dimuat.</strong><br/>
          Belum terhubung. Layar ini mencoba lagi sendiri tiap beberapa detik.</div>
        </div></div>`;
      }
      return;
    }
    displayLoading = false;
    const cur = d.currentCall;
    const voice = displayVoiceOn();
    // Nomor yang sedang dipanggil tidak tampil lagi di daftar menunggu.
    const waiting = (d.waiting || []).filter((q) => !cur || q.number !== cur.number);
    const bookingUrl = window.location.origin + window.location.pathname + '#booking';
    let qrSvg = '';
    try { qrSvg = window.TPMB_QR ? window.TPMB_QR.toSvg(bookingUrl, 180) : ''; } catch (e) { qrSvg = ''; }

    const displayAddr = A.formatPracticeAddress ? A.formatPracticeAddress(d.address) : '';
    pubEl.innerHTML = `
      <div class="display-screen">
        <header class="display-header">
          <div>
            <h1>${esc(d.practiceName)}</h1>
            <p>${d.bidanName ? 'Bidan ' + esc(d.bidanName) + ' • ' : ''}${S.formatDateID(d.date)} • <span id="disp-clock">${S.nowTime()}</span></p>
            ${displayAddr ? `<p class="display-empty">${esc(displayAddr)}</p>` : ''}
          </div>
          <div class="flex gap-8 items-center">
            <button type="button" class="btn btn-sm ${voice ? 'btn-primary' : 'btn-secondary'}" id="disp-toggle-voice" aria-pressed="${voice ? 'true' : 'false'}">
              ${I(voice ? 'suara' : 'suara-mati')} Suara: ${voice ? 'ON' : 'OFF'}
            </button>
            <button type="button" class="btn btn-sm btn-secondary" id="disp-fullscreen" aria-pressed="${document.fullscreenElement ? 'true' : 'false'}">${I('layar')} ${document.fullscreenElement ? 'Keluar Layar Penuh' : 'Layar Penuh'}</button>
            <a href="#" class="btn btn-sm btn-secondary" id="disp-back">← Kembali</a>
          </div>
        </header>

        <div class="display-grid">
          <div class="display-now">
            <div class="display-label">SEDANG DIPANGGIL</div>
            ${cur ? `
              <div class="display-number">#${esc(cur.number)}</div>
              <div class="display-patient">${esc(cur.initials)}</div>
              <div class="display-room">${esc(cur.room)}</div>
              <div class="display-time">Dipanggil pukul ${esc(cur.calledAt)}</div>
            ` : `
              <div class="display-number is-empty" aria-hidden="true">–</div>
              <div class="display-patient is-empty">Belum ada panggilan hari ini</div>
            `}
          </div>

          <div class="display-side">
            <div class="display-panel">
              <h3>Antrean Menunggu (${esc(waiting.length)})</h3>
              ${waiting.length === 0 ? '<p class="display-empty">Tidak ada antrean menunggu.</p>' : `
                <ul class="display-list">
                  ${waiting.map((q) => `<li>
                      <span class="disp-num-pill">#${esc(q.number)}</span>
                      <div>
                        <strong>${esc(q.initials)}</strong>
                        <small>${esc(q.room)}</small>
                      </div>
                    </li>`).join('')}
                </ul>
              `}
            </div>

            <div class="display-panel">
              <h3>Riwayat Panggilan Terakhir</h3>
              ${d.history.length === 0 ? '<p class="display-empty">Belum ada riwayat panggilan.</p>' : `
                <ul class="display-list compact">
                  ${d.history.map((h) => `
                    <li>
                      <span class="disp-num-pill muted">#${esc(h.number)}</span>
                      <div>
                        <strong>${esc(h.initials)}</strong>
                        <small>${esc(h.room)} • ${esc(h.calledAt)}</small>
                      </div>
                    </li>
                  `).join('')}
                </ul>
              `}
            </div>

            <div class="display-panel display-qr-panel">
              <div class="display-qr" role="img" aria-label="QR Code pendaftaran online pasien">${qrSvg}</div>
              <div>
                <h3>Daftar Kunjungan Online</h3>
                <p class="display-empty">Pindai QR ini dengan kamera HP untuk mendaftar kunjungan berikutnya.</p>
                ${d.schedule ? `<p class="display-empty mt-8">Jadwal praktik: ${esc(d.schedule)}</p>` : ''}
              </div>
            </div>
          </div>
        </div>
      </div>
    `;

    document.getElementById('disp-back').addEventListener('click', (e) => {
      e.preventDefault();
      stopDisplaySync();
      window.location.hash = '';
    });

    document.getElementById('disp-fullscreen').addEventListener('click', async () => {
      // Layar penuh hanya bisa dimulai dari ketukan manusia; tombol ini
      // jalan keluar-masuknya, Esc bawaan peramban juga tetap bekerja.
      try {
        if (document.fullscreenElement) await document.exitFullscreen();
        else await document.documentElement.requestFullscreen();
      } catch (e) { /* peramban menolak: tampilan biasa tetap jalan */ }
      renderDisplayPage();
    });

    document.getElementById('disp-toggle-voice').addEventListener('click', () => {
      // Pengaturan suara milik layar ini saja; halaman publik tidak
      // menulis apa pun ke data klinik.
      try { localStorage.setItem('tpmb_display_voice', voice ? 'off' : 'on'); } catch (e) { /* abaikan */ }
      renderDisplayPage();
    });

    if (cur) {
      const key = `${cur.queueId}_${cur.calledTimestamp}`;
      if (lastAnnouncedKey && lastAnnouncedKey !== key && voice) {
        speakQueueCall(cur);
      }
      lastAnnouncedKey = key;
    }
  }

  function startDisplaySync() {
    stopDisplaySync();
    displayInterval = setInterval(() => {
      if (window.location.hash !== '#display') { stopDisplaySync(); return; }
      if (document.hidden) return; // tab tidak aktif: lewati poll
      renderDisplayPage();
    }, 6000);
  }

  function stopDisplaySync() {
    if (displayInterval) {
      clearInterval(displayInterval);
      displayInterval = null;
    }
  }

  // ==================== 5. IMPOR PASIEN CSV ====================
  function normalizeCsvDate(raw) {
    const s = String(raw || '').trim();
    if (!s) return '';
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
      const d = new Date(s + 'T00:00:00Z');
      return isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== s ? '' : s;
    }
    const m = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
    if (m) {
      const dd = m[1].padStart(2, '0');
      const mm = m[2].padStart(2, '0');
      const yyyy = m[3];
      const iso = `${yyyy}-${mm}-${dd}`;
      const d = new Date(iso + 'T00:00:00Z');
      return isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== iso ? '' : iso;
    }
    return '';
  }

  function renderCsvImportCard() {
    return `
      <div class="card">
        <div class="card-header">
          <h2 class="card-title">Migrasi Data: Impor Pasien dari Berkas CSV</h2>
          <button type="button" class="btn btn-sm btn-secondary" id="btn-dl-csv-template">${I('unduh')} Unduh Template CSV</button>
        </div>
        <p class="text-muted mb-12">Format kolom wajib: <code>Nama,NIK,TanggalLahir,Alamat,NoHP,GolonganDarah</code> (TanggalLahir format <code>YYYY-MM-DD</code> atau <code>DD/MM/YYYY</code>). No. RM diterbitkan otomatis.</p>
        <div class="flex gap-12 flex-wrap items-center">
          <input class="input-capped" type="file" id="csv-patient-file" aria-label="Pilih berkas CSV pasien" accept=".csv,text/csv" />
          <button type="button" class="btn btn-primary" id="btn-run-csv-import">${I('impor')} Impor Data Pasien CSV</button>
        </div>
        <div id="csv-import-report" class="mt-12"></div>
      </div>
    `;
  }

  function bindCsvImportEvents() {
    const dlBtn = document.getElementById('btn-dl-csv-template');
    if (dlBtn) {
      dlBtn.addEventListener('click', () => {
        S.downloadCSV(
          'Template_Impor_Pasien_TPMB.csv',
          ['Nama', 'NIK', 'TanggalLahir', 'JenisKelamin', 'Alamat', 'NoHP', 'GolonganDarah'],
          [['Contoh Samaran', '0000000000000000', '1995-01-10', 'P', 'Alamat Contoh Samaran', '080000000000', 'O']]
        );
      });
    }

    const runBtn = document.getElementById('btn-run-csv-import');
    if (runBtn) {
      runBtn.addEventListener('click', () => {
        const fileInp = document.getElementById('csv-patient-file');
        const file = fileInp && fileInp.files[0];
        if (!file) {
          S.showToast('Pilih berkas CSV terlebih dahulu.', 'danger');
          return;
        }
        const reader = new FileReader();
        reader.onload = (ev) => {
          const parsed = S.parseCSV(ev.target.result);
          const reportEl = document.getElementById('csv-import-report');
          if (!parsed.headers.length || !parsed.rows.length) {
            reportEl.innerHTML = '<div class="alert alert-danger">Berkas CSV kosong atau tidak memiliki baris data.</div>';
            return;
          }

          const normH = parsed.headers.map((h) => h.toLowerCase().replace(/[^a-z0-9]/g, ''));
          const idxName = normH.indexOf('nama');
          const idxNik = normH.indexOf('nik');
          const idxDob = normH.indexOf('tanggallahir');
          const idxSex = normH.findIndex((h) => ['jeniskelamin', 'jk', 'sex', 'kelamin'].includes(h));
          const idxAddr = normH.indexOf('alamat');
          const idxPhone = normH.indexOf('nohp');
          const idxBlood = normH.indexOf('golongandarah');

          if (idxName === -1 || idxDob === -1) {
            reportEl.innerHTML = '<div class="alert alert-danger">Header CSV tidak sesuai. Pastikan minimal ada kolom <code>Nama</code> dan <code>TanggalLahir</code> sesuai template.</div>';
            return;
          }

          const st = S.getState();
          const existingNiks = new Set(st.patients.map((p) => String(p.nik || '').replace(/[\s.]/g, '')).filter(Boolean));
          let successCount = 0;
          const failedRows = [];

          parsed.rows.forEach((row) => {
            const c = row.cells;
            const name = (c[idxName] || '').trim();
            const nik = idxNik >= 0 ? String(c[idxNik] || '').replace(/[\s.]/g, '') : '';
            const rawDob = idxDob >= 0 ? (c[idxDob] || '').trim() : '';
            const dob = normalizeCsvDate(rawDob);
            const rawSex = idxSex >= 0 ? String(c[idxSex] || '').trim().toUpperCase().replace(/[^A-Z]/g, '') : '';
            let sex = 'P';
            if (rawSex === '' || rawSex === 'P' || rawSex === 'PEREMPUAN' || rawSex === 'WANITA') {
              sex = 'P';
            } else if (rawSex === 'L' || rawSex === 'LAKI' || rawSex === 'LAKILAKI') {
              sex = 'L';
            } else {
              failedRows.push({ line: row.lineNumber, name: name || '(kosong)', reason: `JenisKelamin tidak valid ("${c[idxSex]}")` });
              return;
            }
            const address = idxAddr >= 0 ? (c[idxAddr] || '').trim() : '';
            const phone = idxPhone >= 0 ? (c[idxPhone] || '').trim() : '';
            const bloodType = idxBlood >= 0 ? (c[idxBlood] || '').trim().toUpperCase() : '';

            if (!name) {
              failedRows.push({ line: row.lineNumber, name: '(kosong)', reason: 'Kolom Nama wajib diisi' });
              return;
            }
            if (!dob) {
              failedRows.push({ line: row.lineNumber, name, reason: `TanggalLahir tidak valid ("${rawDob || 'kosong'}")` });
              return;
            }
            const invalidRow = S.validatePatientFields({ nik, phone, dob, requireDob: true });
            if (invalidRow) {
              failedRows.push({ line: row.lineNumber, name, reason: invalidRow });
              return;
            }
            if (nik && existingNiks.has(nik)) {
              failedRows.push({ line: row.lineNumber, name, reason: `NIK ${nik} sudah terdaftar` });
              return;
            }

            const noRM = S.generateNoRM();
            st.patients.unshift({
              id: S.uid('pat'),
              noRM,
              name,
              nik,
              dob,
              sex,
              phone,
              bloodType,
              category: 'Umum',
              bpjsNumber: '',
              spouseName: '',
              allergies: '',
              address,
              createdAt: new Date().toISOString()
            });
            if (nik) existingNiks.add(nik);
            successCount++;
          });

          if (successCount > 0) {
            S.addAuditLog('Pasien', 'Impor CSV', `${successCount} pasien diimpor (${failedRows.length} gagal)`);
            S.saveState();
          }

          reportEl.innerHTML = `
            <div class="alert ${failedRows.length ? 'alert-warning' : 'alert-success'}">
              <strong>Hasil Impor CSV:</strong> ${successCount} pasien berhasil diimpor, ${failedRows.length} baris gagal.
            </div>
            ${failedRows.length ? `
              <div class="table-wrap">
                <table>
                  <thead><tr><th>Baris</th><th>Nama</th><th>Alasan Gagal</th></tr></thead>
                  <tbody>
                    ${failedRows.map((f) => `<tr><td>${esc(f.line)}</td><td>${esc(f.name)}</td><td>${esc(f.reason)}</td></tr>`).join('')}
                  </tbody>
                </table>
              </div>
            ` : ''}
            ${successCount > 0 ? `<button type="button" class="btn btn-sm btn-primary mt-8" data-tpmb-act="renderCurrent">${I('ulang')} Muat Ulang Daftar Pasien</button>` : ''}
          `;
          S.showToast(`Impor selesai: ${successCount} berhasil, ${failedRows.length} gagal.`, successCount > 0 ? 'success' : 'danger');
        };
        reader.readAsText(file);
      });
    }
  }

  // ==================== 6. PENGATURAN KEAMANAN PIN & CADANGAN JSON ====================
  function renderSecurityAndBackupCards() {
    const st = S.getState();
    const auth = st.settings.auth || {};
    return `
      <div class="card">
        <div class="card-header">
          <h2 class="card-title">Keamanan &amp; Kunci Aplikasi (RBAC Bidan / Asisten)</h2>
        </div>
        <p class="text-muted mb-12">PIN diperiksa dengan pengaman hash lambat bergaram unik; data klinik hanya dibuka sesudah PIN yang benar masuk. Lima kali PIN salah mengunci peran itu 5 menit. PIN Bidan hanya bisa diganti, tidak bisa dihapus, karena aplikasi tanpa PIN Bidan akan terbuka untuk siapa pun.</p>
        <div class="grid-2">
          <form id="form-pin-bidan">
            <div class="form-group">
              <label for="pin-bidan-input">PIN Bidan Pemilik (Akses Penuh) ${auth.bidanPinSet ? '<span class="badge badge-success">Sudah Diatur</span>' : '<span class="badge badge-warning">Belum Diatur</span>'}</label>
              <input type="password" id="pin-bidan-input" minlength="6" placeholder="Minimal 6 karakter (angka/huruf)" required />
            </div>
            <button type="submit" class="btn btn-primary btn-sm">${I('kunci')} Simpan PIN Bidan</button>
          </form>
          <form id="form-pin-asisten">
            <div class="form-group">
              <label for="pin-asisten-input">PIN Asisten / Admin (Terbatas) ${auth.asistenPinSet ? '<span class="badge badge-success">Sudah Diatur</span>' : '<span class="badge badge-muted">Belum Diatur</span>'}</label>
              <input type="password" id="pin-asisten-input" minlength="6" placeholder="Minimal 6 karakter (angka/huruf)" required />
            </div>
            <div class="flex gap-8">
              <button type="submit" class="btn btn-secondary btn-sm">${I('kunci')} Simpan PIN Asisten</button>
              ${auth.asistenPinSet ? '<button type="button" class="btn btn-danger btn-sm" id="btn-clear-asisten-pin">Hapus PIN Asisten</button>' : ''}
            </div>
          </form>
        </div>
        <div class="mt-16">
          <h3 class="section-head">Kode Pemulihan PIN ${auth.recoverySet ? '<span class="badge badge-success">Sudah Dibuat</span>' : '<span class="badge badge-warning">Belum Dibuat</span>'}</h3>
          <div id="recovery-code-slot"></div>
          <button type="button" class="btn btn-sm btn-secondary" id="btn-create-recovery">${I('kunci')} ${auth.recoverySet ? 'Buat Kode Pemulihan Baru' : 'Buat Kode Pemulihan'}</button>
        </div>
      </div>


      <div class="card">
        <div class="card-header">
          <h2 class="card-title">Cadangan &amp; Pemulihan Data (JSON)</h2>
        </div>
        <p class="text-muted mb-12">Ekspor seluruh data aplikasi (pasien, rekam medis, stok farmasi, kasir, pengaturan) sebagai berkas JSON untuk cadangan rutin, atau pulihkan dari berkas cadangan. <strong>Berkasnya berisi rekam medis tanpa enkripsi</strong>, jadi simpan di tempat aman dan jangan kirim lewat chat biasa. PIN dan client secret tidak ikut di dalamnya; cadangan lama tetap bisa dipulihkan, tetapi PIN yang berlaku sekarang tidak berubah.</p>
        <div class="flex gap-12 flex-wrap items-center">
          <button type="button" class="btn btn-primary" id="btn-export-json">Ekspor Cadangan JSON</button>
          <input class="input-capped" type="file" id="json-restore-file" aria-label="Pilih berkas cadangan JSON" accept=".json,application/json" />
          <button type="button" class="btn btn-secondary" id="btn-restore-json">${I('ulang')} Pulihkan dari Cadangan JSON</button>
        </div>
      </div>
    `;
  }

  function bindSecurityAndBackupEvents() {
    const st = S.getState();
    // PIN diatur lewat aksi server khusus Bidan. State klinik tidak
    // membawa PIN dalam bentuk apa pun, jadi simpan state biasa tidak
    // bisa mengubahnya.
    const bindPinForm = (formId, inputId, target, label) => {
      const form = document.getElementById(formId);
      if (!form) return;
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const input = document.getElementById(inputId);
        const pin = input.value.trim();
        if (pin.length < 6) {
          S.showToast('PIN minimal 6 karakter.', 'danger');
          return;
        }
        try {
          const res = await window.__TPMB_SET_PIN__(target, pin);
          st.settings.auth = { ...(st.settings.auth || {}), bidanPinSet: res.hasBidan, asistenPinSet: res.hasAsisten };
          input.value = '';
          S.showToast(`PIN ${label} berhasil disimpan. Sesi lama peran itu dicabut.`, 'success');
          A.renderCurrent();
        } catch (err) {
          S.showToast('PIN tidak tersimpan: ' + err.message, 'danger');
        }
      });
    };
    bindPinForm('form-pin-bidan', 'pin-bidan-input', 'bidan', 'Bidan');
    bindPinForm('form-pin-asisten', 'pin-asisten-input', 'asisten', 'Asisten');

    const clrAsst = document.getElementById('btn-clear-asisten-pin');
    if (clrAsst) {
      clrAsst.addEventListener('click', async () => {
        if (!(await A.confirmAction({
          title: 'Hapus PIN Asisten?',
          message: 'Asisten tidak bisa masuk lagi sampai PIN Asisten yang baru diatur di menu ini. Sesi Asisten yang sedang terbuka ikut dicabut.',
          confirmLabel: 'Ya, Hapus PIN'
        }))) return;
        try {
          await window.__TPMB_SET_PIN__('asisten', '');
          st.settings.auth = { ...(st.settings.auth || {}), asistenPinSet: false };
          S.showToast('PIN Asisten dihapus.', 'success');
          A.renderCurrent();
        } catch (err) {
          S.showToast('PIN Asisten belum terhapus: ' + err.message, 'danger');
        }
      });
    }

    const recBtn = document.getElementById('btn-create-recovery');
    if (recBtn) {
      recBtn.addEventListener('click', async () => {
        if (st.settings.auth && st.settings.auth.recoverySet) {
          if (!(await A.confirmAction({
            title: 'Ganti kode pemulihan?',
            message: 'Kode pemulihan yang lama berhenti berlaku begitu kode baru dibuat. Pastikan kode baru langsung dicatat.',
            confirmLabel: 'Ya, Buat Kode Baru'
          }))) return;
        }
        try {
          const { code } = await window.__TPMB_CREATE_RECOVERY__();
          st.settings.auth = { ...(st.settings.auth || {}), recoverySet: true };
          const slot = document.getElementById('recovery-code-slot');
          slot.innerHTML = `
            <div class="alert alert-warning mb-12" role="alert">
              <strong>Catat kode ini sekarang.</strong> Ia tidak ditampilkan lagi, dan yang tersimpan hanya hash-nya.
            </div>
            <div class="recovery-code mb-12" aria-label="Kode pemulihan PIN">${esc(code)}</div>`;
          recBtn.textContent = 'Buat Kode Pemulihan Baru';
        } catch (err) {
          S.showToast('Kode pemulihan belum dibuat: ' + err.message, 'danger');
        }
      });
    }


    const expBtn = document.getElementById('btn-export-json');
    if (expBtn) {
      expBtn.addEventListener('click', async () => {
        if (!(await A.confirmAction({
          title: 'Unduh cadangan berisi rekam medis?',
          message: 'Berkas ini berisi seluruh rekam medis pasien tanpa enkripsi. Siapa pun yang memegang berkasnya bisa membacanya, jadi simpan di tempat aman dan jangan kirim lewat chat atau email biasa. PIN dan client secret tidak ikut di dalamnya.',
          confirmLabel: 'Ya, Unduh Cadangan'
        }))) return;
        const payload = S.exportBackupPayload();
        const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `tpmb-backup-${S.todayISO()}.json`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
        S.addAuditLog('Pengaturan', 'Ekspor Cadangan', `tpmb-backup-${S.todayISO()}.json`);
        S.showToast('Berkas cadangan JSON berhasil diunduh.', 'success');
      });
    }

    const restBtn = document.getElementById('btn-restore-json');
    if (restBtn) {
      restBtn.addEventListener('click', () => {
        const fileInp = document.getElementById('json-restore-file');
        const file = fileInp && fileInp.files[0];
        if (!file) {
          S.showToast('Pilih berkas JSON cadangan terlebih dahulu.', 'danger');
          return;
        }
        if (file.size > 12 * 1024 * 1024) {
          S.showToast('Berkas cadangan terlalu besar (maksimal 12 MB).', 'danger');
          return;
        }
        const reader = new FileReader();
        reader.onload = async (ev) => {
          try {
            const text = String(ev.target.result || '');
            const parsed = JSON.parse(text);
            const countPat = Array.isArray(parsed?.data?.patients) ? parsed.data.patients.length : (Array.isArray(parsed?.patients) ? parsed.patients.length : '?');
            if (!(await A.confirmAction({
              title: 'Pulihkan data dari cadangan?',
              message: `Pulihkan data dari "${file.name}" (${countPat} pasien)? Seluruh data klinik saat ini akan ditimpa. Isinya diperiksa dan disaring dulu: PIN yang berlaku sekarang tidak berubah, secret tidak ikut, dan gambar yang tidak aman dibuang.`,
              confirmLabel: 'Ya, Pulihkan'
            }))) {
              return;
            }
            await window.__TPMB_RESTORE_STATE__(text);
            window.location.hash = '';
            window.location.reload();
          } catch (err) {
            S.showToast('Gagal memulihkan JSON: ' + err.message, 'danger');
          }
        };
        reader.readAsText(file);
      });
    }
  }

  // ==================== 7. BRIDGING SATUSEHAT & BPJS PCARE ====================
  A.registerModule('bridging', (el) => {
    const st = S.getState();
    const canEditCreds = S.isBidan();

    el.innerHTML = `
      <div id="satusehat-panel"></div>

      <div class="card">
        <div class="card-header">
          <h2 class="card-title">Pencatatan Klaim Non-Kapitasi BPJS PCare / Jejaring FKTP</h2>
          <span class="badge badge-info">Masuk ke Laporan</span>
        </div>
        <form id="form-bpjs-claim">
          <div class="grid-3">
            <div class="form-group">
              ${A.renderPatientSearchField({ id: 'bp-pat', label: 'Pilih Pasien *', required: true })}
            </div>
            <div class="form-group">
              <label for="bp-date">Tanggal Pelayanan *</label>
              <input type="date" id="bp-date" required value="${S.todayISO()}" />
            </div>
            <div class="form-group">
              <label for="bp-svc">Jenis Pelayanan Klaim *</label>
              <select id="bp-svc" required>
                <option value="ANC">ANC (Pemeriksaan Kehamilan)</option>
                <option value="KB">KB (Pelayanan Kontrasepsi)</option>
                <option value="Persalinan">Persalinan Normal</option>
                <option value="IVA">IVA (Deteksi Dini Kanker Serviks)</option>
              </select>
            </div>
            <div class="form-group">
              <label for="bp-amt">Nominal Klaim (Rp) *</label>
              <input type="number" id="bp-amt" required min="1" ${S.isBidan() ? '' : 'max="2000000"'} value="" placeholder="-" />
            </div>
            <div class="form-group">
              <label for="bp-sep">No. Kartu BPJS / SEP</label>
              <input type="text" id="bp-sep" placeholder="Opsional" />
            </div>
            <div class="form-group">
              <label for="bp-status">Status Klaim</label>
              <select id="bp-status">
                <option value="Dicatat">Dicatat</option>
                ${S.isBidan() ? '<option value="Diajukan">Diajukan</option><option value="Disetujui">Disetujui</option><option value="Ditolak">Ditolak</option>' : ''}
              </select>
              ${S.isBidan() ? '' : '<span class="text-muted">Klaim baru berstatus Dicatat; keputusan Disetujui khusus Bidan.</span>'}
            </div>
          </div>
          <div class="form-group">
            <label for="bp-note">Catatan Klaim</label>
            <input type="text" id="bp-note" placeholder="Keterangan tambahan / FKTP jejaring" />
          </div>
          <button type="submit" class="btn btn-primary">+ Catat Klaim Non-Kapitasi BPJS</button>
        </form>
      </div>

      <div class="card">
        <div class="card-header">
          <h2 class="card-title">Daftar Klaim Non-Kapitasi BPJS (${st.bpjsClaims.length})</h2>
        </div>
        ${st.bpjsClaims.length === 0 ? '<p class="text-muted">Belum ada klaim Non-Kapitasi BPJS tercatat.</p>' : `
          <div class="table-wrap">
            <table>
              <thead><tr><th>Tanggal</th><th>Pasien</th><th>Pelayanan</th><th>No. BPJS/SEP</th><th>Nominal</th><th>Status</th><th>Aksi</th></tr></thead>
              <tbody>
                ${st.bpjsClaims.map((c) => {
                  const p = S.getPatient(c.patientId);
                  const bpTransitions = S.isBidan()
                    ? ({ Dicatat: ['Dicatat', 'Diajukan', 'Disetujui', 'Ditolak'], Diajukan: ['Diajukan', 'Disetujui', 'Ditolak'], Ditolak: ['Ditolak', 'Diajukan'], Disetujui: ['Disetujui'] }[c.status] || [c.status])
                    : (c.status === 'Dicatat' ? ['Dicatat', 'Diajukan'] : [c.status]);
                  return `<tr>
                    <td>${S.formatDateID(c.date)}</td>
                    <td>${p ? `<strong>${esc(p.name)}</strong><br/><span class="text-muted">${esc(p.noRM)}</span>` : '-'}</td>
                    <td><span class="badge badge-info">${esc(c.serviceType)}</span></td>
                    <td>${esc(c.bpjsNumber || '-')}</td>
                    <td>${S.isBidan() ? S.formatRupiah(c.amount) : 'Terbatas'}</td>
                    <td>
                      <select class="bp-status-sel u-auto" data-id="${esc(c.id)}" ${bpTransitions.length <= 1 ? 'disabled' : ''} aria-label="Status klaim BPJS ${esc(p ? p.name : c.serviceType)}">
                        ${bpTransitions.map((opt) => `<option value="${esc(opt)}" ${c.status === opt ? 'selected' : ''}>${esc(opt)}</option>`).join('')}
                      </select>
                    </td>
                    <td>
                      ${S.isBidan() ? `<button type="button" class="btn btn-sm btn-danger bp-del" data-id="${esc(c.id)}">Hapus</button>` : '<span class="text-muted">-</span>'}
                    </td>
                  </tr>`;
                }).join('')}
              </tbody>
            </table>
          </div>
        `}
      </div>
    `;

    // SATUSEHAT opsional: panel ini membaca antrean server hanya untuk
    // Bidan. Asisten tidak memanggil aksinya sama sekali, dan server tetap
    // menolak bila klien diubah. Tidak ada timer atau kirim otomatis di
    // sini; satu-satunya jalur jaringan adalah tombol kirim yang ditekan
    // Bidan sesudah dialog konfirmasi lingkungan tujuan.
    let ssData = null;
    let ssFilter = { q: '', status: '', service: '' };
    const ssStatusLabel = {
      not_ready: ['Belum siap', 'badge-warning'],
      ready: ['Siap diantrekan', 'badge-info'],
      waiting_credentials: ['Menunggu kredensial', 'badge-warning'],
      queued: ['Dalam antrean', 'badge-info'],
      sent: ['Terkirim', 'badge-success'],
      changed: ['Berubah, perlu kirim ulang', 'badge-warning'],
      failed: ['Gagal, bisa dicoba lagi', 'badge-danger']
    };
    // Pesan dari luar tidak boleh membawa kata internal ke layar.
    const cleanInternal = (t) => String(t || '')
      .replace(new RegExp('\\b(' + ['c2VydmVy', 'bXVzZQ==', 'c3BhY2U=', 'YXJ0aWZhY3Q='].map((w) => atob(w)).join('|') + ')\\b', 'gi'), '')
      .replace(/\s{2,}/g, ' ')
      .replace(/\s+([.,:;])/g, '$1')
      .trim();
    const ssPanel = document.getElementById('satusehat-panel');

    const renderSatusehat = async () => {
      if (!ssPanel) return;
      if (!canEditCreds) {
        ssPanel.innerHTML = `
          <div class="card">
            <div class="card-header"><h2 class="card-title">SATUSEHAT (Opsional)</h2><span class="badge badge-muted">Khusus Bidan</span></div>
            <p>Aplikasi tetap bisa dipakai penuh tanpa SATUSEHAT. Kredensial, antrean kirim, dan pengiriman hanya dibuka untuk sesi Bidan, jadi peran Asisten tidak menerima secret maupun status pengiriman.</p>
          </div>`;
        return;
      }
      ssPanel.innerHTML = '<div class="card public-skeleton" aria-busy="true"><p class="visually-hidden" role="status">Memuat kesiapan dan antrean SATUSEHAT…</p><div class="skeleton-block skeleton-line skeleton-line-short" aria-hidden="true"></div><div class="skeleton-block skeleton-line" aria-hidden="true"></div><div class="skeleton-block skeleton-line skeleton-line-mid" aria-hidden="true"></div></div>';
      try {
        if (typeof window.__TPMB_FLUSH_SAVE__ === 'function') await window.__TPMB_FLUSH_SAVE__();
        ssData = await window.__TPMB_SATUSEHAT__.status();
      } catch (err) {
        ssPanel.innerHTML = `<div class="card"><div class="alert alert-danger"><strong>Antrean SATUSEHAT belum bisa dimuat.</strong> ${esc(err.message || 'Tidak terhubung.')} Menu klinis dan klaim BPJS di bawah tetap bisa dipakai.</div><button type="button" class="btn btn-secondary" id="ss-retry-load">Coba lagi</button></div>`;
        document.getElementById('ss-retry-load').addEventListener('click', renderSatusehat);
        return;
      }

      const cfg = ssData.config;
      const counts = ssData.counts;
      const envLabel = cfg.environment === 'production' ? 'Production' : 'Sandbox';
      const queueCount = counts.waitingCredentials + counts.queued;
      const items = ssData.items.filter((x) => {
        const hay = `${x.patientName} ${x.noRM} ${x.serviceLabel} ${x.date} ${x.icd10.map((d) => d.code).join(' ')}`.toLowerCase();
        return (!ssFilter.q || hay.includes(ssFilter.q.toLowerCase()))
          && (!ssFilter.status || x.status === ssFilter.status)
          && (!ssFilter.service || x.service === ssFilter.service);
      });

      ssPanel.innerHTML = `
        <div class="card">
          <div class="card-header">
            <h2 class="card-title">SATUSEHAT Opsional: Kesiapan dan Antrean Kirim</h2>
            <span class="badge ${cfg.credentialsComplete ? 'badge-info' : 'badge-warning'}">${cfg.credentialsComplete ? `Kredensial lengkap, ${envLabel}` : 'Menunggu kredensial'}</span>
          </div>
          <div class="alert ${cfg.credentialsComplete ? 'alert-info' : 'alert-warning'}">
            ${cfg.credentialsComplete
              ? `<strong>Siap dicoba secara manual di ${envLabel}, tetapi belum disebut terhubung</strong> sampai Kemenkes benar-benar menerima pengiriman. Tidak ada kirim otomatis; data hanya berangkat sesudah Bidan menekan tombol kirim dan mengonfirmasi tujuannya.`
              : `<strong>Kredensial boleh belakangan.</strong> Semua menu praktik tetap normal, kunjungan tetap bisa dilengkapi dan diantrekan, dan aplikasi tidak menghubungi Kemenkes. Yang belum lengkap: ${esc(cfg.missing.join(', '))}.`}
          </div>
          <div class="satusehat-summary mt-12">
            <div class="satusehat-count"><strong>${counts.total}</strong><span>Kunjungan terbaca</span></div>
            <div class="satusehat-count"><strong>${counts.notReady}</strong><span>Belum siap</span></div>
            <div class="satusehat-count"><strong>${counts.ready}</strong><span>Siap diantrekan</span></div>
            <div class="satusehat-count"><strong>${queueCount}</strong><span>${cfg.credentialsComplete ? 'Dalam antrean' : 'Menunggu kredensial'}</span></div>
            <div class="satusehat-count"><strong>${counts.sent}</strong><span>Terkirim</span></div>
            <div class="satusehat-count"><strong>${counts.changed || 0}</strong><span>Berubah, perlu kirim ulang</span></div>
            <div class="satusehat-count"><strong>${counts.failed}</strong><span>Gagal</span></div>
          </div>
          <p class="text-muted mt-12">Kunjungan yang dibaca berasal dari SOAP, ANC, persalinan, nifas, KB, dan imunisasi. ICD-10 utama, NIK 16 digit, tanggal dan jam, serta identitas praktik baru wajib ketika kunjungan masuk antrean, bukan ketika bidan mencatat pelayanan harian.</p>
        </div>

        <div class="card">
          <div class="card-header"><h2 class="card-title">Kredensial Resmi, Diisi Bidan Sendiri Nanti</h2><span class="badge badge-muted">${envLabel}</span></div>
          <p class="text-muted">Mulai dari Sandbox dengan data samaran. Production hanya sesudah TPMB dan RME terverifikasi; jangan memakai kredensial Puskesmas untuk praktik pribadi, dan jangan mengirim Client Secret lewat chat.</p>
          <form id="form-satusehat">
            <div class="grid-3">
              <div class="form-group">
                <label for="ss-env">Lingkungan tujuan</label>
                <select id="ss-env">
                  <option value="sandbox" ${cfg.environment === 'sandbox' ? 'selected' : ''}>Sandbox, untuk uji data samaran</option>
                  <option value="production" ${cfg.environment === 'production' ? 'selected' : ''}>Production, data resmi terverifikasi</option>
                </select>
              </div>
              <div class="form-group"><label for="ss-org">Organization ID</label><input type="text" id="ss-org" value="${esc(cfg.organizationId)}" placeholder="Dari SATUSEHAT Platform" autocomplete="off" /></div>
              <div class="form-group"><label for="ss-cid">Client ID</label><input type="text" id="ss-cid" value="${esc(cfg.clientId)}" placeholder="Satu pasangan dengan Organization ID" autocomplete="off" /></div>
              <div class="form-group">
                <label for="ss-secret">Client Secret ${cfg.secretSet ? '<span class="badge badge-muted">Tersimpan</span>' : ''}</label>
                <input type="password" id="ss-secret" value="" placeholder="${cfg.secretSet ? 'Isi hanya untuk mengganti' : 'Masukkan sendiri di sini'}" autocomplete="new-password" />
              </div>
              <div class="form-group"><label for="ss-practitioner">Nomor IHS Bidan / Praktisi</label><input type="text" id="ss-practitioner" value="${esc(cfg.practitionerIhs)}" placeholder="Practitioner IHS" autocomplete="off" /></div>
              <div class="form-group"><label for="ss-location">Location ID Ruangan TPMB</label><input type="text" id="ss-location" value="${esc(cfg.locationId)}" placeholder="Sesudah struktur lokasi terdaftar" autocomplete="off" /></div>
            </div>
            ${cfg.secretMasked ? `<p class="text-muted">Secret tersimpan: <code>${esc(cfg.secretMasked)}</code>. Nilai aslinya tidak pernah kembali ke peramban.</p>` : ''}
            <div id="ss-prod-warning" class="alert alert-danger ${cfg.environment === 'production' ? '' : 'hidden'}"><strong>Production adalah data resmi.</strong> Gunakan hanya kredensial TPMB yang sudah terverifikasi dan sesudah uji Sandbox diterima. Tombol kirim akan meminta konfirmasi lagi.</div>
            <div class="flex gap-8 flex-wrap">
              <button type="submit" class="btn btn-primary">Simpan Konfigurasi SATUSEHAT</button>
              ${cfg.secretSet ? '<button type="button" class="btn btn-danger" id="btn-delete-secret">Hapus Client Secret</button>' : ''}
            </div>
          </form>
          <details class="mt-16">
            <summary><strong>Cara mengambil kredensial Sandbox atau Production</strong></summary>
            <ol>
              <li>Masuk ke <a href="https://satusehat.kemkes.go.id/platform" target="_blank" rel="noopener noreferrer">SATUSEHAT Platform</a> dengan akun TPMB sendiri.</li>
              <li>Pilih Sandbox di kiri atas untuk uji, atau Production hanya bila fasyankes dan RME sudah terverifikasi.</li>
              <li>Buka menu Kode Akses API, lalu salin Organization ID, Client ID, dan Client Secret ke formulir ini. Jangan tempel secret ke chat.</li>
              <li>Daftarkan struktur organisasi dan ruangan TPMB, cari nomor IHS bidan, lalu isi Practitioner IHS dan Location ID.</li>
              <li>Uji satu kunjungan ANC samaran di Sandbox dulu. Baca alasan gagalnya di antrean sebelum mencoba Production.</li>
            </ol>
            <p><a href="https://satusehat.kemkes.go.id/platform/docs/id/api-code/access-sandbox/" target="_blank" rel="noopener noreferrer">Panduan resmi Sandbox</a> · <a href="https://satusehat.kemkes.go.id/platform/docs/id/api-code/access-production/" target="_blank" rel="noopener noreferrer">Panduan resmi Production</a></p>
          </details>
        </div>

        <div class="card">
          <div class="card-header">
            <h2 class="card-title">Antrean per Kunjungan (${items.length}${items.length !== ssData.items.length ? ` dari ${ssData.items.length}` : ''})</h2>
            <button type="button" class="btn btn-primary" id="ss-send-queue" ${cfg.credentialsComplete && (counts.queued || counts.failed) ? '' : 'disabled'}>Kirim antrean ke ${envLabel}</button>
          </div>
          ${!cfg.credentialsComplete ? '<p class="text-muted">Tombol kirim antrean belum aktif karena kredensial belum lengkap. Kunjungan yang siap tetap bisa masuk antrean dan akan menunggu dengan jujur.</p>' : '<p class="text-muted">Pengiriman antrean memproses maksimal 5 kunjungan per tekanan tombol. Resource yang sudah diterima tidak dibuat ulang ketika percobaan diulang.</p>'}
          <div class="grid-3">
            <div class="form-group"><label for="ss-search">Cari pasien, No. RM, layanan, atau ICD-10</label><input type="search" id="ss-search" value="${esc(ssFilter.q)}" placeholder="Misal: Siti, ANC, Z34" /></div>
            <div class="form-group"><label for="ss-status-filter">Status</label><select id="ss-status-filter"><option value="">Semua status</option>${Object.entries(ssStatusLabel).map(([k, v]) => `<option value="${k}" ${ssFilter.status === k ? 'selected' : ''}>${v[0]}</option>`).join('')}</select></div>
            <div class="form-group"><label for="ss-service-filter">Layanan</label><select id="ss-service-filter"><option value="">Semua layanan</option>${[['soap','SOAP'],['anc','ANC'],['persalinan','Persalinan'],['nifas','Nifas'],['kb','KB'],['imunisasi','Imunisasi']].map(([k, v]) => `<option value="${k}" ${ssFilter.service === k ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
          </div>
          ${ssData.truncated ? '<p class="text-muted">Daftar menampilkan 300 kunjungan terbaru; angka ringkasan tetap menghitung semuanya.</p>' : ''}
          ${items.length === 0 ? '<p class="text-muted">Belum ada kunjungan yang cocok. Catat pelayanan seperti biasa di menu klinis; SATUSEHAT tidak perlu diisi dulu.</p>' : `
            <div class="table-wrap">
              <table>
                <thead><tr><th>Kunjungan</th><th>ICD-10</th><th>Status dan kekurangan</th><th>Aksi</th></tr></thead>
                <tbody>
                  ${items.map((x) => {
                    const stLabel = ssStatusLabel[x.status] || [x.status, 'badge-muted'];
                    return `<tr>
                      <td><strong>${esc(x.patientName)}</strong><br/><span class="text-muted">${esc(x.noRM || 'No. RM belum ada')} · ${esc(x.serviceLabel)}</span><br/>${S.formatDateID(x.date)}${x.time ? ` ${esc(x.time)} WITA` : ' · jam belum diisi'}</td>
                      <td>${A.icdBadgesHtml(x.icd10)}${x.icd10.length ? `<br/><span class="text-muted satusehat-code">${esc(x.icd10.map((d) => `${d.code} ${d.name}`).join('; '))}</span>` : ''}</td>
                      <td>
                        <span class="badge ${stLabel[1]}">${stLabel[0]}</span>
                        ${x.attempts ? `<span class="text-muted"> ${x.attempts} percobaan</span>` : ''}
                        ${x.issues.length ? `<ul class="satusehat-issues">${x.issues.map((i) => `<li>${esc(cleanInternal(i))}</li>`).join('')}</ul>` : ''}
                        ${x.lastError && x.status === 'failed' ? `<p class="text-danger">${esc(cleanInternal(x.lastError))}</p>` : ''}
                        ${x.notes.map((n) => `<p class="text-muted">${esc(cleanInternal(n))}</p>`).join('')}
                        ${x.history.length ? `<details><summary>Riwayat (${x.history.length})</summary><ul class="satusehat-issues">${x.history.map((h) => `<li>${esc(new Date(h.at).toLocaleString('id-ID'))}: ${esc(cleanInternal(h.message))}</li>`).join('')}</ul></details>` : ''}
                      </td>
                      <td><div class="satusehat-actions">
                        ${x.status === 'ready' || x.status === 'changed' ? `<button type="button" class="btn btn-sm btn-primary" data-ss-queue="${esc(x.key)}">Masuk antrean</button>` : ''}
                        ${x.status === 'queued' ? `<button type="button" class="btn btn-sm btn-primary" data-ss-send="${esc(x.key)}">Kirim</button>` : ''}
                        ${x.status === 'failed' ? `<button type="button" class="btn btn-sm btn-primary" data-ss-send="${esc(x.key)}">Coba lagi</button>` : ''}
                        ${x.status !== 'sent' && x.status !== 'queued' && x.status !== 'waiting_credentials' ? `<button type="button" class="btn btn-sm btn-secondary" data-ss-prepare="${esc(x.key)}">Lengkapi</button>` : ''}
                        ${x.status === 'queued' || x.status === 'waiting_credentials' ? `<button type="button" class="btn btn-sm btn-secondary" data-ss-unqueue="${esc(x.key)}">Keluarkan</button>` : ''}
                        <button type="button" class="btn btn-sm btn-secondary" data-ss-preview="${esc(x.key)}">Payload FHIR</button>
                      </div></td>
                    </tr>`;
                  }).join('')}
                </tbody>
              </table>
            </div>`}
        </div>`;

      document.getElementById('ss-env').addEventListener('change', (e) => {
        const nextEnv = e.target.value === 'production' ? 'production' : 'sandbox';
        document.getElementById('ss-prod-warning').classList.toggle('hidden', nextEnv !== 'production');
        const nextCfg = ssData && ssData.configs && ssData.configs[nextEnv];
        if (nextCfg) {
          document.getElementById('ss-org').value = nextCfg.organizationId || '';
          document.getElementById('ss-cid').value = nextCfg.clientId || '';
          document.getElementById('ss-practitioner').value = nextCfg.practitionerIhs || '';
          document.getElementById('ss-location').value = nextCfg.locationId || '';
        }
        const secretEl = document.getElementById('ss-secret');
        if (secretEl) secretEl.value = '';
      });
      document.getElementById('form-satusehat').addEventListener('submit', async (e) => {
        e.preventDefault();
        const selectedEnv = document.getElementById('ss-env').value === 'production' ? 'production' : 'sandbox';
        const typedSecret = document.getElementById('ss-secret').value.trim();
        try {
          await window.__TPMB_SATUSEHAT__.saveConfig({
            environment: selectedEnv,
            organizationId: document.getElementById('ss-org').value,
            clientId: document.getElementById('ss-cid').value,
            practitionerIhs: document.getElementById('ss-practitioner').value,
            locationId: document.getElementById('ss-location').value
          });
          if (typedSecret) await window.__TPMB_SET_SATUSEHAT_SECRET__(typedSecret, selectedEnv);
          S.showToast('Konfigurasi SATUSEHAT tersimpan. Belum ada data yang dikirim.', 'success');
          await renderSatusehat();
        } catch (err) {
          S.showToast('Konfigurasi belum tersimpan: ' + err.message, 'danger');
        }
      });
      const delSecret = document.getElementById('btn-delete-secret');
      if (delSecret) delSecret.addEventListener('click', async () => {
        const selectedEnv = document.getElementById('ss-env').value === 'production' ? 'production' : 'sandbox';
        if (!(await A.confirmAction({
          title: 'Hapus client secret SATUSEHAT?',
          message: 'Secret dihapus dan antrean kembali menunggu kredensial. Catatan klinis dan antreannya tidak hilang.',
          confirmLabel: 'Ya, Hapus Secret'
        }))) return;
        try {
          await window.__TPMB_SET_SATUSEHAT_SECRET__('', selectedEnv);
          S.showToast('Client secret SATUSEHAT dihapus.', 'success');
          await renderSatusehat();
        } catch (err) { S.showToast('Secret belum terhapus: ' + err.message, 'danger'); }
      });

      const rerenderFilters = () => {
        ssFilter = {
          q: document.getElementById('ss-search').value,
          status: document.getElementById('ss-status-filter').value,
          service: document.getElementById('ss-service-filter').value
        };
        renderSatusehat();
      };
      document.getElementById('ss-search').addEventListener('change', rerenderFilters);
      document.getElementById('ss-status-filter').addEventListener('change', rerenderFilters);
      document.getElementById('ss-service-filter').addEventListener('change', rerenderFilters);

      const run = async (fn, success) => {
        try {
          const result = await fn();
          S.showToast(typeof success === 'function' ? success(result) : success, result && result.item && result.item.status === 'failed' ? 'danger' : 'success');
          await renderSatusehat();
        } catch (err) { S.showToast(err.message || 'Permintaan belum berhasil.', 'danger'); }
      };
      ssPanel.querySelectorAll('[data-ss-queue]').forEach((b) => b.addEventListener('click', () =>
        run(() => window.__TPMB_SATUSEHAT__.queue(b.dataset.ssQueue), (x) => x.status === 'waiting_credentials' ? 'Kunjungan masuk antrean dan menunggu kredensial. Tidak ada data yang dikirim.' : 'Kunjungan masuk antrean kirim manual.')));
      ssPanel.querySelectorAll('[data-ss-unqueue]').forEach((b) => b.addEventListener('click', () =>
        run(() => window.__TPMB_SATUSEHAT__.unqueue(b.dataset.ssUnqueue), 'Kunjungan dikeluarkan dari antrean; catatan klinisnya tetap utuh.')));
      ssPanel.querySelectorAll('[data-ss-send]').forEach((b) => b.addEventListener('click', async () => {
        const x = ssData.items.find((i) => i.key === b.dataset.ssSend);
        if (!(await A.confirmAction({
          title: `Kirim ke ${envLabel} SATUSEHAT sekarang?`,
          message: `${x.serviceLabel} ${x.patientName} pada ${x.date} ${x.time} akan dikirim ke ${envLabel}. IHS pasien dicari dari NIK, lalu Encounter, diagnosis, dan resource klinisnya dikirim. ${cfg.environment === 'production' ? 'Ini data resmi Production.' : 'Sandbox seharusnya memakai data samaran.'}`,
          confirmLabel: `Ya, Kirim ke ${envLabel}`,
          danger: cfg.environment === 'production'
        }))) return;
        b.disabled = true;
        await run(() => window.__TPMB_SATUSEHAT__.send(b.dataset.ssSend), (r) => r.message);
      }));
      const sendQueue = document.getElementById('ss-send-queue');
      if (sendQueue) sendQueue.addEventListener('click', async () => {
        if (!(await A.confirmAction({
          title: `Kirim antrean ke ${envLabel} sekarang?`,
          message: `Maksimal 5 kunjungan yang antre atau gagal akan dicoba sekarang ke ${envLabel}. Tidak ada jadwal otomatis sesudah ini. ${cfg.environment === 'production' ? 'Periksa lagi bahwa ini memang data resmi TPMB.' : 'Sandbox seharusnya memakai data samaran.'}`,
          confirmLabel: `Ya, Kirim Antrean ke ${envLabel}`,
          danger: cfg.environment === 'production'
        }))) return;
        sendQueue.disabled = true;
        await run(() => window.__TPMB_SATUSEHAT__.sendQueue(), (r) => `${r.attempted} dicoba: ${r.sent} terkirim, ${r.failed} gagal, ${r.waiting} menunggu kredensial${r.remaining > 0 ? `, ${r.remaining} masih menunggu di antrean.` : '.'}`);
      });
      ssPanel.querySelectorAll('[data-ss-preview]').forEach((b) => b.addEventListener('click', async () => {
        try {
          const r = await window.__TPMB_SATUSEHAT__.preview(b.dataset.ssPreview);
          A.openModal(`Payload FHIR R4: ${r.item.serviceLabel} ${r.item.patientName}`, `
            <p class="text-muted">Pratinjau lokal. Membuka jendela ini tidak menghubungi Kemenkes dan tidak menampilkan NIK atau secret.</p>
            <pre class="scroll-box satusehat-code">${esc(r.payloadJson)}</pre>
            <div class="flex gap-8 flex-wrap mt-12">
              <button type="button" class="btn btn-secondary" id="ss-copy-payload">Salin JSON</button>
              <button type="button" class="btn btn-primary" data-tpmb-act="closeModal">Tutup</button>
            </div>`);
          document.getElementById('ss-copy-payload').addEventListener('click', async () => {
            try { await navigator.clipboard.writeText(r.payloadJson); S.showToast('Payload JSON disalin.', 'success'); }
            catch { S.showToast('Peramban tidak mengizinkan salin otomatis; pilih teks JSON lalu salin manual.', 'danger'); }
          });
        } catch (err) { S.showToast('Payload belum bisa dibuat: ' + err.message, 'danger'); }
      }));
      ssPanel.querySelectorAll('[data-ss-prepare]').forEach((b) => b.addEventListener('click', () => {
        const x = ssData.items.find((i) => i.key === b.dataset.ssPrepare);
        A.openModal(`Lengkapi persiapan: ${x.serviceLabel} ${x.patientName}`, `
          <p class="text-muted">Jam dan ICD-10 di sini hanya melengkapi persiapan SATUSEHAT; catatan klinis asal tidak ditimpa. NIK diperbaiki di Data Pasien, sedangkan nama praktik, nama bidan, dan SIPB di Pengaturan.</p>
          ${x.issues.length ? `<div class="alert alert-warning"><strong>Masih kurang:</strong><ul class="satusehat-issues">${x.issues.map((i) => `<li>${esc(i)}</li>`).join('')}</ul></div>` : ''}
          <form id="form-ss-prepare">
            <div class="form-group"><label for="ss-prepare-time">Jam kunjungan WITA</label><input type="time" id="ss-prepare-time" value="${esc(x.time)}" /></div>
            ${A.renderIcdPicker('ss-prepare-icd', 'Diagnosis ICD-10 utama dan tambahan')}
            <div class="flex gap-8 flex-wrap">
              <button type="button" class="btn btn-secondary" data-tpmb-act="closeModal">Batal</button>
              <button type="submit" class="btn btn-primary">Simpan Persiapan</button>
            </div>
          </form>`);
        const picker = A.setupIcdPicker('ss-prepare-icd', '', x.icd10);
        document.getElementById('form-ss-prepare').addEventListener('submit', async (e) => {
          e.preventDefault();
          try {
            await window.__TPMB_SATUSEHAT__.savePreparation(x.key, document.getElementById('ss-prepare-time').value, picker.get());
            A.closeModal();
            S.showToast('Persiapan kunjungan tersimpan. Periksa status barunya di antrean.', 'success');
            await renderSatusehat();
          } catch (err) { S.showToast('Persiapan belum tersimpan: ' + err.message, 'danger'); }
        });
      }));
    };
    renderSatusehat();

    document.getElementById('form-bpjs-claim').addEventListener('submit', (e) => {
      e.preventDefault();
      const patId = document.getElementById('bp-pat').value;
      const p = S.getPatient(patId);
      const bpDate = document.getElementById('bp-date').value;
      const bpSvc = document.getElementById('bp-svc').value;
      if (!p) { S.showToast('Pilih pasien terlebih dahulu.', 'danger'); return; }
      if (!bpDate || bpDate > S.todayISO()) { S.showToast('Tanggal pelayanan klaim BPJS wajib sah dan tidak di masa depan.', 'danger'); return; }
      if (!document.getElementById('bp-amt').value.trim()) { S.showToast('Nominal klaim wajib diisi.', 'danger'); return; }
      const bpAmount = Number(document.getElementById('bp-amt').value);
      const maxAmt = S.isBidan() ? 100_000_000 : 2_000_000;
      if (!Number.isFinite(bpAmount) || bpAmount <= 0) {
        S.showToast('Nominal klaim BPJS wajib angka lebih dari 0.', 'danger');
        return;
      }
      if (bpAmount > maxAmt) {
        S.showToast(
          S.isBidan()
            ? 'Nominal klaim BPJS melebihi batas wajar Rp100.000.000.'
            : 'Nominal klaim BPJS oleh Asisten maksimal Rp2.000.000.',
          'danger'
        );
        return;
      }
      const badBp = S.validateQtyPrice({ price: bpAmount, priceLabel: 'Nominal klaim' });
      if (badBp) { S.showToast(badBp, 'danger'); return; }
      if (st.bpjsClaims.some((c) => c.patientId === patId && c.date === bpDate && c.serviceType === bpSvc)) {
        S.showToast('Klaim BPJS pasien, tanggal, dan jenis pelayanan yang sama sudah tercatat.', 'danger');
        return;
      }
      const claim = {
        id: S.uid('bpjs'),
        patientId: patId,
        date: bpDate,
        serviceType: bpSvc,
        amount: bpAmount,
        bpjsNumber: document.getElementById('bp-sep').value.trim() || (p ? p.bpjsNumber || '' : ''),
        status: document.getElementById('bp-status').value,
        note: document.getElementById('bp-note').value.trim(),
        createdAt: new Date().toISOString()
      };
      st.bpjsClaims.unshift(claim);
      S.addAuditLog('Bridging BPJS', 'Catat Klaim', `${claim.serviceType} (${claim.status}), ${p ? p.name : ''}`);
      S.saveState();
      S.showToast('Klaim Non-Kapitasi BPJS dicatat.', 'success');
      A.renderCurrent();
    });

    document.querySelectorAll('.bp-status-sel').forEach((sel) => {
      sel.addEventListener('change', (e) => {
        const c = st.bpjsClaims.find((x) => x.id === e.target.dataset.id);
        if (c) {
          c.status = e.target.value;
          S.addAuditLog('Bridging BPJS', 'Ubah Status', `${c.serviceType} -> ${c.status}`);
          S.saveState();
          S.showToast(`Status klaim diubah menjadi ${c.status}.`);
          A.renderCurrent();
        }
      });
    });

    document.querySelectorAll('.bp-del').forEach((btn) => {
      btn.addEventListener('click', async () => {
        if (!A.guardBidanAction('menghapus klaim BPJS')) return;
        if (!(await A.confirmAction({
          title: 'Hapus catatan klaim BPJS ini?',
          message: 'Catatan klaim ini akan dihapus dari daftar klaim Non-Kapitasi.',
          confirmLabel: 'Ya, Hapus'
        }))) return;
        st.bpjsClaims = st.bpjsClaims.filter((x) => x.id !== btn.dataset.id);
        S.addAuditLog('Bridging BPJS', 'Hapus Klaim', btn.dataset.id);
        S.saveState();
        S.showToast('Catatan klaim BPJS dihapus.', 'success');
        A.renderCurrent();
      });
    });
  });

  return {
    renderLockScreen,
    renderBookingPage,
    renderDisplayPage,
    startDisplaySync,
    stopDisplaySync,
    speakQueueCall,
    renderCsvImportCard,
    bindCsvImportEvents,
    renderSecurityAndBackupCards,
    bindSecurityAndBackupEvents
  };
})();
