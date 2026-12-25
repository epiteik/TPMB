// @ts-nocheck
// Port setia dari aplikasi TPMB Pribadi (agy) berkas modules-clinical.js — lihat DATA-PLAN.md.
// Modul Klinis: Workstation SOAP, ANC 10T+KSPR, Persalinan+Partograf, Nifas+BBL
(function () {
  const A = window.TPMB_APP;
  const S = window.TPMB_STORE;
  const R = window.TPMB_REF;
  const esc = A.escapeHtml;
  const I = window.__TPMB_ICON__ || (() => '');

  // ==================== 1. WORKSTATION PEMERIKSAAN TERPADU (SOAP) ====================
  let wsRxItems = [];
  let wsRxPatientId = '';
  if (A.onPatientChange) {
    A.onPatientChange(() => {
      wsRxItems = [];
      partografRows = [];
    });
  }

  A.registerModule('workstation', (el) => {
    const st = S.getState();
    const pid = A.getSelectedPatientId();
    if (pid !== wsRxPatientId) {
      wsRxItems = [];
      wsRxPatientId = pid;
    }
    const patient = S.getPatient(pid);
    const patVisits = st.visits.filter((v) => v.patientId === pid);
    const queueCtx = A.getPendingQueueExam ? A.getPendingQueueExam(pid) : null;
    const liveQueue = queueCtx ? st.queues.find((x) => x.id === queueCtx.queueId) : null;
    const queueAlreadyBilled = Boolean(liveQueue ? liveQueue.billed : queueCtx && queueCtx.billed);
    const normSvc = (s) => String(s || '').trim().toLowerCase();
    let selectedTariffVal = '';
    let fallbackQueueOpt = '';
    if (queueCtx && queueCtx.serviceName && !queueAlreadyBilled) {
      const targetName = normSvc(queueCtx.serviceName);
      const targetPrice = Number(queueCtx.servicePrice || 0);
      let matchedTariff = st.settings.tariffs.find((t) => normSvc(t.name) === targetName && Number(t.price) === targetPrice);
      if (!matchedTariff && !(targetPrice > 0)) {
        matchedTariff = st.settings.tariffs.find((t) => normSvc(t.name) === targetName);
      }
      if (matchedTariff) {
        selectedTariffVal = matchedTariff.id;
      } else {
        selectedTariffVal = '__queue__';
        fallbackQueueOpt = `<option value="__queue__" data-price="${esc(targetPrice)}" data-name="${esc(queueCtx.serviceName)}" selected>${esc(queueCtx.serviceName)} (${S.formatRupiah(targetPrice)}) — dari Antrean</option>`;
      }
    }

    el.innerHTML = `
      ${A.renderPatientSelector()}
      ${!patient ? '<div class="alert alert-info">Pilih pasien di atas untuk memulai pemeriksaan SOAP.</div>' : `
        <form id="form-soap">
          <div class="card">
            <div class="card-header">
              <h2 class="card-title">1. Tanda-Tanda Vital (TTV) &amp; Antropometri</h2>
              <button type="button" class="btn btn-sm btn-secondary" id="btn-copy-ttv">+ Salin ke Objective (O)</button>
            </div>
            <div class="grid-4">
              <div class="form-group"><label for="ttv-sys">TD Sistolik (mmHg)</label><input type="number" id="ttv-sys" placeholder="-" /></div>
              <div class="form-group"><label for="ttv-dia">TD Diastolik (mmHg)</label><input type="number" id="ttv-dia" placeholder="-" /></div>
              <div class="form-group"><label for="ttv-hr">Nadi (x/menit)</label><input type="number" id="ttv-hr" placeholder="-" /></div>
              <div class="form-group"><label for="ttv-rr">Laju Napas / RR (x/mnt)</label><input type="number" id="ttv-rr" placeholder="-" /></div>
              <div class="form-group"><label for="ttv-temp">Suhu (°C)</label><input type="number" step="0.1" id="ttv-temp" placeholder="-" /></div>
              <div class="form-group"><label for="ttv-spo2">SpO2 (%)</label><input type="number" id="ttv-spo2" placeholder="-" /></div>
              <div class="form-group"><label for="ttv-bb">Berat Badan (kg)</label><input type="number" step="0.1" id="ttv-bb" placeholder="-" /></div>
              <div class="form-group"><label for="ttv-tb">Tinggi Badan (cm)</label><input type="number" step="0.1" id="ttv-tb" placeholder="-" /></div>
              <div class="form-group"><label for="ttv-imt">IMT (Otomatis)</label><input class="input-readonly" type="text" id="ttv-imt" readonly placeholder="-" /></div>
              <div class="form-group"><label for="ttv-lila">LILA (cm)</label><input type="number" step="0.1" id="ttv-lila" placeholder="-" /></div>
              <div class="form-group">
                <label for="ws-tariff">Layanan / Tarif Konsultasi</label>
                <select id="ws-tariff">
                  <option value="">-- Tanpa Tarif Jasa --</option>
                  ${fallbackQueueOpt}
                  ${st.settings.tariffs.map((t) => `<option value="${esc(t.id)}" data-price="${esc(t.price)}" data-name="${esc(t.name)}" ${t.id === selectedTariffVal ? 'selected' : ''}>${esc(t.name)} (${S.formatRupiah(t.price)})</option>`).join('')}
                </select>
                ${queueCtx && queueCtx.serviceName
                  ? (queueAlreadyBilled
                    ? `<p class="text-muted mt-8">Layanan antrean (${esc(queueCtx.serviceName)}) sudah ditagihkan ke Kasir.</p>`
                    : `<p class="text-muted mt-8">Layanan dibawa dari antrean (${esc(queueCtx.serviceName)}). Tetap bisa diubah sebelum simpan.</p>`)
                  : ''}
              </div>
              <div class="form-group">
                <label for="ws-allergy">Catatan Alergi Pasien</label>
                <input type="text" id="ws-allergy" value="${esc(patient.allergies || '')}" placeholder="Kosong jika tidak ada" />
              </div>
            </div>
          </div>

          <div class="card">
            <div class="card-header">
              <h2 class="card-title">2. Lembar SOAP &amp; Koding ICD-10</h2>
            </div>
            <div class="grid-2">
              <div class="form-group">
                <label for="soap-s">S: Subjective (Keluhan Utama &amp; Riwayat)</label>
                <textarea id="soap-s" required placeholder="Keluhan pasien..."></textarea>
              </div>
              <div class="form-group">
                <label for="soap-o">O: Objective (Pemeriksaan Fisik)</label>
                <textarea id="soap-o" placeholder="Hasil pemeriksaan fisik..."></textarea>
              </div>
            </div>

            <div class="grid-2">
              ${A.renderIcdPicker('soap-icd', 'A: Assessment, Diagnosis ICD-10')}
              <div class="form-group">
                <label for="soap-a">A: Catatan Diagnosa Tambahan</label>
                <textarea id="soap-a" placeholder="Diagnosa kerja / kebidanan..."></textarea>
              </div>
            </div>

            <div class="form-group">
              <label for="soap-p">P: Plan (Tindakan, Edukasi &amp; Rencana Tindak Lanjut)</label>
              <textarea id="soap-p" placeholder="Rencana terapi, edukasi, jadwal kontrol..."></textarea>
            </div>
          </div>

          <div class="card">
            <div class="card-header">
              <h2 class="card-title">3. E-Resep &amp; Alur Farmasi / Kasir</h2>
              <label class="flex items-center gap-8 u-check-inline">
                <input type="checkbox" id="rx-external-mode" />
                Mode Resep Luar (Cetak resep tanpa potong stok &amp; tanpa tagihan obat)
              </label>
            </div>

            <div class="grid-4">
              <div class="form-group autocomplete-wrap">
                <label for="rx-name">Pilih Obat dari Katalog / Stok (ketik untuk mencari)</label>
                <input type="text" id="rx-name" placeholder="Ketik nama obat dari katalog…" autocomplete="off" />
                <div id="rx-dropdown" class="autocomplete-list hidden"></div>
                ${S.isBidan() ? '<button type="button" class="btn btn-sm btn-secondary mt-8" id="btn-quick-add-drug-rx">+ Tambah obat baru ke katalog</button>' : ''}
              </div>
              <div class="form-group">
                <label for="rx-dose">Aturan Pakai / Dosis</label>
                <input type="text" id="rx-dose" placeholder="Misal: 3x1 sesudah makan" />
              </div>
              <div class="form-group">
                <label for="rx-qty">Jumlah</label>
                <input type="number" id="rx-qty" min="1" value="" placeholder="-" />
              </div>
              <div class="form-group u-form-foot">
                <input type="hidden" id="rx-price" value="0" />
                <button type="button" class="btn btn-secondary u-full" id="btn-add-rx">+ Tambah ke Resep</button>
              </div>
            </div>

            <div id="rx-items-wrap" class="mt-8"></div>

            <div class="flex flex-wrap gap-12 mt-16">
              <button type="submit" class="btn btn-primary">Simpan SOAP &amp; Kirim Tagihan ke Kasir</button>
              <button type="button" class="btn btn-secondary" id="btn-print-rx">${I('cetak')} Cetak Resep Sekarang</button>
            </div>
          </div>
        </form>

        <div class="card">
          <div class="card-header">
            <h2 class="card-title">Riwayat Kunjungan SOAP (${patVisits.length})</h2>
          </div>
          ${patVisits.length === 0 ? '<p class="text-muted">Belum ada catatan SOAP untuk pasien ini.</p>' : `
            <div class="table-wrap">
              <table>
                <thead><tr><th>Tanggal</th><th>TTV</th><th>SOAP &amp; ICD-10</th><th>Resep</th></tr></thead>
                <tbody>
                  ${patVisits.map((v) => `<tr>
                    <td><strong>${S.formatDateID(v.date)}</strong><br/><span class="text-muted">${esc(v.time || '')}</span></td>
                    <td>TD: ${esc(v.ttv?.sys || '-')}/${esc(v.ttv?.dia || '-')}<br/>N: ${esc(v.ttv?.hr || '-')} • S: ${esc(v.ttv?.temp || '-')}°C<br/>BB: ${esc(v.ttv?.bb || '-')} kg • IMT: ${esc(v.ttv?.imt || '-')}</td>
                    <td>
                      <strong>S:</strong> ${esc(v.subjective)}<br/>
                      <strong>O:</strong> ${esc(v.objective || '-')}<br/>
                      <strong>A:</strong> ${A.icdBadgesHtml(v.icd10)} ${esc(v.assessment || '')}<br/>
                      <strong>P:</strong> ${esc(v.plan || '-')}
                    </td>
                    <td>
                      ${v.isExternalRx ? '<span class="badge badge-warning">Resep Luar</span><br/>' : ''}
                      ${(v.rxItems || []).map((r) => `<div>${esc(r.name)} (${esc(r.qty)}), ${esc(r.dose)}</div>`).join('') || '-'}
                    </td>
                  </tr>`).join('')}
                </tbody>
              </table>
            </div>
          `}
        </div>
      `}
    `;

    if (!patient) return;

    // Auto IMT
    const bbEl = document.getElementById('ttv-bb');
    const tbEl = document.getElementById('ttv-tb');
    const imtEl = document.getElementById('ttv-imt');
    const updateImt = () => {
      const bb = parseFloat(bbEl.value);
      const tb = parseFloat(tbEl.value);
      if (bb > 0 && tb > 0) {
        const m = tb / 100;
        const imt = bb / (m * m);
        const cat = imt < 18.5 ? 'Kurus' : imt < 25 ? 'Normal' : imt < 30 ? 'Gemuk' : 'Obesitas';
        imtEl.value = `${imt.toFixed(1)} (${cat})`;
      } else {
        imtEl.value = '';
      }
    };
    bbEl.addEventListener('input', updateImt);
    tbEl.addEventListener('input', updateImt);

    // Salin TTV ke Objective
    document.getElementById('btn-copy-ttv').addEventListener('click', () => {
      const parts = [
        `TD: ${document.getElementById('ttv-sys').value || '-'}/${document.getElementById('ttv-dia').value || '-'} mmHg`,
        `Nadi: ${document.getElementById('ttv-hr').value || '-'} x/mnt`,
        `RR: ${document.getElementById('ttv-rr').value || '-'} x/mnt`,
        `Suhu: ${document.getElementById('ttv-temp').value || '-'} °C`,
        `SpO2: ${document.getElementById('ttv-spo2').value || '-'}%`,
        `BB: ${bbEl.value || '-'} kg`,
        `TB: ${tbEl.value || '-'} cm`,
        `IMT: ${imtEl.value || '-'}`,
        `LILA: ${document.getElementById('ttv-lila').value || '-'} cm`
      ];
      const oEl = document.getElementById('soap-o');
      oEl.value = (oEl.value ? oEl.value + '\n' : '') + 'TTV: ' + parts.join(', ');
    });

    const soapIcd = A.setupIcdPicker('soap-icd', '');

    // E-Resep: pilih-dengan-pencarian dari Katalog Obat (Data Induk) + Stok Farmasi
    const rxName = document.getElementById('rx-name');
    const rxDrop = document.getElementById('rx-dropdown');
    const rxPrice = document.getElementById('rx-price');
    if (A.setupDrugSearch) {
      A.setupDrugSearch(rxName, rxDrop, (item) => { rxPrice.value = item.price || 0; });
    }
    const qaRxBtn = document.getElementById('btn-quick-add-drug-rx');
    if (qaRxBtn && A.openQuickAddDrugModal) {
      qaRxBtn.addEventListener('click', () => {
        A.openQuickAddDrugModal(rxName.value.trim(), (entry) => {
          rxName.value = entry.name;
          rxPrice.value = entry.defaultPrice || 0;
        });
      });
    }

    const renderRxList = () => {
      const wrap = document.getElementById('rx-items-wrap');
      if (wsRxItems.length === 0) {
        wrap.innerHTML = '<p class="text-muted">Belum ada obat ditambahkan ke resep.</p>';
        return;
      }
      wrap.innerHTML = `
        <table>
          <thead><tr><th>Nama Obat</th><th>Aturan Pakai</th><th>Jumlah</th><th>Harga Satuan</th><th>Aksi</th></tr></thead>
          <tbody>
            ${wsRxItems.map((r, i) => `<tr>
              <td>${esc(r.name)}</td>
              <td>${esc(r.dose)}</td>
              <td>${esc(r.qty)}</td>
              <td>${S.formatRupiah(r.price)}</td>
              <td><button type="button" class="btn btn-sm btn-danger" data-rx-rm="${i}">Hapus</button></td>
            </tr>`).join('')}
          </tbody>
        </table>
      `;
      wrap.querySelectorAll('[data-rx-rm]').forEach((b) => {
        b.addEventListener('click', () => {
          wsRxItems.splice(Number(b.dataset.rxRm), 1);
          renderRxList();
        });
      });
    };
    renderRxList();

    document.getElementById('btn-add-rx').addEventListener('click', () => {
      const name = rxName.value.trim();
      if (!name) return;
      const badRx = S.validateQtyPrice({ qty: Number(document.getElementById('rx-qty').value), price: Number(rxPrice.value || 0), qtyLabel: 'Jumlah obat', priceLabel: 'Harga obat' });
      if (badRx) { S.showToast(badRx, 'danger'); return; }
      // Obat di luar katalog/stok: jangan kunci alur — daftarkan otomatis
      // ke Katalog Obat agar berikutnya tinggal pilih dari dropdown.
      const known = S.findDrugByName(name) || S.getDrugPickerList(name).some((x) => x.name.toLowerCase() === name.toLowerCase());
      if (!known && S.isBidan()) {
        S.ensureDrugInCatalog({ name, form: 'tablet', category: 'Obat', defaultPrice: Number(rxPrice.value || 0) });
        S.saveState();
        S.showToast(`"${name}" belum ada di katalog, ditambahkan otomatis ke Katalog Obat.`, 'success');
      }
      wsRxItems.push({
        name,
        dose: document.getElementById('rx-dose').value.trim() || 'Sesuai petunjuk bidan',
        qty: Number(document.getElementById('rx-qty').value || 1),
        price: Number(rxPrice.value || 0)
      });
      rxName.value = '';
      document.getElementById('rx-dose').value = '';
      rxPrice.value = '0';
      renderRxList();
    });

    document.getElementById('btn-print-rx').addEventListener('click', () => {
      const set = st.settings;
      const printArea = document.getElementById('print-area');
      printArea.innerHTML = `
        <div class="letter-sheet">
          ${A.buildKopHtml()}
          <div class="letter-title">RESEP OBAT</div>
          <div class="letter-num">Tanggal: ${S.formatDateID(S.todayISO())}</div>
          <p><strong>Pro / Pasien:</strong> ${esc(patient.name)} (${esc(patient.noRM)}), usia ${S.calcAgeYears(patient.dob)} th</p>
          ${patient.allergies ? `<p><strong>Alergi:</strong> ${esc(patient.allergies)}</p>` : ''}
          <hr/>
          <ol>
            ${wsRxItems.map((r) => `<li><strong>R/ ${esc(r.name)}</strong> No. ${esc(r.qty)}<br/>S. ${esc(r.dose)}</li>`).join('')}
          </ol>
          ${A.buildSignatureHtml(S.todayISO())}
        </div>
      `;
      S.printWithToast('resep obat');
    });

    document.getElementById('form-soap').addEventListener('submit', (e) => {
      e.preventDefault();
      const newAllergy = document.getElementById('ws-allergy').value.trim();
      patient.allergies = newAllergy;

      const isExternal = document.getElementById('rx-external-mode').checked;
      const visit = {
        id: S.uid('vis'),
        patientId: patient.id,
        date: S.todayISO(),
        time: S.nowTime(),
        ttv: {
          sys: document.getElementById('ttv-sys').value,
          dia: document.getElementById('ttv-dia').value,
          hr: document.getElementById('ttv-hr').value,
          rr: document.getElementById('ttv-rr').value,
          temp: document.getElementById('ttv-temp').value,
          spo2: document.getElementById('ttv-spo2').value,
          bb: bbEl.value,
          tb: tbEl.value,
          imt: imtEl.value,
          lila: document.getElementById('ttv-lila').value
        },
        subjective: document.getElementById('soap-s').value.trim(),
        objective: document.getElementById('soap-o').value.trim(),
        icd10: soapIcd.get(),
        assessment: document.getElementById('soap-a').value.trim(),
        plan: document.getElementById('soap-p').value.trim(),
        isExternalRx: isExternal,
        rxItems: wsRxItems.slice()
      };
      st.visits.unshift(visit);

      // Siapkan tagihan ke Kasir
      const invoiceItems = [];
      const trfSel = document.getElementById('ws-tariff');
      const trfOpt = trfSel.selectedOptions[0];
      if (trfOpt && trfOpt.value) {
        invoiceItems.push({ name: trfOpt.dataset.name, qty: 1, price: Number(trfOpt.dataset.price || 0) });
      }

      if (!isExternal && wsRxItems.length > 0) {
        st.ePrescriptions.unshift({
          id: S.uid('erx'),
          visitId: visit.id,
          patientId: patient.id,
          date: visit.date,
          time: visit.time,
          items: wsRxItems.map((rx) => ({ ...rx })),
          status: 'menunggu',
          dispensedAt: null,
          dispensedDetail: []
        });
        wsRxItems.forEach((rx) => {
          if (rx.price > 0) {
            invoiceItems.push({ name: `Obat: ${rx.name}`, qty: rx.qty, price: rx.price });
          }
        });
      }

      if (invoiceItems.length > 0) {
        S.addInvoiceFromClinical({
          patientId: patient.id,
          date: visit.date,
          sourceLabel: 'Workstation SOAP',
          items: invoiceItems
        });
      }

      if (trfOpt && trfOpt.value && liveQueue && !liveQueue.billed) {
        liveQueue.billed = true;
      }
      if (A.clearPendingQueueExam) A.clearPendingQueueExam();

      S.addAuditLog('Workstation SOAP', 'Tambah Kunjungan', `${patient.name} (${visit.icd10.map((c) => c.code).join(', ') || 'SOAP'})${!isExternal && wsRxItems.length ? ' + E-Resep' : ''}`);
      wsRxItems = [];
      S.saveState();
      S.showToast(isExternal ? 'SOAP tersimpan (Mode Resep Luar).' : 'SOAP tersimpan, E-Resep dikirim ke Farmasi & tagihan ke Kasir.', 'success');
      A.renderCurrent();
    });
  });

  // ==================== 2. ANC LENGKAP (10T, K1-K6, TT, FE, KSPR, WA) ====================
  A.registerModule('anc', (el) => {
    const st = S.getState();
    const pid = A.getSelectedPatientId();
    const patient = S.getPatient(pid);
    const records = st.ancRecords.filter((r) => r.patientId === pid);

    el.innerHTML = `
      ${A.renderPatientSelector()}
      ${!patient ? '<div class="alert alert-info">Pilih ibu hamil terlebih dahulu.</div>' : `
        <form id="form-anc">
          <div class="card">
            <div class="card-header">
              <h2 class="card-title">Pemeriksaan ANC Terpadu (K1–K6, HPL &amp; 10T)</h2>
            </div>
            <div class="grid-4">
              <div class="form-group">
                <label for="anc-date">Tanggal Kunjungan *</label>
                <input type="date" id="anc-date" required value="${S.todayISO()}" />
              </div>
              <div class="form-group">
                <label for="anc-time">Jam Kunjungan</label>
                <input type="time" id="anc-time" value="${S.nowTime()}" />
              </div>
              <div class="form-group">
                <label for="anc-k">Label Kunjungan *</label>
                <select id="anc-k">
                  <option value="K1">K1 (Trimester 1)</option>
                  <option value="K2">K2 (Trimester 2)</option>
                  <option value="K3">K3 (Trimester 2)</option>
                  <option value="K4">K4 (Trimester 3)</option>
                  <option value="K5">K5 (Trimester 3)</option>
                  <option value="K6">K6 (Trimester 3 - Dokter/Bidan)</option>
                </select>
              </div>
              <div class="form-group">
                <label for="anc-gpa">Status Obstetri (G-P-A)</label>
                <input type="text" id="anc-gpa" placeholder="Misal: G2P1A0" />
              </div>
              <div class="form-group">
                <label for="anc-hpht">HPHT (Hari Pertama Haid Terakhir)</label>
                <input type="date" id="anc-hpht" />
              </div>
              <div class="form-group">
                <label for="anc-uk">Usia Kehamilan (Otomatis)</label>
                <input class="input-readonly" type="text" id="anc-uk" readonly placeholder="-" />
              </div>
              <div class="form-group">
                <label for="anc-hpl">HPL / Taksiran Persalinan (Naegele)</label>
                <input class="input-readonly" type="date" id="anc-hpl" readonly />
              </div>
              <div class="form-group"><label for="anc-td">Tekanan Darah (mmHg)</label><input type="text" id="anc-td" placeholder="-" /></div>
              <div class="form-group"><label for="anc-bbtb">BB (kg) / TB (cm)</label><input type="text" id="anc-bbtb" placeholder="-" /></div>
              <div class="form-group"><label for="anc-lila">LILA (cm)</label><input type="number" step="0.1" id="anc-lila" placeholder="-" /></div>
              <div class="form-group"><label for="anc-tfu">TFU (cm)</label><input type="number" step="0.5" id="anc-tfu" placeholder="-" /></div>
              <div class="form-group"><label for="anc-djj">DJJ (x/menit)</label><input type="number" id="anc-djj" placeholder="-" /></div>
              <div class="form-group"><label for="anc-pres">Presentasi Janin</label><input type="text" id="anc-pres" placeholder="Kepala / Sungsang" /></div>
              <div class="form-group">
                <label for="anc-tt">Status / Pemberian Imunisasi TT</label>
                <select id="anc-tt">
                  <option value="">Tidak diberikan</option>
                  <option value="TT1">TT1</option>
                  <option value="TT2">TT2</option>
                  <option value="TT3">TT3</option>
                  <option value="TT4">TT4</option>
                  <option value="TT5">TT5</option>
                </select>
              </div>
              <div class="form-group">
                <label for="anc-fe">Pemberian Tablet Tambah Darah (Fe)</label>
                <input type="number" id="anc-fe" min="0" value="" placeholder="-" />
              </div>
              <div class="form-group">
                <label for="anc-hb">Hb (g/dL), Lab</label>
                <input type="number" step="0.1" id="anc-hb" placeholder="-" />
              </div>
              <div class="form-group">
                <label for="anc-prot">Protein Urine, Lab</label>
                <select id="anc-prot">
                  <option value="-">Negatif (-)</option>
                  <option value="+1">+1</option>
                  <option value="+2">+2</option>
                  <option value="+3">+3</option>
                </select>
              </div>
            </div>

            <div class="form-group mt-8">
              <p class="field-label" id="anc-10t-label">Checklist Pelayanan ANC Terpadu 10T:</p>
              <div class="checkbox-grid" role="group" aria-labelledby="anc-10t-label">
                ${[
                  '1. Timbang BB & Ukur TB',
                  '2. Ukur Tekanan Darah',
                  '3. Nilai Status Gizi (LILA)',
                  '4. Ukur TFU',
                  '5. Tentukan Presentasi & DJJ',
                  '6. Skrining Status Imunisasi TT',
                  '7. Pemberian Tablet Fe',
                  '8. Tes Laboratorium (Hb/Goldar/Triple E)',
                  '9. Tata Laksana / Penanganan Kasus',
                  '10. Temu Wicara / Konseling'
                ].map((t, idx) => `<label class="checkbox-item"><input type="checkbox" class="anc-10t" value="${esc(t)}" checked /> <span>${esc(t)}</span></label>`).join('')}
              </div>
            </div>
          </div>

          <div class="card">
            <div class="card-header">
              <h2 class="card-title">Kartu Skor Poedji Rochjati (KSPR)</h2>
              <div id="kspr-badge" class="badge badge-success">Skor: 2 (KRR, Kehamilan Risiko Rendah)</div>
            </div>
            <p class="text-muted">Skor awal ibu hamil = <strong>2</strong>. Centang faktor risiko yang ditemukan:</p>
            <div class="checkbox-grid">
              ${R.KSPR_FACTORS.map((f) => `
                <label class="checkbox-item">
                  <input type="checkbox" class="kspr-cb" data-score="${esc(f.score)}" value="${esc(f.label)}" />
                  <span><strong>(+${esc(f.score)})</strong> ${esc(f.label)}</span>
                </label>
              `).join('')}
            </div>

            <div class="grid-2 mt-12">
              <div class="form-group">
                <label for="anc-next">Jadwal Kontrol Berikutnya</label>
                <input type="date" id="anc-next" />
              </div>
              <div class="form-group">
                <label for="anc-note">Catatan / Keluhan</label>
                <input type="text" id="anc-note" placeholder="Catatan klinis ANC" />
              </div>
            </div>
            ${A.renderIcdPicker('anc-icd', 'Diagnosis ICD-10 ANC (bawaan kehamilan normal, ubah bila ada penyulit)')}
            <button type="submit" class="btn btn-primary">Simpan Pemeriksaan ANC</button>
          </div>
        </form>

        <div class="card">
          <div class="card-header">
            <h2 class="card-title">Riwayat ANC Pasien (${records.length})</h2>
          </div>
          ${records.length === 0 ? '<p class="text-muted">Belum ada riwayat ANC.</p>' : `
            <div class="table-wrap">
              <table>
                <thead><tr><th>Tgl &amp; K</th><th>UK / HPL</th><th>Parameter Klinis</th><th>Skor KSPR</th><th>Kontrol &amp; WA</th></tr></thead>
                <tbody>
                  ${records.map((r) => {
                    const msg = `Halo Ibu ${patient.name}, pengingat kontrol kehamilan (${r.visitLabel}) di ${st.settings.practiceName} pada ${S.formatDateID(r.nextVisitDate)}.`;
                    return `<tr>
                      <td><strong>${S.formatDateID(r.date)}</strong><br/><span class="badge badge-info">${esc(r.visitLabel)}</span></td>
                      <td>UK: ${r.ukWeeks ? `${esc(r.ukWeeks)} mgg` : '-'}<br/>HPL: ${r.hpl ? S.formatDateID(r.hpl) : '-'}</td>
                      <td>TD: ${esc(r.td || '-')} • TFU: ${esc(r.tfu || '-')} cm • DJJ: ${esc(r.djj || '-')}<br/>TT: ${esc(r.tt || '-')} • Fe: ${esc(r.fe || 0)} tab • Hb: ${esc(r.hb || '-')}<br/>${A.icdBadgesHtml(r.icd10)}</td>
                      <td>${r.ksprScore === '' || r.ksprScore === null || r.ksprScore === undefined ? '<span class="text-muted">Belum dinilai</span>' : `<span class="badge ${r.ksprScore >= 12 ? 'badge-danger' : r.ksprScore >= 6 ? 'badge-warning' : 'badge-success'}">Skor ${esc(r.ksprScore)}${r.ksprGroup ? ` (${esc(r.ksprGroup)})` : ''}</span>`}</td>
                      <td>
                        ${r.nextVisitDate ? S.formatDateID(r.nextVisitDate) : '-'}<br/>
                        ${patient.phone && r.nextVisitDate ? `<a class="btn btn-sm btn-wa mt-8" target="_blank" rel="noopener noreferrer" href="${S.buildWaLink(patient.phone, msg)}">WA Pengingat</a>` : ''}
                      </td>
                    </tr>`;
                  }).join('')}
                </tbody>
              </table>
            </div>
          `}
        </div>
      `}
    `;

    if (!patient) return;

    const hphtEl = document.getElementById('anc-hpht');
    const ancDateEl = document.getElementById('anc-date');
    const hplEl = document.getElementById('anc-hpl');
    const ukEl = document.getElementById('anc-uk');
    const recalcAncDates = () => {
      if (!hphtEl.value) { hplEl.value = ''; ukEl.value = ''; return; }
      const d = new Date(hphtEl.value + 'T00:00:00Z');
      if (isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== hphtEl.value) {
        hplEl.value = '';
        ukEl.value = '';
        return;
      }
      const hpl = new Date(d.getTime());
      hpl.setUTCDate(hpl.getUTCDate() + 280);
      hplEl.value = hpl.toISOString().slice(0, 10);
      const visitIso = ancDateEl.value || S.todayISO();
      const visitDate = new Date(visitIso + 'T00:00:00Z');
      const diffWeeks = isNaN(visitDate.getTime())
        ? 0
        : Math.floor((visitDate.getTime() - d.getTime()) / (7 * 86400000));
      ukEl.value = `${Math.max(0, diffWeeks)} minggu`;
    };
    hphtEl.addEventListener('change', recalcAncDates);
    ancDateEl.addEventListener('change', recalcAncDates);

    const calcKspr = () => {
      let total = 2;
      document.querySelectorAll('.kspr-cb:checked').forEach((cb) => {
        total += Number(cb.dataset.score || 0);
      });
      const grp = total >= 12 ? 'KRST (Risiko Sangat Tinggi)' : total >= 6 ? 'KRT (Risiko Tinggi)' : 'KRR (Risiko Rendah)';
      const badge = document.getElementById('kspr-badge');
      badge.textContent = `Skor: ${total} (${grp})`;
      badge.className = `badge ${total >= 12 ? 'badge-danger' : total >= 6 ? 'badge-warning' : 'badge-success'}`;
      return { total, grp };
    };
    document.querySelectorAll('.kspr-cb').forEach((cb) => cb.addEventListener('change', calcKspr));
    const ancIcd = A.setupIcdPicker('anc-icd', 'Z34.9');

    document.getElementById('form-anc').addEventListener('submit', (e) => {
      e.preventDefault();
      const kspr = calcKspr();
      const checked10T = Array.from(document.querySelectorAll('.anc-10t:checked')).map((c) => c.value);
      const ksprFactors = Array.from(document.querySelectorAll('.kspr-cb:checked')).map((c) => c.value);
      const hbVal = document.getElementById('anc-hb').value;
      const protVal = document.getElementById('anc-prot').value;
      const dateVal = ancDateEl.value;
      const nextVisitVal = document.getElementById('anc-next').value;
      if (!dateVal || dateVal > S.todayISO()) {
        S.showToast('Tanggal kunjungan ANC wajib sah dan tidak di masa depan.', 'danger');
        return;
      }
      if (hphtEl.value && hphtEl.value > dateVal) {
        S.showToast('Tanggal HPHT tidak boleh lebih baru dari tanggal kunjungan ANC.', 'danger');
        return;
      }
      if (nextVisitVal && nextVisitVal < dateVal) {
        S.showToast('Tanggal kunjungan ulang tidak boleh sebelum tanggal kunjungan ANC.', 'danger');
        return;
      }

      const rec = {
        id: S.uid('anc'),
        patientId: patient.id,
        date: dateVal,
        time: document.getElementById('anc-time').value,
        visitLabel: document.getElementById('anc-k').value,
        gpa: document.getElementById('anc-gpa').value.trim(),
        hpht: hphtEl.value,
        hpl: hplEl.value,
        ukWeeks: ukEl.value.replace(' minggu', ''),
        td: document.getElementById('anc-td').value.trim(),
        bbtb: document.getElementById('anc-bbtb').value.trim(),
        lila: document.getElementById('anc-lila').value,
        tfu: document.getElementById('anc-tfu').value,
        djj: document.getElementById('anc-djj').value,
        presentasi: document.getElementById('anc-pres').value.trim(),
        tt: document.getElementById('anc-tt').value,
        fe: Number(document.getElementById('anc-fe').value || 0),
        hb: hbVal,
        proteinUrine: protVal,
        checklist10T: checked10T,
        ksprFactors,
        ksprScore: kspr.total,
        ksprGroup: kspr.grp.split(' ')[0],
        nextVisitDate: document.getElementById('anc-next').value,
        note: document.getElementById('anc-note').value.trim(),
        icd10: ancIcd.get()
      };
      st.ancRecords.unshift(rec);

      if (hbVal || protVal !== '-') {
        st.labRecords.unshift({
          id: S.uid('lab'),
          patientId: patient.id,
          date: dateVal,
          testName: 'Lab ANC (Hb & Protein Urine)',
          hb: hbVal,
          proteinUrine: protVal,
          flag: ((hbVal && parseFloat(String(hbVal).replace(',', '.')) < 11.0) || protVal !== '-')
            ? 'Abnormal / Perlu Perhatian' : 'Normal',
          result: `Hb: ${hbVal || '-'} g/dL, Protein Urine: ${protVal}`
        });
      }

      S.saveState();
      S.showToast('Pemeriksaan ANC tersimpan.', 'success');
      A.renderCurrent();
    });
  });

  // ==================== 3. PERSALINAN + PARTOGRAF ====================
  let partografRows = [];
  let partografPatientId = '';

  A.registerModule('persalinan', (el) => {
    const st = S.getState();
    const pid = A.getSelectedPatientId();
    if (pid !== partografPatientId) {
      partografRows = [];
      partografPatientId = pid;
    }
    const patient = S.getPatient(pid);
    const records = st.deliveries.filter((r) => r.patientId === pid);

    el.innerHTML = `
      ${A.renderPatientSelector()}
      ${!patient ? '<div class="alert alert-info">Pilih ibu bersalin terlebih dahulu.</div>' : `
        <form id="form-delivery">
          <div class="card">
            <div class="card-header">
              <h2 class="card-title">Tabel Pemantauan Partograf (Kala I–IV)</h2>
            </div>
            <div class="grid-4">
              <div class="form-group"><label for="pg-time">Waktu Observasi</label><input type="time" id="pg-time" value="${S.nowTime()}" /></div>
              <div class="form-group"><label for="pg-djj">DJJ (x/menit)</label><input type="number" id="pg-djj" placeholder="-" /></div>
              <div class="form-group"><label for="pg-kont">Kontraksi / 10 mnt</label><input type="text" id="pg-kont" placeholder="-" /></div>
              <div class="form-group"><label for="pg-pemb">Pembukaan (cm)</label><input type="number" min="0" max="10" id="pg-pemb" placeholder="-" /></div>
              <div class="form-group"><label for="pg-turun">Penurunan Kepala</label><input type="text" id="pg-turun" placeholder="-" /></div>
              <div class="form-group"><label for="pg-td">TD Ibu (mmHg)</label><input type="text" id="pg-td" placeholder="-" /></div>
              <div class="form-group"><label for="pg-kala">Keterangan Kala</label>
                <select id="pg-kala">
                  <option value="Kala I">Kala I</option>
                  <option value="Kala II">Kala II</option>
                  <option value="Kala III">Kala III</option>
                  <option value="Kala IV">Kala IV</option>
                </select>
              </div>
              <div class="form-group u-form-foot">
                <button type="button" class="btn btn-secondary u-full" id="btn-add-pg">+ Tambah Baris Partograf</button>
              </div>
            </div>
            <div id="pg-table-wrap" class="table-wrap mt-8"></div>
          </div>

          <div class="card">
            <div class="card-header">
              <h2 class="card-title">Hasil Persalinan &amp; Kondisi Bayi Baru Lahir (BBL)</h2>
            </div>
            <div class="grid-4">
              <div class="form-group"><label for="del-date">Tanggal Lahir *</label><input type="date" id="del-date" required value="${S.todayISO()}" /></div>
              <div class="form-group"><label for="del-time">Jam Lahir *</label><input type="time" id="del-time" required value="${S.nowTime()}" /></div>
              <div class="form-group"><label for="del-type">Jenis Persalinan</label>
                <select id="del-type">
                  <option value="Spontan Normal (APN)">Spontan Normal (APN)</option>
                  <option value="Sungsang">Sungsang</option>
                  <option value="Rujuk">Rujuk</option>
                </select>
              </div>
              <div class="form-group"><label for="del-sex">Jenis Kelamin Bayi *</label>
                <select id="del-sex">
                  <option value="L">Laki-laki</option>
                  <option value="P">Perempuan</option>
                </select>
              </div>
              <div class="form-group"><label for="del-bname">Nama Bayi (jika sudah ada)</label><input type="text" id="del-bname" placeholder="By. Ny. ..." /></div>
              <div class="form-group"><label for="del-bb">Berat Lahir (gram) *</label><input type="number" id="del-bb" required placeholder="-" /></div>
              <div class="form-group"><label for="del-pb">Panjang Badan (cm) *</label><input type="number" step="0.5" id="del-pb" required placeholder="-" /></div>
              <div class="form-group"><label for="del-apgar">Skor APGAR (1' / 5')</label><input type="text" id="del-apgar" placeholder="-" /></div>
            </div>
            <div class="checkbox-grid mt-8">
              <label class="checkbox-item"><input type="checkbox" id="del-imd" checked /> <span>Inisiasi Menyusu Dini (IMD)</span></label>
              <label class="checkbox-item"><input type="checkbox" id="del-vitk" checked /> <span>Injeksi Vitamin K1</span></label>
              <label class="checkbox-item"><input type="checkbox" id="del-hb0" checked /> <span>Imunisasi Hb0</span></label>
            </div>
            <div class="form-group mt-12">
              <label for="del-note">Kondisi Ibu &amp; Catatan Persalinan</label>
              <input type="text" id="del-note" placeholder="Keadaan umum ibu baik, perdarahan normal, robekan perineum..." />
            </div>
            ${A.renderIcdPicker('delivery-icd', 'Diagnosis ICD-10 Persalinan (bawaan O80.0, ubah bila perlu)')}
            <button type="submit" class="btn btn-primary">Simpan Persalinan &amp; Partograf</button>
          </div>
        </form>

        <div class="card">
          <div class="card-header">
            <h2 class="card-title">Riwayat Persalinan (${records.length})</h2>
          </div>
          ${records.length === 0 ? '<p class="text-muted">Belum ada catatan persalinan.</p>' : `
            <div class="table-wrap">
              <table>
                <thead><tr><th>Tgl &amp; Jam Lahir</th><th>Bayi &amp; Antropometri</th><th>APGAR &amp; Tata Laksana</th><th>Partograf</th><th>Surat</th></tr></thead>
                <tbody>
                  ${records.map((r) => `<tr>
                    <td><strong>${S.formatDateID(r.date)}</strong> ${esc(r.time)}<br/><span class="badge badge-info">${esc(r.deliveryType)}</span></td>
                    <td>${esc(r.babyName || 'By. Ny. ' + patient.name)} (${esc(r.babySex)})<br/>BB: ${esc(r.bb)} g • PB: ${esc(r.pb)} cm</td>
                    <td>APGAR: ${esc(r.apgar || '-')}<br/>IMD: ${r.imd ? 'Ya' : 'Tidak'} • Vit K1: ${r.vitK1 ? 'Ya' : 'Tidak'} • Hb0: ${r.hb0 ? 'Ya' : 'Tidak'}</td>
                    <td>${(r.partograf || []).length} observasi<br/>${A.icdBadgesHtml(r.icd10)}</td>
                    <td><button class="btn btn-sm btn-secondary" data-tpmb-act="navigate" data-tpmb-a1="surat" data-tpmb-a2="${esc(patient.id)}">Cetak SKL</button></td>
                  </tr>`).join('')}
                </tbody>
              </table>
            </div>
          `}
        </div>
      `}
    `;

    if (!patient) return;

    const renderPgTable = () => {
      const wrap = document.getElementById('pg-table-wrap');
      if (partografRows.length === 0) {
        wrap.innerHTML = '<p class="text-muted">Belum ada baris observasi partograf.</p>';
        return;
      }
      wrap.innerHTML = `
        <table>
          <thead><tr><th>Kala</th><th>Waktu</th><th>DJJ</th><th>Kontraksi</th><th>Pembukaan</th><th>Turun Kepala</th><th>TD Ibu</th><th>Aksi</th></tr></thead>
          <tbody>
            ${partografRows.map((row, idx) => `<tr>
              <td>${esc(row.kala)}</td>
              <td>${esc(row.time)}</td>
              <td>${esc(row.djj)}</td>
              <td>${esc(row.kontraksi)}</td>
              <td>${esc(row.pembukaan)} cm</td>
              <td>${esc(row.penurunan)}</td>
              <td>${esc(row.td)}</td>
              <td><button type="button" class="btn btn-sm btn-danger" data-pg-rm="${idx}">Hapus</button></td>
            </tr>`).join('')}
          </tbody>
        </table>
      `;
      wrap.querySelectorAll('[data-pg-rm]').forEach((b) => {
        b.addEventListener('click', () => {
          partografRows.splice(Number(b.dataset.pgRm), 1);
          renderPgTable();
        });
      });
    };
    renderPgTable();

    document.getElementById('btn-add-pg').addEventListener('click', () => {
      partografRows.push({
        kala: document.getElementById('pg-kala').value,
        time: document.getElementById('pg-time').value,
        djj: document.getElementById('pg-djj').value,
        kontraksi: document.getElementById('pg-kont').value,
        pembukaan: document.getElementById('pg-pemb').value,
        penurunan: document.getElementById('pg-turun').value,
        td: document.getElementById('pg-td').value
      });
      renderPgTable();
    });

    const deliveryIcd = A.setupIcdPicker('delivery-icd', 'O80.0');

    document.getElementById('form-delivery').addEventListener('submit', (e) => {
      e.preventDefault();
      st.deliveries.unshift({
        id: S.uid('del'),
        patientId: patient.id,
        date: document.getElementById('del-date').value,
        time: document.getElementById('del-time').value,
        deliveryType: document.getElementById('del-type').value,
        babySex: document.getElementById('del-sex').value,
        babyName: document.getElementById('del-bname').value.trim(),
        bb: Number(document.getElementById('del-bb').value || 0),
        pb: Number(document.getElementById('del-pb').value || 0),
        apgar: document.getElementById('del-apgar').value.trim(),
        imd: document.getElementById('del-imd').checked,
        vitK1: document.getElementById('del-vitk').checked,
        hb0: document.getElementById('del-hb0').checked,
        note: document.getElementById('del-note').value.trim(),
        partograf: partografRows.slice(),
        icd10: deliveryIcd.get()
      });
      partografRows = [];
      S.saveState();
      S.showToast('Data persalinan & partograf tersimpan.', 'success');
      A.renderCurrent();
    });
  });

  // ==================== 4. NIFAS & BBL LENGKAP ====================
  A.registerModule('nifas', (el) => {
    const st = S.getState();
    const pid = A.getSelectedPatientId();
    const patient = S.getPatient(pid);
    const records = st.nifasRecords.filter((r) => r.patientId === pid);

    el.innerHTML = `
      ${A.renderPatientSelector()}
      ${!patient ? '<div class="alert alert-info">Pilih ibu nifas terlebih dahulu.</div>' : `
        <form id="form-nifas">
          <div class="grid-2">
            <div class="card">
              <div class="card-header"><h2 class="card-title">Kontrol Nifas Ibu (KF1–KF4)</h2></div>
              <div class="grid-2">
                <div class="form-group"><label for="nf-date">Tanggal Kunjungan *</label><input type="date" id="nf-date" required value="${S.todayISO()}" /></div>
                <div class="form-group"><label for="nf-time">Jam Kunjungan</label><input type="time" id="nf-time" value="${S.nowTime()}" /></div>
                <div class="form-group"><label for="nf-stage">Tahap Kunjungan *</label>
                  <select id="nf-stage">
                    <option value="KF1">KF1 (6 jam – 2 hari)</option>
                    <option value="KF2">KF2 (3 – 7 hari)</option>
                    <option value="KF3">KF3 (8 – 28 hari)</option>
                    <option value="KF4">KF4 (29 – 42 hari)</option>
                  </select>
                </div>
                <div class="form-group"><label for="nf-td">Tekanan Darah Ibu (mmHg)</label><input type="text" id="nf-td" placeholder="-" /></div>
                <div class="form-group"><label for="nf-temp">Suhu Tubuh Ibu (°C)</label><input type="number" step="0.1" id="nf-temp" placeholder="-" /></div>
                <div class="form-group"><label for="nf-tfu">Involusi Uterus / TFU</label><input type="text" id="nf-tfu" placeholder="2 jari bawah pusat / tidak teraba" /></div>
                <div class="form-group"><label for="nf-lochea">Kondisi Lochea</label>
                  <select id="nf-lochea">
                    <option value="Rubra">Rubra (merah)</option>
                    <option value="Sanguinolenta">Sanguinolenta (merah kecoklatan)</option>
                    <option value="Serosa">Serosa (kuning kecoklatan)</option>
                    <option value="Alba">Alba (putih)</option>
                  </select>
                </div>
                <div class="form-group"><label for="nf-perineum">Kondisi Luka Perineum</label>
                  <select id="nf-perineum">
                    <option value="Utuh / Tidak ada luka">Utuh / Tidak ada luka</option>
                    <option value="Kering, penyembuhan baik">Kering, penyembuhan baik</option>
                    <option value="Basah / Tanda infeksi">Basah / Tanda infeksi</option>
                  </select>
                </div>
                <div class="form-group"><label for="nf-asi">Status ASI / Laktasi</label>
                  <select id="nf-asi">
                    <option value="Lancar / ASI Eksklusif">Lancar / ASI Eksklusif</option>
                    <option value="ASI Kurang / Bendungan">ASI Kurang / Bendungan</option>
                    <option value="Puting lecet">Puting lecet</option>
                  </select>
                </div>
              </div>
              <label class="checkbox-item mt-8"><input type="checkbox" id="nf-vita" /> <span>Pemberian Vitamin A Nifas (200.000 IU)</span></label>
            </div>

            <div class="card">
              <div class="card-header"><h2 class="card-title">Pemeriksaan Bayi Baru Lahir / Neonatus (BBL)</h2></div>
              <div class="grid-2">
                <div class="form-group"><label for="bbl-name">Nama Bayi</label><input type="text" id="bbl-name" placeholder="By. Ny. ..." /></div>
                <div class="form-group"><label for="bbl-bb">Berat Badan Bayi (gram)</label><input type="number" id="bbl-bb" placeholder="-" /></div>
                <div class="form-group"><label for="bbl-pb">Panjang Badan Bayi (cm)</label><input type="number" step="0.5" id="bbl-pb" placeholder="-" /></div>
                <div class="form-group"><label for="bbl-temp">Suhu Tubuh Bayi (°C)</label><input type="number" step="0.1" id="bbl-temp" placeholder="-" /></div>
                <div class="form-group"><label for="bbl-cord">Kondisi Tali Pusat</label>
                  <select id="bbl-cord">
                    <option value="Bersih, kering">Bersih, kering</option>
                    <option value="Sudah puput">Sudah puput</option>
                    <option value="Basah / Kemerahan">Basah / Kemerahan</option>
                  </select>
                </div>
                <div class="form-group"><label for="bbl-ikterus">Status Ikterus (Kuning)</label>
                  <select id="bbl-ikterus">
                    <option value="Tidak ada">Tidak ada</option>
                    <option value="Ikterus fisiologis ringan">Ikterus fisiologis ringan</option>
                    <option value="Ikterus patologis (Rujuk)">Ikterus patologis (Rujuk)</option>
                  </select>
                </div>
              </div>
              <div class="form-group"><label for="bbl-menyusu">Status Menyusu Bayi</label>
                <select id="bbl-menyusu">
                  <option value="Menyusu kuat">Menyusu kuat</option>
                  <option value="Menyusu lemah">Menyusu lemah</option>
                </select>
              </div>
              <div class="form-group"><label for="nf-note">Catatan Nifas / BBL</label><input type="text" id="nf-note" placeholder="Catatan tambahan..." /></div>
            </div>
          </div>
          <div class="card">
            ${A.renderIcdPicker('nifas-icd', 'Diagnosis ICD-10 Ibu Nifas (bawaan Z39.0, ubah bila perlu)')}
            <p class="text-muted">Kode bayi tidak dicampur ke diagnosis ibu. Bayi baru lahir memerlukan identitas dan kunjungan sendiri sebelum data bayinya dikirim ke SATUSEHAT.</p>
          </div>
          <button type="submit" class="btn btn-primary">Simpan Kontrol Nifas &amp; BBL</button>
        </form>

        <div class="card mt-16">
          <div class="card-header"><h2 class="card-title">Riwayat Nifas &amp; BBL (${records.length})</h2></div>
          ${records.length === 0 ? '<p class="text-muted">Belum ada catatan nifas/BBL.</p>' : `
            <div class="table-wrap">
              <table>
                <thead><tr><th>Tgl &amp; KF</th><th>Kondisi Ibu Nifas</th><th>Kondisi Bayi (BBL)</th></tr></thead>
                <tbody>
                  ${records.map((r) => `<tr>
                    <td><strong>${S.formatDateID(r.date)}</strong><br/><span class="badge badge-info">${esc(r.stage)}</span></td>
                    <td>TD: ${esc(r.td || '-')} • Suhu: ${esc(r.temp || '-')}°C • TFU: ${esc(r.tfu || '-')}<br/>Lochea: ${esc(r.lochea)} • Perineum: ${esc(r.perineum)}<br/>ASI: ${esc(r.asi)} • Vit A: ${r.vitA ? 'Ya' : 'Tidak'}<br/>${A.icdBadgesHtml(r.icd10)}</td>
                    <td><strong>${esc(r.bbl?.name || '-')}</strong><br/>BB: ${esc(r.bbl?.bb || '-')} g • PB: ${esc(r.bbl?.pb || '-')} cm • Suhu: ${esc(r.bbl?.temp || '-')}°C<br/>Tali pusat: ${esc(r.bbl?.cord || '-')} • Ikterus: ${esc(r.bbl?.ikterus || '-')} • Menyusu: ${esc(r.bbl?.menyusu || '-')}</td>
                  </tr>`).join('')}
                </tbody>
              </table>
            </div>
          `}
        </div>
      `}
    `;

    if (!patient) return;

    const nifasIcd = A.setupIcdPicker('nifas-icd', 'Z39.0');

    document.getElementById('form-nifas').addEventListener('submit', (e) => {
      e.preventDefault();
      st.nifasRecords.unshift({
        id: S.uid('nf'),
        patientId: patient.id,
        date: document.getElementById('nf-date').value,
        time: document.getElementById('nf-time').value,
        stage: document.getElementById('nf-stage').value,
        td: document.getElementById('nf-td').value.trim(),
        temp: document.getElementById('nf-temp').value,
        tfu: document.getElementById('nf-tfu').value.trim(),
        lochea: document.getElementById('nf-lochea').value,
        perineum: document.getElementById('nf-perineum').value,
        asi: document.getElementById('nf-asi').value,
        vitA: document.getElementById('nf-vita').checked,
        note: document.getElementById('nf-note').value.trim(),
        bbl: {
          name: document.getElementById('bbl-name').value.trim(),
          bb: document.getElementById('bbl-bb').value,
          pb: document.getElementById('bbl-pb').value,
          temp: document.getElementById('bbl-temp').value,
          cord: document.getElementById('bbl-cord').value,
          ikterus: document.getElementById('bbl-ikterus').value,
          menyusu: document.getElementById('bbl-menyusu').value
        },
        icd10: nifasIcd.get()
      });
      S.saveState();
      S.showToast('Kontrol Nifas & BBL tersimpan.', 'success');
      A.renderCurrent();
    });
  });
})();
