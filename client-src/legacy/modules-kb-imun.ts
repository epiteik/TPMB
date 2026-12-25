// @ts-nocheck
// Port setia dari aplikasi TPMB Pribadi (agy) berkas modules-kb-imun.js — lihat DATA-PLAN.md.
// Modul KB (WHO MEC) & Imunisasi Lengkap (Multi-Vaksin, Cold Chain, KIPI, Z-Score Stunting, KPSP)
(function () {
  const A = window.TPMB_APP;
  const S = window.TPMB_STORE;
  const R = window.TPMB_REF;
  const esc = A.escapeHtml;
  const I = window.__TPMB_ICON__ || (() => '');

  const PROTECTION_DAYS = {
    'Suntik 1 Bulan': { days: 28, label: '1 Bulan (28 hari)' },
    'Suntik 3 Bulan': { days: 84, label: '3 Bulan (12 minggu / 84 hari)' },
    'Pil Kombinasi': { days: 28, label: '1 Siklus (28 hari)' },
    'Pil Progestin': { days: 28, label: '1 Siklus (28 hari)' },
    'IUD / AKDR': { days: 365 * 8, label: '8–10 Tahun (Kontrol 1 bln/1 thn)' },
    'Implan': { days: 365 * 3, label: '3 Tahun' },
    'Kondom': { days: 30, label: 'Per pemakaian (Kontrol 1 bln)' }
  };

  // ==================== 5. KB + SKRINING WHO MEC ====================
  A.registerModule('kb', (el) => {
    const st = S.getState();
    const pid = A.getSelectedPatientId();
    const patient = S.getPatient(pid);
    const records = st.kbRecords.filter((r) => r.patientId === pid);

    el.innerHTML = `
      ${A.renderPatientSelector()}
      ${!patient ? '<div class="alert alert-info">Pilih akseptor KB terlebih dahulu.</div>' : `
        <form id="form-kb">
          <div class="card">
            <div class="card-header">
              <h2 class="card-title">Pelayanan Keluarga Berencana (KB)</h2>
            </div>
            <div class="grid-3">
              <div class="form-group"><label for="kb-date">Tanggal Pelayanan *</label><input type="date" id="kb-date" required value="${S.todayISO()}" /></div>
              <div class="form-group"><label for="kb-time">Jam Pelayanan</label><input type="time" id="kb-time" value="${S.nowTime()}" /></div>
              <div class="form-group"><label for="kb-status">Status Akseptor *</label>
                <select id="kb-status">
                  <option value="Baru">Akseptor Baru</option>
                  <option value="Lama">Akseptor Lama</option>
                </select>
              </div>
              <div class="form-group"><label for="kb-action">Jenis Tindakan *</label>
                <select id="kb-action">
                  <option value="Pasang Baru">Pasang Baru</option>
                  <option value="Suntik Ulang">Suntik Ulang</option>
                  <option value="Cabut">Cabut (IUD/Implan)</option>
                  <option value="Ganti Cara">Ganti Cara</option>
                  <option value="Penanganan Komplikasi">Penanganan Komplikasi</option>
                </select>
              </div>
              <div class="form-group"><label for="kb-method">Metode Kontrasepsi *</label>
                <select id="kb-method">
                  ${Object.keys(PROTECTION_DAYS).map((m) => `<option value="${esc(m)}">${esc(m)}</option>`).join('')}
                </select>
              </div>
              <div class="form-group"><label for="kb-td">TD Ibu (mmHg)</label><input type="text" id="kb-td" placeholder="-" /></div>
              <div class="form-group"><label for="kb-bb">Berat Badan (kg)</label><input type="number" step="0.1" id="kb-bb" placeholder="-" /></div>
              <div class="form-group"><label for="kb-prot">Masa Proteksi (Otomatis)</label><input class="input-readonly" type="text" id="kb-prot" readonly /></div>
              <div class="form-group"><label for="kb-next">Tanggal Kembali / Suntik Ulang (Otomatis)</label><input type="date" id="kb-next" /></div>
              <div class="form-group"><label for="kb-note">Catatan Klinis KB</label><input type="text" id="kb-note" placeholder="Keluhan / efek samping" /></div>
            </div>
          </div>

          <div class="card">
            <div class="card-header">
              <h2 class="card-title">Skrining Kelayakan Medis WHO MEC (Pertanyaan Ya/Tidak)</h2>
            </div>
            <div class="checkbox-grid">
              ${R.WHO_MEC_QUESTIONS.map((q) => `
                <label class="checkbox-item">
                  <input type="checkbox" class="mec-q" value="${esc(q.id)}" />
                  <span>${esc(q.label)}</span>
                </label>
              `).join('')}
            </div>

            <div id="mec-result-box" class="alert alert-success mt-12">
              <strong>WHO MEC:</strong> Kategori 1: Aman digunakan tanpa pembatasan
            </div>

            ${A.renderIcdPicker('kb-icd', 'Diagnosis ICD-10 KB (bawaan mengikuti metode dan tindakan)')}
            <button type="submit" class="btn btn-primary mt-8">Simpan Pelayanan KB</button>
          </div>
        </form>

        <div class="card">
          <div class="card-header"><h2 class="card-title">Riwayat Pelayanan KB (${records.length})</h2></div>
          ${records.length === 0 ? '<p class="text-muted">Belum ada riwayat KB.</p>' : `
            <div class="table-wrap">
              <table>
                <thead><tr><th>Tanggal</th><th>Status &amp; Tindakan</th><th>Metode &amp; WHO MEC</th><th>Tanggal Kembali &amp; WA</th></tr></thead>
                <tbody>
                  ${records.map((r) => {
                    const msg = `Halo Ibu ${patient.name}, pengingat jadwal kembali KB (${r.method}) di ${st.settings.practiceName} pada ${S.formatDateID(r.nextVisitDate)}.`;
                    return `<tr>
                      <td>${S.formatDateID(r.date)}</td>
                      <td><strong>${esc(r.acceptorStatus)}</strong><br/>${esc(r.actionType)}</td>
                      <td><strong>${esc(r.method)}</strong><br/>${A.icdBadgesHtml(r.icd10)}<br/><span class="badge ${r.mecCategory >= 3 ? 'badge-danger' : 'badge-success'}">WHO MEC Kat ${esc(r.mecCategory)}</span>${r.mecOverrideReason ? `<br/><span class="text-muted">Alasan tetap dilayani: ${esc(r.mecOverrideReason)}</span>` : ''}</td>
                      <td>${S.formatDateID(r.nextVisitDate)}<br/>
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

    const methodEl = document.getElementById('kb-method');
    const dateEl = document.getElementById('kb-date');
    const protEl = document.getElementById('kb-prot');
    const nextEl = document.getElementById('kb-next');
    const mecBox = document.getElementById('mec-result-box');

    const updateProtection = () => {
      const m = methodEl.value;
      const info = PROTECTION_DAYS[m] || { days: 28, label: '28 hari' };
      protEl.value = info.label;
      if (dateEl.value) {
        const d = new Date(dateEl.value + 'T00:00:00Z');
        if (!isNaN(d.getTime()) && d.toISOString().slice(0, 10) === dateEl.value) {
          d.setUTCDate(d.getUTCDate() + info.days);
          nextEl.value = d.toISOString().slice(0, 10);
        }
      }
    };

    const updateMec = () => {
      const ans = {};
      document.querySelectorAll('.mec-q:checked').forEach((cb) => { ans[cb.value] = true; });
      const res = R.evaluateWhoMec(methodEl.value, ans);
      mecBox.className = `alert mt-12 ${res.category === 4 ? 'alert-danger' : res.category === 3 ? 'alert-warning' : 'alert-success'}`;
      mecBox.innerHTML = `
        <strong>WHO MEC (${esc(methodEl.value)}):</strong> ${esc(res.label)}
        ${res.reasons.length ? `<ul class="plain-list-offset">${res.reasons.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
        ${res.alternatives.length ? `<div class="mt-8"><strong>Rekomendasi Alternatif Aman:</strong> ${res.alternatives.map((a) => `<span class="badge badge-info">${esc(a)}</span>`).join(' ')}</div>` : ''}
      `;
      return res;
    };

    methodEl.addEventListener('change', () => { updateProtection(); updateMec(); });
    dateEl.addEventListener('change', updateProtection);
    document.querySelectorAll('.mec-q').forEach((cb) => cb.addEventListener('change', updateMec));
    updateProtection();
    updateMec();
    const kbIcd = A.setupIcdPicker('kb-icd', 'Z30.4');
    const updateKbDefault = () => {
      const action = document.getElementById('kb-action').value;
      const method = methodEl.value;
      kbIcd.setDefault(
        method === 'IUD / AKDR' && action === 'Pasang Baru' ? 'Z30.1'
        : method === 'IUD / AKDR' ? 'Z30.5'
        : method === 'Kondom' ? 'Z30.0'
        : action === 'Cabut' ? 'Z30.8'
        : 'Z30.4'
      );
    };
    methodEl.addEventListener('change', updateKbDefault);
    document.getElementById('kb-action').addEventListener('change', updateKbDefault);
    updateKbDefault();

    document.getElementById('form-kb').addEventListener('submit', async (e) => {
      e.preventDefault();
      const mec = updateMec();
      const actionType = document.getElementById('kb-action').value;
      // WHO MEC sekarang benar-benar menjaga, bukan hanya mewarnai
      // (20 Des 2026). Kategori 4 berarti risiko yang tidak bisa
      // diterima, jadi pemberian metodenya diblokir simpan dan server
      // menolaknya juga. Kategori 3 hanya lewat dengan konfirmasi dan
      // alasan tertulis yang masuk audit.
      //
      // Pengecualiannya disengaja: Cabut dan Penanganan Komplikasi
      // tidak pernah diblokir. Ibu yang skriningnya kategori 4 justru
      // harus bisa dicabut IUD/implan-nya, dan memblokir pencatatan
      // itu akan membuat catatan klinisnya bohong.
      const givingMethod = ['Pasang Baru', 'Suntik Ulang', 'Ganti Cara'].includes(actionType);
      let mecOverrideReason = '';
      if (givingMethod && mec.category >= 4) {
        mecBox.scrollIntoView({ behavior: 'smooth', block: 'center' });
        S.showToast(
          `Tidak disimpan: ${methodEl.value} masuk WHO MEC kategori 4 untuk ibu ini (${mec.reasons.join(' ')}). ` +
          `Pilih metode lain${mec.alternatives.length ? ', yang aman menurut skrining: ' + mec.alternatives.join(', ') : ''}, atau rujuk bila perlu.`,
          'danger'
        );
        return;
      }
      if (givingMethod && mec.category === 3) {
        const reason = await A.confirmAction({
          title: 'WHO MEC kategori 3, tetap dilayani?',
          message: `${methodEl.value} untuk ibu ini kategori 3: ${mec.label} ${mec.reasons.join(' ')} Metode lain biasanya lebih dianjurkan${mec.alternatives.length ? ' (' + mec.alternatives.join(', ') + ')' : ''}. Bila pelayanan tetap dilakukan, alasannya wajib ditulis dan tercatat permanen di audit.`,
          confirmLabel: 'Tetap Layani dan Catat Alasannya',
          reasonLabel: 'Alasan tetap memberikan metode ini',
          reasonPlaceholder: 'Misal: metode lain tidak tersedia/ditolak ibu sesudah konseling, kontrol diperketat 1 bulan…'
        });
        if (!reason) return;
        mecOverrideReason = reason;
      }
      st.kbRecords.unshift({
        id: S.uid('kb'),
        patientId: patient.id,
        date: dateEl.value,
        time: document.getElementById('kb-time').value,
        acceptorStatus: document.getElementById('kb-status').value,
        actionType,
        method: methodEl.value,
        td: document.getElementById('kb-td').value.trim(),
        bb: document.getElementById('kb-bb').value,
        protectionLabel: protEl.value,
        nextVisitDate: nextEl.value,
        mecCategory: mec.category,
        mecAnswers: Object.fromEntries(
          [...document.querySelectorAll('.mec-q:checked')].map((cb) => [cb.value, true])
        ),
        mecReasons: mec.reasons,
        mecOverrideReason,
        note: document.getElementById('kb-note').value.trim(),
        icd10: kbIcd.get()
      });
      if (mecOverrideReason) {
        S.addAuditLog('KB', 'WHO MEC Kategori 3 Dilayani', `${patient.name} (${patient.noRM}), ${methodEl.value}, ${actionType}. ${mec.reasons.join(' ')} Alasan: ${mecOverrideReason}`);
      } else {
        S.addAuditLog('KB', 'Pelayanan KB', `${patient.name} (${patient.noRM}), ${methodEl.value}, ${actionType}, WHO MEC ${mec.category}`);
      }
      S.saveState();
      S.showToast(mecOverrideReason ? 'Pelayanan KB kategori 3 tersimpan lengkap dengan alasannya.' : 'Pelayanan KB tersimpan.', 'success');
      A.renderCurrent();
    });
  });

  // ==================== 6. IMUNISASI, COLD CHAIN, KIPI, STUNTING & KPSP ====================
  let selectedVaccines = [];
  let selectedVaccinesPatientId = '';
  if (A.onPatientChange) {
    A.onPatientChange(() => {
      selectedVaccines = [];
    });
  }

  A.registerModule('imunisasi', (el) => {
    const st = S.getState();
    const pid = A.getSelectedPatientId();
    if (pid !== selectedVaccinesPatientId) {
      selectedVaccines = [];
      selectedVaccinesPatientId = pid;
    }
    const patient = S.getPatient(pid);
    // Hanya batch vaksin yang masih berlaku yang ditawarkan; yang
    // kedaluwarsa tidak boleh terlihat seperti pilihan yang wajar.
    const vaccineBatches = S.getSortedBatches().filter((b) => b.category === 'Vaksin' && Number(b.qty) > 0 && !S.isBatchExpired(b));

    el.innerHTML = `
      ${A.renderPatientSelector()}
      ${A.coldChainAlertHtml(false)}

      <div class="grid-2">
        <div class="card">
          <div class="card-header"><h2 class="card-title">${I('suntik')} Pencatatan Multi-Vaksin &amp; Batch</h2></div>
          ${!patient ? '<p class="text-muted">Pilih pasien anak/ibu di atas untuk mencatat imunisasi.</p>' : `
            <form id="form-imun">
              <div class="grid-2">
                <div class="form-group"><label for="im-date">Tanggal Imunisasi *</label><input type="date" id="im-date" required value="${S.todayISO()}" /></div>
                <div class="form-group"><label for="im-time">Jam Imunisasi</label><input type="time" id="im-time" value="${S.nowTime()}" /></div>
                <div class="form-group"><label for="im-next">Jadwal Imunisasi Berikutnya</label><input type="date" id="im-next" /></div>
              </div>
              <div class="grid-3">
                <div class="form-group">
                  <label for="im-vac">Pilih Vaksin, dari Data Induk (termasuk PCV)</label>
                  <select id="im-vac">
                    ${S.getVaccines().map((v) => `<option value="${esc(v.name)}">${esc(v.name)}</option>`).join('')}
                  </select>
                  <span class="text-muted">Kelola daftar ini di Pengaturan → Data Induk → Daftar Vaksin.</span>
                </div>
                <div class="form-group">
                  <label for="im-batch">Nomor Batch</label>
                  <input type="text" id="im-batch" list="vac-batch-list" placeholder="Ketik / pilih batch" />
                  <datalist id="vac-batch-list">
                    ${vaccineBatches.map((b) => `<option value="${esc(b.batchNumber)}">${esc(b.name)} (Stok: ${esc(b.qty)}, ED ${esc(b.expiryDate)})</option>`).join('')}
                  </datalist>
                </div>
                <div class="form-group u-form-foot">
                  <button type="button" class="btn btn-secondary u-full" id="btn-add-vac">+ Tambah Vaksin</button>
                </div>
              </div>
              <div id="vac-list-wrap" class="mb-12"></div>
              <div class="form-group"><label for="im-note">Catatan Imunisasi</label><input type="text" id="im-note" placeholder="Lokasi suntik / catatan" /></div>
              ${A.renderIcdPicker('imun-icd', 'Diagnosis ICD-10 Imunisasi (bawaan mengikuti vaksin dipilih)')}
              <button type="submit" class="btn btn-primary">Simpan Kunjungan Imunisasi</button>
            </form>
          `}
        </div>

        <div class="card">
          <div class="card-header"><h2 class="card-title">${I('salju')} Log Suhu Cold Chain Lemari Vaksin (2°C – 8°C)</h2></div>
          <form id="form-coldchain" class="grid-4">
            <div class="form-group"><label for="cc-date">Tanggal</label><input type="date" id="cc-date" required value="${S.todayISO()}" /></div>
            <div class="form-group"><label for="cc-shift">Waktu</label>
              <select id="cc-shift"><option value="Pagi">Pagi</option><option value="Sore">Sore</option></select>
            </div>
            <div class="form-group"><label for="cc-temp">Suhu (°C)</label><input type="number" step="0.1" id="cc-temp" required placeholder="-" /></div>
            <div class="form-group u-form-foot">
              <button type="submit" class="btn btn-secondary u-full">+ Catat Suhu</button>
            </div>
          </form>
          <div class="table-wrap mt-8 table-scroll-short">
            ${st.coldChainLogs.length === 0 ? '<p class="text-muted">Belum ada log suhu cold chain.</p>' : `
              <table>
                <thead><tr><th>Tanggal</th><th>Waktu</th><th>Suhu</th><th>Status</th></tr></thead>
                <tbody>
                  ${st.coldChainLogs.slice(0, 10).map((c) => {
                    const ok = Number(c.temp) >= 2 && Number(c.temp) <= 8;
                    return `<tr>
                      <td>${S.formatDateID(c.date)}</td>
                      <td>${esc(c.shift)}</td>
                      <td><strong>${esc(c.temp)}°C</strong></td>
                      <td><span class="badge ${ok ? 'badge-success' : 'badge-danger'}">${ok ? 'Normal (2-8°C)' : 'WASPADA!'}</span></td>
                    </tr>`;
                  }).join('')}
                </tbody>
              </table>
            `}
          </div>
        </div>
      </div>

      <div class="grid-2">
        <div class="card">
          <div class="card-header"><h2 class="card-title">${I('penggaris')} Kalkulator Z-Score Stunting (Permenkes 2/2020)</h2></div>
          ${!patient ? '<p class="text-muted">Pilih pasien anak di atas untuk menghitung Z-Score.</p>' : `
            <form id="form-stunting">
              <div class="grid-4">
                <div class="form-group"><label for="zs-sex">Jenis Kelamin</label>
                  <select id="zs-sex">
                    <option value="L" ${patient.sex === 'L' ? 'selected' : ''}>Laki-laki</option>
                    <option value="P" ${patient.sex === 'P' ? 'selected' : ''}>Perempuan</option>
                  </select>
                </div>
                <div class="form-group"><label for="zs-age">Usia (bulan)</label><input type="number" id="zs-age" min="0" max="60" value="${S.calcAgeMonths(patient.dob)}" /></div>
                <div class="form-group"><label for="zs-bb">Berat Badan (kg)</label><input type="number" step="0.1" id="zs-bb" required placeholder="-" /></div>
                <div class="form-group"><label for="zs-tb">TB / PB (cm)</label><input type="number" step="0.1" id="zs-tb" required placeholder="-" /></div>
              </div>
              <div id="zs-output" class="alert alert-info">Masukkan BB dan TB untuk melihat Z-Score BB/U, TB/U (Stunting), dan BB/TB.</div>
              <button type="submit" class="btn btn-primary">Simpan Hasil Z-Score</button>
            </form>
          `}
        </div>

        <div class="card">
          <div class="card-header"><h2 class="card-title">${I('balok')} Skrining KPSP Terstruktur (SDIDTK)</h2></div>
          <div class="form-group">
            <label for="kpsp-age">Pilih Kelompok Umur KPSP (Bulan)</label>
            <select id="kpsp-age">
              ${Object.keys(R.KPSP_DATA).map((m) => `<option value="${m}">Umur ${m} Bulan</option>`).join('')}
            </select>
          </div>
          <div class="scroll-box" id="kpsp-questions"></div>
          <div id="kpsp-result" class="alert alert-success mt-12">Jawab pertanyaan Ya (centang) untuk melihat kesimpulan KPSP.</div>
          <button type="button" class="btn btn-primary mt-12" id="btn-save-kpsp">Simpan Hasil KPSP</button>
        </div>
      </div>

      <div class="card">
        <div class="card-header"><h2 class="card-title">${I('peringatan')} Surveilans KIPI (Kejadian Ikutan Pasca Imunisasi)</h2></div>
        ${!patient ? '<p class="text-muted">Pilih pasien di atas untuk mencatat KIPI.</p>' : `
          <form id="form-kipi" class="grid-4">
            <div class="form-group"><label for="kp-date">Tanggal Kejadian</label><input type="date" id="kp-date" required value="${S.todayISO()}" /></div>
            <div class="form-group"><label for="kp-vac">Vaksin Terkait, dari Data Induk</label><select id="kp-vac" required>${S.getVaccines().map((v) => `<option value="${esc(v.name)}">${esc(v.name)}</option>`).join('')}</select></div>
            <div class="form-group"><label for="kp-sym">Gejala / Reaksi</label><input type="text" id="kp-sym" required placeholder="Demam >38.5°C / bengkak lokal" /></div>
            <div class="form-group"><label for="kp-act">Derajat &amp; Tindakan</label><input type="text" id="kp-act" required placeholder="Ringan - Parasetamol" /></div>
            <div class="form-group"><button type="submit" class="btn btn-warning">+ Catat Laporan KIPI</button></div>
          </form>
        `}
        ${st.kipiRecords.length > 0 ? `
          <div class="table-wrap mt-8">
            <table>
              <thead><tr><th>Tanggal</th><th>Pasien</th><th>Vaksin</th><th>Gejala</th><th>Tindakan</th></tr></thead>
              <tbody>
                ${st.kipiRecords.map((k) => {
                  const pt = S.getPatient(k.patientId);
                  return `<tr><td>${S.formatDateID(k.date)}</td><td>${pt ? esc(pt.name) : '-'}</td><td>${esc(k.vaccine)}</td><td>${esc(k.symptoms)}</td><td>${esc(k.action)}</td></tr>`;
                }).join('')}
              </tbody>
            </table>
          </div>
        ` : ''}
      </div>

      ${patient ? `
        <div class="card">
          <div class="card-header">
            <h2 class="card-title">Riwayat Imunisasi Pasien</h2>
            <button class="btn btn-sm btn-secondary" data-tpmb-act="navigate" data-tpmb-a1="surat" data-tpmb-a2="${esc(patient.id)}">Cetak Sertifikat Imunisasi</button>
          </div>
          ${st.immunizations.filter((i) => i.patientId === pid).length === 0 ? '<p class="text-muted">Belum ada riwayat imunisasi.</p>' : `
            <div class="table-wrap">
              <table>
                <thead><tr><th>Tanggal</th><th>Vaksin Diberikan &amp; Batch</th><th>Jadwal Berikutnya &amp; WA</th></tr></thead>
                <tbody>
                  ${st.immunizations.filter((i) => i.patientId === pid).map((im) => {
                    const msg = `Halo Ibu/Bapak, pengingat jadwal imunisasi lanjutan ${patient.name} di ${st.settings.practiceName} pada ${S.formatDateID(im.nextVisitDate)}.`;
                    return `<tr>
                      <td>${S.formatDateID(im.date)}</td>
                      <td>${im.vaccines.map((v) => `<span class="badge badge-info">${esc(v.name)} (Batch: ${esc(v.batch || '-')})</span>`).join(' ')}<br/>${A.icdBadgesHtml(im.icd10)}</td>
                      <td>${im.nextVisitDate ? `${S.formatDateID(im.nextVisitDate)} ` : '-'}
                        ${patient.phone && im.nextVisitDate ? `<a class="btn btn-sm btn-wa" target="_blank" rel="noopener noreferrer" href="${S.buildWaLink(patient.phone, msg)}">${I('chat')} WA</a>` : ''}
                      </td>
                    </tr>`;
                  }).join('')}
                </tbody>
              </table>
            </div>
          `}
        </div>
      ` : ''}
    `;

    // Cold chain handler
    document.getElementById('form-coldchain').addEventListener('submit', (e) => {
      e.preventDefault();
      const temp = Number(document.getElementById('cc-temp').value);
      st.coldChainLogs.unshift({
        id: S.uid('cc'),
        date: document.getElementById('cc-date').value,
        shift: document.getElementById('cc-shift').value,
        temp
      });
      S.saveState();
      S.showToast(temp >= 2 && temp <= 8 ? 'Suhu Cold Chain tercatat.' : 'PERINGATAN: Suhu di luar rentang 2-8°C!', temp >= 2 && temp <= 8 ? 'success' : 'danger');
      A.renderCurrent();
    });

    // KPSP handler
    const kpspAgeEl = document.getElementById('kpsp-age');
    const kpspQEl = document.getElementById('kpsp-questions');
    const kpspResEl = document.getElementById('kpsp-result');

    const renderKpsp = () => {
      const qs = R.KPSP_DATA[kpspAgeEl.value] || [];
      kpspQEl.innerHTML = qs.map((q, i) => `
        <label class="kpsp-item">
          <input type="checkbox" class="kpsp-cb" />
          <span>${i + 1}. ${esc(q)}</span>
        </label>
      `).join('');
      const evalKpsp = () => {
        const yesCount = document.querySelectorAll('.kpsp-cb:checked').length;
        if (yesCount === 0) {
          kpspResEl.className = 'alert alert-info mt-12';
          kpspResEl.innerHTML = '<strong>Belum dinilai.</strong> Centang jawaban Ya pada pertanyaan di atas; kesimpulan KPSP muncul sesudah ada jawaban.';
          return;
        }
        const status = yesCount >= 9 ? 'Sesuai Umur (S)' : yesCount >= 7 ? 'Meragukan (M), ulangi 2 minggu lagi' : 'Penyimpangan (P), rujuk/intervensi';
        kpspResEl.className = `alert mt-12 ${yesCount >= 9 ? 'alert-success' : yesCount >= 7 ? 'alert-warning' : 'alert-danger'}`;
        kpspResEl.innerHTML = `<strong>Skor Ya: ${yesCount} / ${qs.length}</strong>. Kesimpulan: <strong>${esc(status)}</strong>`;
      };
      document.querySelectorAll('.kpsp-cb').forEach((cb) => cb.addEventListener('change', evalKpsp));
      evalKpsp();
    };
    kpspAgeEl.addEventListener('change', renderKpsp);
    renderKpsp();

    // Hasil KPSP kini tersimpan beserta jawabannya (21 Des 2026),
    // bukan hanya tampil; skor dan kesimpulan dihitung ulang di
    // belakang layar dari jawaban itu.
    document.getElementById('btn-save-kpsp').addEventListener('click', () => {
      if (!patient) {
        S.showToast('Pilih pasien anak di atas dulu untuk menyimpan hasil KPSP.', 'danger');
        return;
      }
      const answers = [...document.querySelectorAll('.kpsp-cb')].map((cb) => cb.checked);
      const score = answers.filter(Boolean).length;
      if (score === 0) {
        S.showToast('Belum dinilai: centang jawaban Ya dulu sebelum menyimpan KPSP.', 'danger');
        return;
      }
      const status = score >= 9 ? 'Sesuai Umur (S)' : score >= 7
        ? 'Meragukan (M), ulangi 2 minggu lagi' : 'Penyimpangan (P), rujuk/intervensi';
      if (!Array.isArray(st.kpspRecords)) st.kpspRecords = [];
      st.kpspRecords.unshift({
        id: S.uid('kpsp'),
        patientId: patient.id,
        date: S.todayISO(),
        ageGroup: Number(kpspAgeEl.value),
        answers,
        score,
        status
      });
      S.addAuditLog('Imunisasi', 'Skrining KPSP', `${patient.name} (${patient.noRM}), umur ${kpspAgeEl.value} bulan, skor Ya ${score}/10, ${status}`);
      S.saveState();
      S.showToast('Hasil KPSP tersimpan.', 'success');
      A.renderCurrent();
    });

    if (!patient) return;

    // Multi-vaksin handler
    const renderVacList = () => {
      const wrap = document.getElementById('vac-list-wrap');
      if (selectedVaccines.length === 0) {
        wrap.innerHTML = '<p class="text-muted">Belum ada vaksin dipilih.</p>';
        return;
      }
      wrap.innerHTML = selectedVaccines.map((v, i) => `
        <span class="badge badge-info">${esc(v.name)} (Batch: ${esc(v.batch || '-')})
          <button type="button" class="chip-remove" aria-label="Hapus vaksin ${esc(v.name)} dari pilihan" data-vac-rm="${i}">${I('silang')}</button>
        </span>
      `).join('');
      wrap.querySelectorAll('[data-vac-rm]').forEach((b) => {
        b.addEventListener('click', () => {
          selectedVaccines.splice(Number(b.dataset.vacRm), 1);
          renderVacList();
          if (typeof updateImunDefault === 'function') updateImunDefault();
        });
      });
    };
    renderVacList();
    const imunIcd = A.setupIcdPicker('imun-icd', 'Z23');
    const updateImunDefault = () => {
      const names = selectedVaccines.map((v) => v.name.toLowerCase()).join(' ');
      imunIcd.setDefault(
        /dpt|pentavalen|pentabio|hexaxim/.test(names) ? 'Z27.1'
        : /hepatitis|hb0|hb-0|hb 0/.test(names) ? 'Z24.6'
        : /campak|measles|mr\b|mmr|rubela/.test(names) && selectedVaccines.length > 1 ? 'Z27.8'
        : 'Z23'
      );
    };

    document.getElementById('btn-add-vac').addEventListener('click', () => {
      selectedVaccines.push({
        name: document.getElementById('im-vac').value,
        batch: document.getElementById('im-batch').value.trim()
      });
      document.getElementById('im-batch').value = '';
      renderVacList();
      updateImunDefault();
    });

    document.getElementById('form-imun').addEventListener('submit', async (e) => {
      e.preventDefault();
      if (selectedVaccines.length === 0) {
        S.showToast('Tambahkan minimal 1 vaksin terlebih dahulu.', 'danger');
        return;
      }
      // Stok hanya terpotong dari batch yang benar-benar cocok: nama
      // vaksinnya sama, nomor batch-nya sama, kategorinya vaksin, dan
      // belum kedaluwarsa (20 Des 2026). Cara lama mencocokkan nomor
      // batch saja, jadi batch obat atau vaksin lain yang nomornya
      // kebetulan sama ikut berkurang, dan mutasinya tidak pernah
      // masuk kartu stok.
      const planned = [];
      const unmatched = [];
      const reserved = {};
      for (const v of selectedVaccines) {
        if (!v.batch) { unmatched.push(`${v.name} (nomor batch kosong)`); continue; }
        const sameBatch = st.pharmacyBatches.filter((b) => b.batchNumber === v.batch);
        const match = sameBatch.find((b) =>
          b.category === 'Vaksin'
          && b.name.toLowerCase() === v.name.toLowerCase()
          && !S.isBatchExpired(b)
          && Number(b.qty) - (reserved[b.id] || 0) > 0);
        if (match) {
          reserved[match.id] = (reserved[match.id] || 0) + 1;
          planned.push({ vaccine: v, batch: match });
        } else if (sameBatch.some((b) => S.isBatchExpired(b) && b.name.toLowerCase() === v.name.toLowerCase())) {
          S.showToast(`Tidak disimpan: batch ${v.batch} untuk ${v.name} sudah kedaluwarsa. Vaksin kedaluwarsa tidak boleh diberikan; periksa vial yang benar-benar dipakai.`, 'danger');
          return;
        } else if (sameBatch.length) {
          unmatched.push(`${v.name} (batch ${v.batch} di Farmasi tercatat sebagai ${sameBatch.map((b) => b.name).join('/')}, bukan vaksin ini)`);
        } else {
          unmatched.push(`${v.name} (batch ${v.batch} tidak ada di stok Farmasi)`);
        }
      }
      if (unmatched.length && !(await A.confirmAction({
        title: 'Sebagian stok vaksin tidak terpotong',
        message: `Stok hanya terpotong untuk batch yang cocok persis. Yang tidak cocok: ${unmatched.join('; ')}. Catatan imunisasinya tetap bisa disimpan, misalnya untuk vaksin program yang memang tidak masuk stok Farmasi, tetapi periksa dulu nomor batch-nya bila seharusnya cocok.`,
        confirmLabel: 'Simpan, Potong yang Cocok Saja',
        danger: false
      }))) return;
      planned.forEach(({ vaccine: v, batch: b }) => {
        b.qty = Number(b.qty) - 1;
        S.recordStockMovement({
          itemName: b.name, batchNumber: b.batchNumber, batchId: b.id, type: 'keluar',
          qtyChange: -1, balanceAfter: b.qty,
          note: `Imunisasi ${v.name} untuk ${patient.name} (${patient.noRM})`,
          ref: patient.id
        });
      });
      st.immunizations.unshift({
        id: S.uid('im'),
        patientId: patient.id,
        date: document.getElementById('im-date').value,
        time: document.getElementById('im-time').value,
        nextVisitDate: document.getElementById('im-next').value,
        vaccines: selectedVaccines.slice(),
        note: document.getElementById('im-note').value.trim(),
        icd10: imunIcd.get()
      });
      selectedVaccines = [];
      S.addAuditLog('Imunisasi', 'Pencatatan Imunisasi', `${patient.name} (${patient.noRM}): ${planned.length} batch stok terpotong${unmatched.length ? `, ${unmatched.length} tanpa potong stok (${unmatched.join('; ')})` : ''}`);
      S.saveState();
      S.showToast(planned.length
        ? `Data imunisasi tersimpan, ${planned.length} batch vaksin terpotong di kartu stok.`
        : 'Data imunisasi tersimpan tanpa memotong stok Farmasi.', 'success');
      A.renderCurrent();
    });

    // Z-Score Stunting handler
    const zsSex = document.getElementById('zs-sex');
    const zsAge = document.getElementById('zs-age');
    const zsBb = document.getElementById('zs-bb');
    const zsTb = document.getElementById('zs-tb');
    const zsOut = document.getElementById('zs-output');
    const updateZs = () => {
      const bb = parseFloat(zsBb.value);
      const tb = parseFloat(zsTb.value);
      const age = parseFloat(zsAge.value || 0);
      if (!bb || !tb) return null;
      const res = R.calcZScore(zsSex.value, age, bb, tb);
      const isStunted = res.zTBU !== null && res.zTBU < -2;
      zsOut.className = `alert ${isStunted ? 'alert-danger' : 'alert-success'}`;
      zsOut.innerHTML = `
        <div><strong>BB/U:</strong> Z = ${esc(res.zBBU)} (${esc(res.statusBBU)})</div>
        <div><strong>TB/U (Stunting):</strong> Z = ${esc(res.zTBU)} (${esc(res.statusTBU)})</div>
        <div><strong>BB/TB:</strong> Z = ${esc(res.zBBTB)} (${esc(res.statusBBTB)})</div>
      `;
      return res;
    };
    [zsSex, zsAge, zsBb, zsTb].forEach((x) => x.addEventListener('input', updateZs));

    document.getElementById('form-stunting').addEventListener('submit', (e) => {
      e.preventDefault();
      const res = updateZs();
      if (!res) return;
      st.stuntingRecords.unshift({
        id: S.uid('st'),
        patientId: patient.id,
        date: S.todayISO(),
        sex: zsSex.value,
        ageMonths: Number(zsAge.value || 0),
        bb: Number(zsBb.value),
        tb: Number(zsTb.value),
        ...res
      });
      S.saveState();
      S.showToast('Hasil Z-Score Stunting tersimpan.', 'success');
      A.renderCurrent();
    });

    // KIPI handler
    document.getElementById('form-kipi').addEventListener('submit', (e) => {
      e.preventDefault();
      st.kipiRecords.unshift({
        id: S.uid('kp'),
        patientId: patient.id,
        date: document.getElementById('kp-date').value,
        vaccine: document.getElementById('kp-vac').value.trim(),
        symptoms: document.getElementById('kp-sym').value.trim(),
        action: document.getElementById('kp-act').value.trim()
      });
      S.saveState();
      S.showToast('Laporan KIPI dicatat.', 'success');
      A.renderCurrent();
    });
  });
})();
