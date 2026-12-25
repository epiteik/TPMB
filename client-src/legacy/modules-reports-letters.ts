// @ts-nocheck
// Port setia dari aplikasi TPMB Pribadi (agy) berkas modules-reports-letters.js — lihat DATA-PLAN.md.
// Modul Laporan Bulanan (7 CSV) & Suite Surat Cetak Ber-Kop Praktik
(function () {
  const A = window.TPMB_APP;
  const S = window.TPMB_STORE;
  const REF = window.TPMB_REF;
  const esc = A.escapeHtml;
  const I = window.__TPMB_ICON__ || (() => '');

  // ==================== 7. LAPORAN BULANAN (7 BERKAS CSV) ====================
  let reportMonth = S.todayISO().slice(0, 7);

  // Helper murni untuk rekap dan baris CSV laporan ANC (K1–K6).
  function summarizeAncMonth(ancRecords, month) {
    const list = (Array.isArray(ancRecords) ? ancRecords : [])
      .filter((r) => r && String(r.date || '').startsWith(month));
    const counts = { K1: 0, K2: 0, K3: 0, K4: 0, K5: 0, K6: 0 };
    list.forEach((x) => {
      const lbl = String(x.visitLabel || '').trim().toUpperCase();
      if (Object.prototype.hasOwnProperty.call(counts, lbl)) counts[lbl]++;
    });
    const highRisk = list.filter((x) =>
      x.ksprScore !== '' && x.ksprScore !== null && x.ksprScore !== undefined && Number(x.ksprScore) >= 6
    ).length;
    return { list, total: list.length, counts, highRisk };
  }

  function buildAncCsvRows(ancList, getPatientFn) {
    const lookup = typeof getPatientFn === 'function' ? getPatientFn : () => null;
    return (Array.isArray(ancList) ? ancList : []).map((r) => {
      const p = lookup(r.patientId) || {};
      return [
        r.date || '', p.noRM || '', p.name || '', p.nik || '',
        r.visitLabel || '', r.gpa || '', r.ukWeeks ?? '', r.hpl || '',
        r.td || '', r.tfu ?? '', r.djj ?? '', r.lila ?? '',
        r.fe ?? '', r.ksprScore ?? '', r.ksprGroup || ''
      ];
    });
  }

  window.TPMB_REPORTS = { summarizeAncMonth, buildAncCsvRows };

  A.registerModule('laporan', (el) => {
    const st = S.getState();
    const inMonth = (d) => (d || '').startsWith(reportMonth);

    const ancSummary = summarizeAncMonth(st.ancRecords, reportMonth);
    const ancList = ancSummary.list;
    const ttList = ancList.filter((r) => r.tt);
    const delList = st.deliveries.filter((r) => inMonth(r.date));
    const nifasBayiList = st.nifasRecords.filter((r) => inMonth(r.date));
    const imunList = st.immunizations.filter((r) => inMonth(r.date));
    const kbList = st.kbRecords.filter((r) => inMonth(r.date));
    const labList = st.labRecords.filter((r) => inMonth(r.date));
    const bpjsList = (st.bpjsClaims || []).filter((r) => inMonth(r.date));
    const isBidan = S.isBidan();
    const monthRevenue = st.invoices
      .filter((inv) => inv.status === 'lunas' && inMonth(inv.date))
      .reduce((s, inv) => s + Number(inv.paidAmount || inv.total || 0), 0);
    const bpjsTotal = bpjsList.reduce((s, c) => s + Number(c.amount || 0), 0);

    // Nomor berikutnya dari format Pengaturan + register surat.
    const nextLetterNumber = () => S.nextLetterNumber(selectedLetterType);

    el.innerHTML = `
      <div class="card">
        <div class="card-header">
          <h2 class="card-title">Laporan Bulanan Puskesmas (7 Berkas Terpisah)</h2>
          <div class="flex items-center gap-8">
            <label class="u-strong" for="rep-month">Periode Bulan:</label>
            <input class="u-auto" type="month" id="rep-month" value="${esc(reportMonth)}" />
          </div>
        </div>

        <div class="grid-3 mb-12">
          <div class="stat-card">
            <div class="stat-label">1. Laporan ANC</div>
            <div class="stat-value">${ancSummary.total} kunjungan</div>
            <div class="text-muted">K1: ${ancSummary.counts.K1} • K2: ${ancSummary.counts.K2} • K3: ${ancSummary.counts.K3} • K4: ${ancSummary.counts.K4} • K5: ${ancSummary.counts.K5} • K6: ${ancSummary.counts.K6} • KRT/KRST: ${ancSummary.highRisk}</div>
            <button class="btn btn-sm btn-primary mt-8" id="dl-anc">${I('unduh')} Unduh CSV ANC</button>
          </div>

          <div class="stat-card">
            <div class="stat-label">2. Laporan Imunisasi TT</div>
            <div class="stat-value">${ttList.length} suntikan</div>
            <div class="text-muted">TT1–TT5 ibu hamil pada periode terpilih</div>
            <button class="btn btn-sm btn-primary mt-8" id="dl-tt">${I('unduh')} Unduh CSV TT</button>
          </div>

          <div class="stat-card">
            <div class="stat-label">3. Laporan Persalinan</div>
            <div class="stat-value">${delList.length} persalinan</div>
            <div class="text-muted">BBLR (&lt;2500g): ${delList.filter((x) => Number(x.bb) < 2500).length} • IMD: ${delList.filter((x) => x.imd).length}</div>
            <button class="btn btn-sm btn-primary mt-8" id="dl-persalinan">${I('unduh')} Unduh CSV Persalinan</button>
          </div>

          <div class="stat-card">
            <div class="stat-label">4. Laporan Bayi (BBL &amp; Imunisasi)</div>
            <div class="stat-value">${nifasBayiList.length + imunList.length} catatan</div>
            <div class="text-muted">Kontrol BBL: ${nifasBayiList.length} • Imunisasi: ${imunList.length}</div>
            <button class="btn btn-sm btn-primary mt-8" id="dl-bayi">${I('unduh')} Unduh CSV Bayi</button>
          </div>

          <div class="stat-card">
            <div class="stat-label">5. Laporan Pelayanan KB</div>
            <div class="stat-value">${kbList.length} akseptor</div>
            <div class="text-muted">Baru: ${kbList.filter((x) => x.acceptorStatus === 'Baru').length} • Lama: ${kbList.filter((x) => x.acceptorStatus === 'Lama').length}</div>
            <button class="btn btn-sm btn-primary mt-8" id="dl-kb">${I('unduh')} Unduh CSV KB</button>
          </div>

          <div class="stat-card">
            <div class="stat-label">6. Laporan Lab PMB</div>
            <div class="stat-value">${labList.length} tes lab</div>
            <div class="text-muted">Pendapatan Lunas Bulan Ini: <strong>${isBidan ? S.formatRupiah(monthRevenue) : 'Terbatas (Khusus Bidan)'}</strong></div>
            <button class="btn btn-sm btn-primary mt-8" id="dl-lab">${I('unduh')} Unduh CSV Lab</button>
          </div>
        </div>

        <div class="stat-card">
          <div class="flex justify-between items-center flex-wrap gap-8">
            <div>
              <div class="stat-label">7. Rekap Klaim Non-Kapitasi BPJS (${bpjsList.length} klaim)</div>
              <div class="text-muted">
                Pelayanan: ANC (${bpjsList.filter((c) => c.serviceType === 'ANC').length}) •
                KB (${bpjsList.filter((c) => c.serviceType === 'KB').length}) •
                Persalinan (${bpjsList.filter((c) => c.serviceType === 'Persalinan').length}) •
                IVA (${bpjsList.filter((c) => c.serviceType === 'IVA').length})
              </div>
              <div class="text-muted">
                Status: Dicatat (${bpjsList.filter((c) => c.status === 'Dicatat').length}) •
                Diajukan (${bpjsList.filter((c) => c.status === 'Diajukan').length}) •
                Disetujui (${bpjsList.filter((c) => c.status === 'Disetujui').length}) •
                Ditolak (${bpjsList.filter((c) => c.status === 'Ditolak').length})
                ${isBidan ? ` • Total Nominal: <strong>${S.formatRupiah(bpjsTotal)}</strong>` : ''}
              </div>
            </div>
            ${isBidan ? `<button class="btn btn-sm btn-secondary" id="dl-bpjs">${I('unduh')} Unduh CSV Klaim BPJS</button>` : '<span class="badge badge-muted">Unduh CSV klaim khusus Bidan</span>'}
          </div>
        </div>
      </div>

      <div class="card">
        <div class="card-header"><h2 class="card-title">Catat Hasil Lab PMB Tambahan (Masuk ke Laporan Lab)</h2></div>
        <form id="form-lab-quick" class="grid-4">
          <div class="form-group">
            ${A.renderPatientSearchField({ id: 'ql-pat', label: 'Pasien *', required: true })}
          </div>
          <div class="form-group"><label for="ql-date">Tanggal</label><input type="date" id="ql-date" required value="${S.todayISO()}" /></div>
          <div class="form-group"><label for="ql-test">Jenis Tes Lab</label>
            <select id="ql-test">
              <option value="Hemoglobin (Hb)">Hemoglobin (Hb)</option>
              <option value="Golongan Darah">Golongan Darah</option>
              <option value="Protein Urine">Protein Urine</option>
              <option value="Gula Darah Sewaktu (GDS)">Gula Darah Sewaktu (GDS)</option>
              <option value="HBsAg">HBsAg</option>
              <option value="Sifilis">Sifilis</option>
              <option value="HIV">HIV</option>
              <option value="Tes Kehamilan (Plano)">Tes Kehamilan (Plano)</option>
            </select>
          </div>
          <div class="form-group" id="ql-res-wrap"><label for="ql-res">Hasil *</label><input type="text" id="ql-res" required placeholder="-" /></div>
          <div class="form-group"><button type="submit" class="btn btn-secondary">+ Simpan Hasil Lab</button></div>
        </form>
      </div>
    `;

    document.getElementById('rep-month').addEventListener('change', (e) => {
      reportMonth = e.target.value || S.todayISO().slice(0, 7);
      A.renderCurrent();
    });

    const qlTestEl = document.getElementById('ql-test');
    const qlResWrap = document.getElementById('ql-res-wrap');
    const getLabDef = (name) => (REF.LAB_TESTS || []).find((t) => t.name === name);
    const syncQuickLabInput = () => {
      const def = getLabDef(qlTestEl.value);
      if (def && def.type === 'select' && Array.isArray(def.options)) {
        qlResWrap.innerHTML = `<label for="ql-res">Hasil *</label><select id="ql-res" required><option value="">-- Pilih hasil --</option>${def.options.map((opt) => `<option value="${esc(opt)}">${esc(opt)}</option>`).join('')}</select>`;
      } else {
        qlResWrap.innerHTML = `<label for="ql-res">Hasil *</label><input type="text" id="ql-res" required placeholder="-" />`;
      }
    };
    qlTestEl.addEventListener('change', syncQuickLabInput);
    syncQuickLabInput();

    document.getElementById('form-lab-quick').addEventListener('submit', (e) => {
      e.preventDefault();
      const qlPatId = document.getElementById('ql-pat').value;
      const qlPat = S.getPatient(qlPatId);
      const qlDate = document.getElementById('ql-date').value;
      const qlTest = qlTestEl.value;
      const def = getLabDef(qlTest);
      const qlResEl = document.getElementById('ql-res');
      const qlRes = qlResEl ? qlResEl.value.trim() : '';
      if (!qlPat) { S.showToast('Pilih pasien terlebih dahulu.', 'danger'); return; }
      if (!qlDate || qlDate > S.todayISO()) { S.showToast('Tanggal hasil lab wajib sah dan tidak di masa depan.', 'danger'); return; }
      if (qlPat.dob && qlDate < qlPat.dob) { S.showToast('Tanggal hasil lab tidak boleh sebelum tanggal lahir pasien.', 'danger'); return; }
      if (!qlRes) { S.showToast('Hasil tes wajib diisi.', 'danger'); return; }
      const qlNum = parseFloat(qlRes.replace(',', '.'));
      if (def && def.id === 'hb' && (!Number.isFinite(qlNum) || qlNum < 2 || qlNum > 25)) {
        S.showToast('Hasil Hemoglobin (Hb) tidak masuk akal (2–25 g/dL).', 'danger');
        return;
      }
      if (def && def.id === 'gds' && (!Number.isFinite(qlNum) || qlNum < 10 || qlNum > 1500)) {
        S.showToast('Hasil GDS tidak masuk akal (10–1500 mg/dL).', 'danger');
        return;
      }
      const dup = st.labRecords.some((r) =>
        r.patientId === qlPatId && r.date === qlDate &&
        ((def && r.testId === def.id) || r.testName === qlTest));
      if (dup) {
        S.showToast('Hasil lab pasien, tes, dan tanggal yang sama sudah tercatat.', 'danger');
        return;
      }
      // Penanda sama aturan deteksi otomatis layar Lab PMB, supaya
      // hasil abnormal tidak tercatat Normal.
      const qlAbnormal =
        (qlTest === 'Hemoglobin (Hb)' && qlNum < 11.0) ||
        (qlTest === 'Gula Darah Sewaktu (GDS)' && qlNum >= 140) ||
        (qlTest === 'Protein Urine' && qlRes !== 'Negatif') ||
        (['HBsAg', 'Sifilis', 'HIV'].includes(qlTest) && qlRes === 'Reaktif');
      st.labRecords.unshift({
        id: S.uid('lab'),
        patientId: qlPatId,
        date: qlDate,
        testId: def ? def.id : '',
        testName: qlTest,
        result: qlRes,
        unit: def ? (def.unit || '') : '',
        refValue: def ? (def.ref || '') : '',
        flag: qlAbnormal ? 'Abnormal / Perlu Perhatian' : 'Normal'
      });
      S.addAuditLog('Lab PMB', 'Tambah Cepat', `${qlTest}: ${qlRes}`);
      S.saveState();
      S.showToast('Hasil Lab PMB dicatat.', 'success');
      A.renderCurrent();
    });

    // 1. CSV ANC
    document.getElementById('dl-anc').addEventListener('click', () => {
      const headers = ['Tanggal', 'No RM', 'Nama Ibu', 'NIK', 'Kunjungan', 'GPA', 'UK (mgg)', 'HPL', 'TD', 'TFU (cm)', 'DJJ', 'LILA (cm)', 'Fe (tab)', 'Skor KSPR', 'Kelompok Risiko'];
      const rows = buildAncCsvRows(ancList, S.getPatient);
      S.downloadCSV(`Laporan_Bulanan_ANC_${reportMonth}.csv`, headers, rows);
    });

    // 2. CSV TT
    document.getElementById('dl-tt').addEventListener('click', () => {
      const headers = ['Tanggal', 'No RM', 'Nama Ibu', 'NIK', 'Status TT', 'Kunjungan ANC'];
      const rows = ttList.map((r) => {
        const p = S.getPatient(r.patientId) || {};
        return [r.date, p.noRM || '', p.name || '', p.nik || '', r.tt, r.visitLabel];
      });
      S.downloadCSV(`Laporan_Bulanan_TT_${reportMonth}.csv`, headers, rows);
    });

    // 3. CSV Persalinan
    document.getElementById('dl-persalinan').addEventListener('click', () => {
      const headers = ['Tanggal', 'Jam', 'No RM Ibu', 'Nama Ibu', 'Jenis Persalinan', 'Nama Bayi', 'JK', 'BB (g)', 'PB (cm)', 'APGAR', 'IMD', 'Vit K1', 'Hb0'];
      const rows = delList.map((r) => {
        const p = S.getPatient(r.patientId) || {};
        return [r.date, r.time, p.noRM || '', p.name || '', r.deliveryType, r.babyName, r.babySex, r.bb, r.pb, r.apgar, r.imd ? 'Ya' : 'Tidak', r.vitK1 ? 'Ya' : 'Tidak', r.hb0 ? 'Ya' : 'Tidak'];
      });
      S.downloadCSV(`Laporan_Bulanan_Persalinan_${reportMonth}.csv`, headers, rows);
    });

    // 4. CSV Bayi (BBL + Imunisasi)
    document.getElementById('dl-bayi').addEventListener('click', () => {
      const headers = ['Tanggal', 'Jenis Layanan', 'No RM', 'Nama Pasien/Bayi', 'Detail Pemeriksaan / Vaksin', 'Batch / Keterangan'];
      const rows = [];
      nifasBayiList.forEach((r) => {
        const p = S.getPatient(r.patientId) || {};
        rows.push([r.date, `BBL (${r.stage})`, p.noRM || '', r.bbl?.name || p.name || '', `BB ${r.bbl?.bb || '-'}g, PB ${r.bbl?.pb || '-'}cm, Suhu ${r.bbl?.temp || '-'}C`, `Ikterus: ${r.bbl?.ikterus || '-'}, Tali Pusat: ${r.bbl?.cord || '-'}`]);
      });
      imunList.forEach((im) => {
        const p = S.getPatient(im.patientId) || {};
        const vacStr = im.vaccines.map((v) => `${v.name} [${v.batch || '-'}]`).join('; ');
        rows.push([im.date, 'Imunisasi', p.noRM || '', p.name || '', vacStr, im.note || '']);
      });
      S.downloadCSV(`Laporan_Bulanan_Bayi_${reportMonth}.csv`, headers, rows);
    });

    // 5. CSV KB
    document.getElementById('dl-kb').addEventListener('click', () => {
      const headers = ['Tanggal', 'No RM', 'Nama Akseptor', 'Status Akseptor', 'Jenis Tindakan', 'Metode KB', 'TD', 'BB (kg)', 'WHO MEC Kat', 'Tanggal Kembali'];
      const rows = kbList.map((r) => {
        const p = S.getPatient(r.patientId) || {};
        return [r.date, p.noRM || '', p.name || '', r.acceptorStatus, r.actionType, r.method, r.td, r.bb, r.mecCategory, r.nextVisitDate];
      });
      S.downloadCSV(`Laporan_Bulanan_KB_${reportMonth}.csv`, headers, rows);
    });

    // 6. CSV Lab
    document.getElementById('dl-lab').addEventListener('click', () => {
      const headers = ['Tanggal', 'No RM', 'Nama Pasien', 'Jenis Pemeriksaan Lab', 'Hasil', 'Nilai Rujukan', 'Status', 'Catatan'];
      const rows = labList.map((r) => {
        const p = S.getPatient(r.patientId) || {};
        return [r.date, p.noRM || '', p.name || '', r.testName, r.unit ? `${r.result} ${r.unit}` : r.result, r.refValue || '-', r.flag || 'Normal', r.notes || ''];
      });
      S.downloadCSV(`Laporan_Bulanan_Lab_${reportMonth}.csv`, headers, rows);
    });

    // 7. CSV Klaim Non-Kapitasi BPJS
    document.getElementById('dl-bpjs')?.addEventListener('click', () => {
      const headers = ['Tanggal', 'No RM', 'Nama Pasien', 'No BPJS/SEP', 'Jenis Pelayanan', 'Nominal', 'Status', 'Catatan'];
      const rows = bpjsList.map((c) => {
        const p = S.getPatient(c.patientId) || {};
        return [c.date, p.noRM || '', p.name || '', c.bpjsNumber || '', c.serviceType, isBidan ? c.amount : 'Terbatas', c.status, c.note || ''];
      });
      S.downloadCSV(`Laporan_Klaim_BPJS_${reportMonth}.csv`, headers, rows);
    });
  });

  // ==================== 8. SUITE SURAT CETAK BER-KOP PRAKTIK ====================
  let selectedLetterType = 'skl';

  A.registerModule('surat', (el) => {
    const st = S.getState();
    const pid = A.getSelectedPatientId();
    const patient = S.getPatient(pid);
    const set = st.settings;

    const letterTypes = [
      { id: 'skl', label: '1. Surat Keterangan Lahir (SKL)' },
      { id: 'hamil', label: '2. Surat Keterangan Hamil' },
      { id: 'cuti', label: '3. Surat Cuti Melahirkan' },
      { id: 'imunisasi', label: '4. Sertifikat Imunisasi' },
      { id: 'consent', label: '5. Informed Consent Kebidanan' },
      { id: 'resume', label: '6. Resume Medis' },
      { id: 'rujukan', label: '7. Surat Rujukan' }
    ];

    // Nomor berikutnya dari format Pengaturan + register surat.
    const nextLetterNumber = () => S.nextLetterNumber(selectedLetterType);

    el.innerHTML = `
      ${A.renderPatientSelector()}
      <div class="card no-print">
        <div class="card-header">
          <h2 class="card-title">Pilih Jenis Surat Keterangan / Dokumen Resmi</h2>
          <button class="btn btn-primary" id="btn-print-letter" ${!patient ? 'disabled' : ''}>${I('cetak')} Cetak / Simpan PDF (window.print)</button>
        </div>
        <div class="grid-3">
          <div class="form-group">
            <label for="let-type">Jenis Surat</label>
            <select id="let-type">
              ${letterTypes.map((t) => `<option value="${esc(t.id)}" ${t.id === selectedLetterType ? 'selected' : ''}>${esc(t.label)}</option>`).join('')}
            </select>
          </div>
          <div class="form-group">
            <label for="let-num">Nomor Surat</label>
            <input type="text" id="let-num" value="${esc(nextLetterNumber())}" />
          </div>
          <div class="form-group">
            <label for="let-extra">Keterangan Tambahan / Tujuan Rujukan</label>
            <input type="text" id="let-extra" placeholder="Misal: RSUD / Instansi / Tindakan" />
          </div>
        </div>
      </div>

      ${!patient ? '<div class="alert alert-info">Pilih pasien di atas untuk mengisi surat otomatis dari data pasien &amp; kunjungan.</div>' : `
        <div id="letter-preview-wrap"></div>
      `}
    `;

    document.getElementById('let-type').addEventListener('change', (e) => {
      selectedLetterType = e.target.value;
      // Nomor mengikuti format + jenis, kecuali sudah diedit manual.
      const numInput = document.getElementById('let-num');
      if (numInput && !numInput.dataset.manual) numInput.value = nextLetterNumber();
      if (patient) renderLetterPreview();
    });

    if (!patient) return;

    const numEl = document.getElementById('let-num');
    const extraEl = document.getElementById('let-extra');
    numEl.addEventListener('input', () => { numEl.dataset.manual = '1'; renderLetterPreview(); });
    extraEl.addEventListener('input', renderLetterPreview);

    function buildLetterHtml() {
      const letterNum = numEl.value.trim();
      const extra = extraEl.value.trim();
      const latestAnc = st.ancRecords.find((r) => r.patientId === patient.id);
      const latestDel = st.deliveries.find((r) => r.patientId === patient.id);
      const latestVisit = st.visits.find((v) => v.patientId === patient.id);
      const imuns = st.immunizations.filter((i) => i.patientId === patient.id);

      const kop = A.buildKopHtml();
      const sign = A.buildSignatureHtml();

      let title = '';
      let body = '';

      if (selectedLetterType === 'skl') {
        title = 'SURAT KETERANGAN LAHIR';
        body = `
          <p>Yang bertanda tangan di bawah ini menerangkan bahwa telah lahir seorang bayi di ${esc(set.practiceName)} dengan data sebagai berikut:</p>
          <table class="letter-table">
            <tr><td width="180">Nama Bayi</td><td>: <strong>${esc(latestDel?.babyName || 'By. Ny. ' + patient.name)}</strong></td></tr>
            <tr><td>Jenis Kelamin</td><td>: ${latestDel?.babySex === 'L' ? 'Laki-laki' : latestDel?.babySex === 'P' ? 'Perempuan' : '-'}</td></tr>
            <tr><td>Tanggal / Jam Lahir</td><td>: ${latestDel ? `${S.formatDateID(latestDel.date)} pukul ${esc(latestDel.time)} WITA` : '-'}</td></tr>
            <tr><td>Berat / Panjang Lahir</td><td>: ${latestDel ? `${esc(latestDel.bb)} gram / ${esc(latestDel.pb)} cm` : '-'}</td></tr>
            <tr><td>Nama Ibu</td><td>: ${esc(patient.name)} (NIK: ${esc(patient.nik || '-')})</td></tr>
            <tr><td>Nama Ayah / Suami</td><td>: ${esc(patient.spouseName || '-')}</td></tr>
            <tr><td>Alamat</td><td>: ${esc(patient.address || '-')}</td></tr>
          </table>
          <p>Demikian surat keterangan lahir ini dibuat dengan sebenarnya untuk digunakan sebagaimana mestinya.</p>
        `;
      } else if (selectedLetterType === 'hamil') {
        title = 'SURAT KETERANGAN HAMIL';
        body = `
          <p>Yang bertanda tangan di bawah ini menerangkan bahwa pasien berikut benar sedang dalam masa kehamilan berdasarkan pemeriksaan kebidanan:</p>
          <table class="letter-table">
            <tr><td width="180">Nama / No. RM</td><td>: <strong>${esc(patient.name)}</strong> (${esc(patient.noRM)})</td></tr>
            <tr><td>Usia / Tgl Lahir</td><td>: ${S.calcAgeYears(patient.dob)} tahun (${S.formatDateID(patient.dob)})</td></tr>
            <tr><td>Alamat</td><td>: ${esc(patient.address || '-')}</td></tr>
            <tr><td>Status Obstetri</td><td>: ${esc(latestAnc?.gpa || '-')}</td></tr>
            <tr><td>Usia Kehamilan</td><td>: ${esc(latestAnc?.ukWeeks || '-')} minggu</td></tr>
            <tr><td>Hari Perkiraan Lahir (HPL)</td><td>: <strong>${S.formatDateID(latestAnc?.hpl)}</strong></td></tr>
          </table>
          <p>Demikian surat keterangan hamil ini diberikan untuk dipergunakan sesuai keperluan${extra ? ` (${esc(extra)})` : ''}.</p>
        `;
      } else if (selectedLetterType === 'cuti') {
        title = 'SURAT KETERANGAN CUTI MELAHIRKAN';
        // HPL wajib YYYY-MM-DD sah (anti rollover); rusak/kosong =
        // hari ini WITA. Hitung UTC tengah malam agar dini hari
        // WITA tidak meleset sehari dan tidak pernah RangeError.
        const rawHpl = String(latestAnc?.hpl || '').trim();
        const hplOk = /^\d{4}-\d{2}-\d{2}$/.test(rawHpl)
          && !isNaN(new Date(rawHpl + 'T00:00:00Z').getTime())
          && new Date(rawHpl + 'T00:00:00Z').toISOString().slice(0, 10) === rawHpl;
        const hplMs = new Date((hplOk ? rawHpl : S.todayISO()) + 'T00:00:00Z').getTime();
        const startCuti = new Date(hplMs - 45 * 86400000).toISOString().slice(0, 10);
        const endCuti = new Date(hplMs + 45 * 86400000).toISOString().slice(0, 10);
        body = `
          <p>Yang bertanda tangan di bawah ini menerangkan bahwa:</p>
          <table class="letter-table">
            <tr><td width="180">Nama / No. RM</td><td>: <strong>${esc(patient.name)}</strong> (${esc(patient.noRM)})</td></tr>
            <tr><td>Instansi / Keterangan</td><td>: ${esc(extra || '-')}</td></tr>
            <tr><td>Usia Kehamilan Saat Ini</td><td>: ${esc(latestAnc?.ukWeeks || '-')} minggu</td></tr>
            <tr><td>Taksiran Persalinan (HPL)</td><td>: ${S.formatDateID(latestAnc?.hpl)}</td></tr>
          </table>
          <p>Berdasarkan kondisi kehamilan tersebut, yang bersangkutan memerlukan istirahat / <strong>Cuti Melahirkan</strong> selama 3 (tiga) bulan terhitung mulai tanggal <strong>${S.formatDateID(startCuti)}</strong> sampai dengan <strong>${S.formatDateID(endCuti)}</strong>.</p>
        `;
      } else if (selectedLetterType === 'imunisasi') {
        title = 'SERTIFIKAT IMUNISASI';
        const rows = [];
        imuns.forEach((im) => {
          im.vaccines.forEach((v) => {
            rows.push(`<tr><td>${S.formatDateID(im.date)}</td><td>${esc(v.name)}</td><td>${esc(v.batch || '-')}</td></tr>`);
          });
        });
        body = `
          <p>Diberikan kepada anak:</p>
          <table class="letter-table">
            <tr><td width="180">Nama Anak / No. RM</td><td>: <strong>${esc(patient.name)}</strong> (${esc(patient.noRM)})</td></tr>
            <tr><td>Tanggal Lahir / JK</td><td>: ${S.formatDateID(patient.dob)} / ${patient.sex === 'L' ? 'Laki-laki' : 'Perempuan'}</td></tr>
            <tr><td>Nama Orang Tua</td><td>: ${esc(patient.spouseName || '-')}</td></tr>
          </table>
          <p>Telah mendapatkan pelayanan imunisasi sebagai berikut:</p>
          <table>
            <thead><tr><th>Tanggal</th><th>Jenis Vaksin</th><th>Nomor Batch</th></tr></thead>
            <tbody>${rows.length ? rows.join('') : '<tr><td colspan="3">Belum ada data imunisasi tercatat.</td></tr>'}</tbody>
          </table>
        `;
      } else if (selectedLetterType === 'consent') {
        title = 'INFORMED CONSENT (PERSETUJUAN TINDAKAN KEBIDANAN)';
        body = `
          <p>Saya yang bertanda tangan di bawah ini:</p>
          <table class="letter-table">
            <tr><td width="180">Nama Pasien / Wali</td><td>: <strong>${esc(patient.name)}</strong> / ${esc(patient.spouseName || '-')}</td></tr>
            <tr><td>No. RM / Tgl Lahir</td><td>: ${esc(patient.noRM)} / ${S.formatDateID(patient.dob)}</td></tr>
            <tr><td>Alamat</td><td>: ${esc(patient.address || '-')}</td></tr>
          </table>
          <p>Menyatakan telah mendapat penjelasan yang cukup dari Bidan mengenai tujuan, manfaat, risiko, dan alternatif tindakan kebidanan: <strong>${esc(extra || 'Pelayanan Kebidanan / KB / Persalinan / Imunisasi')}</strong>, dan dengan ini menyatakan <strong>SETUJU</strong> untuk dilakukan tindakan tersebut.</p>
          <div style="display:flex; justify-content:space-between; margin-top:28px;">
            <div style="text-align:center; width:200px;">Pasien / Keluarga,<div style="margin-top:50px;">( ${esc(patient.name)} )</div></div>
            <div style="text-align:center; width:200px;">Saksi,<div style="margin-top:50px;">( ${esc(patient.spouseName || '....................')} )</div></div>
          </div>
        `;
      } else if (selectedLetterType === 'resume') {
        title = 'RESUME MEDIS PASIEN (PERMENKES 24/2022)';
        body = `
          <table class="letter-table">
            <tr><td width="180">Nama / No. RM</td><td>: <strong>${esc(patient.name)}</strong> (${esc(patient.noRM)})</td></tr>
            <tr><td>Tanggal Kunjungan</td><td>: ${latestVisit ? S.formatDateID(latestVisit.date) : S.formatDateID(S.todayISO())}</td></tr>
            <tr><td>Alergi</td><td>: ${esc(patient.allergies || 'Tidak ada')}</td></tr>
            <tr><td>Keluhan (S)</td><td>: ${esc(latestVisit?.subjective || '-')}</td></tr>
            <tr><td>Pemeriksaan &amp; TTV (O)</td><td>: TD ${esc(latestVisit?.ttv?.sys || '-')}/${esc(latestVisit?.ttv?.dia || '-')}, N ${esc(latestVisit?.ttv?.hr || '-')}, S ${esc(latestVisit?.ttv?.temp || '-')}°C. ${esc(latestVisit?.objective || '')}</td></tr>
            <tr><td>Diagnosis / ICD-10 (A)</td><td>: ${(latestVisit?.icd10 || []).map((c) => `${esc(c.code)} ${esc(c.name)}`).join('; ')} ${esc(latestVisit?.assessment || '')}</td></tr>
            <tr><td>Terapi &amp; Rencana (P)</td><td>: ${esc(latestVisit?.plan || '-')}</td></tr>
            <tr><td>Obat / Resep</td><td>: ${(latestVisit?.rxItems || []).map((r) => `${esc(r.name)} (${esc(r.qty)})`).join(', ') || '-'}</td></tr>
          </table>
        `;
      } else if (selectedLetterType === 'rujukan') {
        title = 'SURAT RUJUKAN PASIEN';
        body = `
          <p>Kepada Yth. Dokter / Bagian Obstetri &amp; Anak di <strong>${esc(extra || 'RSUD / FKRTL Tujuan')}</strong></p>
          <p>Mohon pemeriksaan dan penanganan lebih lanjut terhadap pasien berikut:</p>
          <table class="letter-table">
            <tr><td width="180">Nama / No. RM</td><td>: <strong>${esc(patient.name)}</strong> (${esc(patient.noRM)})</td></tr>
            <tr><td>Usia / NIK</td><td>: ${S.calcAgeYears(patient.dob)} tahun / ${esc(patient.nik || '-')}</td></tr>
            <tr><td>Kategori / No. BPJS</td><td>: ${esc(patient.category)} / ${esc(patient.bpjsNumber || '-')}</td></tr>
            <tr><td>Anamnesis &amp; TTV</td><td>: ${esc(latestVisit?.subjective || '-')} (TD: ${esc(latestVisit?.ttv?.sys || '-')}/${esc(latestVisit?.ttv?.dia || '-')})</td></tr>
            <tr><td>Diagnosis Sementara</td><td>: ${(latestVisit?.icd10 || []).map((c) => `${esc(c.code)} ${esc(c.name)}`).join('; ')} ${latestAnc ? `ANC ${esc(latestAnc.visitLabel)} KSPR Skor ${esc(latestAnc.ksprScore)} (${esc(latestAnc.ksprGroup)})` : ''}</td></tr>
            <tr><td>Terapi Awal Diberikan</td><td>: ${esc(latestVisit?.plan || '-')}</td></tr>
          </table>
          <p>Atas kerja sama dan bantuannya kami ucapkan terima kasih.</p>
        `;
      }

      return `
        <div class="letter-sheet">
          ${kop}
          <div class="letter-title">${title}</div>
          <div class="letter-num">Nomor: ${esc(letterNum)}</div>
          ${body}
          ${sign}
        </div>
      `;
    }

    function renderLetterPreview() {
      document.getElementById('letter-preview-wrap').innerHTML = buildLetterHtml();
    }

    renderLetterPreview();

    document.getElementById('btn-print-letter').addEventListener('click', async (ev) => {
      const printBtn = ev.currentTarget;
      if (printBtn.disabled) return;
      printBtn.disabled = true;
      try {
      const number = numEl.value.trim();
      if (!number) { S.showToast('Nomor surat wajib diisi.', 'danger'); return; }
      const existing = (st.letters || []).find(
        (l) => String(l.number || '').trim().toLowerCase() === number.toLowerCase());
      const sameLetter = existing && existing.patientId === patient.id
        && existing.type === selectedLetterType;
      if (existing && !sameLetter) {
        S.showToast(`Nomor surat ${number} sudah dipakai surat lain. Pakai nomor berikutnya: ${nextLetterNumber()}`, 'danger');
        return;
      }
      // Cetak pertama mencatat register; cetak ulang tidak mengganda.
      // Tunggu simpan server SEBELUM cetak: gagal = batal + rollback.
      if (!existing) {
        const before = Array.isArray(st.letters) ? st.letters.slice() : undefined;
        st.letters = st.letters || [];
        st.letters.unshift({
          id: S.uid('surat'), type: selectedLetterType, number,
          patientId: patient.id, date: S.todayISO(), extra: extraEl.value.trim(),
        });
        S.saveState();
        const flushed = window.__TPMB_FLUSH_SAVE__
          ? await window.__TPMB_FLUSH_SAVE__().catch(() => false) : true;
        if (!flushed) {
          st.letters = before;
          if (typeof window.__TPMB_REPLACE_PENDING__ === 'function') window.__TPMB_REPLACE_PENDING__(JSON.stringify(st));
          S.showToast('Surat belum tersimpan ke layanan, cetak dibatalkan. Periksa koneksi/sesi lalu coba lagi.', 'danger');
          return;
        }
      }
      document.getElementById('print-area').innerHTML = buildLetterHtml();
      S.printWithToast('surat keterangan');
      } finally { printBtn.disabled = false; }
    });
  });
})();
