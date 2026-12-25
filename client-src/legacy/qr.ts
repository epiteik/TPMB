// @ts-nocheck
// Port setia dari aplikasi TPMB Pribadi (agy) berkas qr.js — lihat DATA-PLAN.md.
// Library QR Code ringkas & Konverter QRIS Statis -> Dinamis (EMVCo TLV + CRC16-CCITT)
window.TPMB_QR = (function () {
  // ---- 1. EMVCo QRIS Statis -> Dinamis ----
  function crc16ccitt(str) {
    let crc = 0xffff;
    for (let i = 0; i < str.length; i++) {
      crc ^= str.charCodeAt(i) << 8;
      for (let j = 0; j < 8; j++) {
        if ((crc & 0x8000) !== 0) {
          crc = ((crc << 1) ^ 0x1021) & 0xffff;
        } else {
          crc = (crc << 1) & 0xffff;
        }
      }
    }
    return crc.toString(16).toUpperCase().padStart(4, '0');
  }

  function parseTLV(str) {
    const tags = [];
    let i = 0;
    while (i + 4 <= str.length) {
      const tag = str.slice(i, i + 2);
      const lenStr = str.slice(i + 2, i + 4);
      const len = parseInt(lenStr, 10);
      if (isNaN(len) || i + 4 + len > str.length) break;
      const val = str.slice(i + 4, i + 4 + len);
      tags.push({ tag, val });
      i += 4 + len;
    }
    return tags;
  }

  function buildTLV(tags) {
    return tags
      .map(({ tag, val }) => {
        const s = String(val);
        return tag + String(s.length).padStart(2, '0') + s;
      })
      .join('');
  }

  // ------------------------------------------------------------------
  // Pemeriksaan QRIS statis sebelum disimpan (20 Des 2026). Sebelumnya
  // string apa pun diterima, jadi salah salin satu karakter baru
  // ketahuan di kasir, dan tidak ada yang memastikan QR itu memang
  // milik praktik ini. Di sini strukturnya dibaca ketat (TLV harus
  // habis tepat, bukan berhenti di tengah), CRC16-nya dicocokkan, dan
  // nama merchant (tag 59) dikeluarkan supaya bidan mengonfirmasinya
  // dengan mata sendiri sebelum tersimpan.
  function parseQris(rawInput) {
    // Hanya ganti baris yang dibuang. Spasi di dalam nama merchant itu
    // bagian dari datanya dan ikut dihitung panjang tag-nya, jadi
    // membuang semua spasi justru merusak QRIS yang sah.
    const raw = String(rawInput || '').replace(/[\r\n\t]+/g, '').trim();
    if (!raw) return { ok: false, error: 'String QRIS kosong.' };
    if (raw.length < 40) return { ok: false, error: 'String QRIS terlalu pendek, sepertinya terpotong saat disalin.' };
    if (!/^[\x20-\x7E]+$/.test(raw)) return { ok: false, error: 'String QRIS memuat karakter yang tidak dikenal. Salin ulang dari sumber aslinya.' };

    const tags = [];
    let i = 0;
    while (i < raw.length) {
      if (i + 4 > raw.length) return { ok: false, error: 'Struktur QRIS rusak di bagian akhir (ada sisa yang bukan tag utuh).' };
      const tag = raw.slice(i, i + 2);
      const lenStr = raw.slice(i + 2, i + 4);
      if (!/^\d{2}$/.test(tag) || !/^\d{2}$/.test(lenStr)) {
        return { ok: false, error: `Struktur QRIS rusak di sekitar posisi ${i + 1}: tag atau panjangnya bukan angka.` };
      }
      const len = parseInt(lenStr, 10);
      if (i + 4 + len > raw.length) {
        return { ok: false, error: `Tag ${tag} mengaku sepanjang ${len} karakter tetapi stringnya habis lebih dulu. Sepertinya terpotong.` };
      }
      tags.push({ tag, val: raw.slice(i + 4, i + 4 + len) });
      i += 4 + len;
    }
    const get = (t) => { const f = tags.find((x) => x.tag === t); return f ? f.val : ''; };

    const last = tags[tags.length - 1];
    if (!last || last.tag !== '63' || last.val.length !== 4) {
      return { ok: false, error: 'QRIS tidak diakhiri kode pemeriksa (CRC, tag 63). Ini bukan string QRIS utuh.' };
    }
    const expected = crc16ccitt(raw.slice(0, raw.length - 4));
    if (expected !== last.val.toUpperCase()) {
      return { ok: false, error: 'Kode pemeriksa QRIS (CRC) tidak cocok, artinya ada karakter yang berubah atau hilang saat disalin. Salin ulang string aslinya, jangan diketik tangan.' };
    }
    if (get('00') !== '01') return { ok: false, error: 'Awal string bukan format EMVCo/QRIS (tag 00 harus "01").' };
    const merchant = get('59').trim();
    if (!merchant) return { ok: false, error: 'Nama merchant (tag 59) tidak ada, jadi pemilik QR ini tidak bisa dipastikan.' };
    if (!tags.some((t) => { const n = parseInt(t.tag, 10); return n >= 26 && n <= 51; })) {
      return { ok: false, error: 'Data akun merchant (tag 26-51) tidak ada. QR ini tidak akan bisa menerima pembayaran.' };
    }
    const currency = get('53');
    if (currency && currency !== '360') return { ok: false, error: `Mata uang QR ini bukan rupiah (kode ${currency}).` };
    const country = get('58');
    if (country && country.toUpperCase() !== 'ID') return { ok: false, error: `Kode negara QR ini "${country}", bukan ID.` };
    return {
      ok: true,
      raw,
      merchant,
      city: get('60').trim(),
      postalCode: get('61').trim(),
      dynamic: get('01') === '12',
      hasAmount: Boolean(get('54'))
    };
  }

  function convertStaticQrisToDynamic(staticQris, amount) {
    const raw = String(staticQris || '').trim();
    if (!raw || raw.length < 20) {
      throw new Error('String QRIS statis tidak valid atau terlalu pendek.');
    }
    const amtNum = Math.round(Number(amount || 0));
    if (amtNum <= 0) {
      throw new Error('Nominal tagihan harus lebih dari 0.');
    }

    const check = parseQris(raw);
    if (!check.ok) throw new Error(check.error);
    const tags = parseTLV(check.raw);
    if (tags.length < 3) {
      throw new Error('Format TLV QRIS tidak dikenali.');
    }

    const filtered = tags.filter((t) => t.tag !== '63');
    // Tag 01: Point of Initiation Method -> '12' (dinamis)
    const idx01 = filtered.findIndex((t) => t.tag === '01');
    if (idx01 >= 0) {
      filtered[idx01].val = '12';
    } else {
      filtered.splice(1, 0, { tag: '01', val: '12' });
    }

    // Tag 54: Transaction Amount
    const amtStr = String(amtNum);
    const idx54 = filtered.findIndex((t) => t.tag === '54');
    if (idx54 >= 0) {
      filtered[idx54].val = amtStr;
    } else {
      const idx58 = filtered.findIndex((t) => t.tag === '58');
      if (idx58 >= 0) {
        filtered.splice(idx58, 0, { tag: '54', val: amtStr });
      } else {
        filtered.push({ tag: '54', val: amtStr });
      }
    }

    const payloadWithoutCrc = buildTLV(filtered) + '6304';
    const crc = crc16ccitt(payloadWithoutCrc);
    return payloadWithoutCrc + crc;
  }

  // ---- 2. Generator QR Code ISO/IEC 18004 (Byte mode, ECC Level L) ----
  const EXP = new Uint8Array(512);
  const LOG = new Uint8Array(256);
  (function initGF() {
    let x = 1;
    for (let i = 0; i < 255; i++) {
      EXP[i] = x;
      LOG[x] = i;
      x <<= 1;
      if (x & 0x100) x ^= 0x11d;
    }
    for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
  })();

  function gfMul(a, b) {
    if (a === 0 || b === 0) return 0;
    return EXP[LOG[a] + LOG[b]];
  }

  function rsGeneratorPoly(deg) {
    let poly = [1];
    for (let i = 0; i < deg; i++) {
      const next = new Array(poly.length + 1).fill(0);
      const factor = EXP[i];
      for (let j = 0; j < poly.length; j++) {
        next[j] ^= poly[j];
        next[j + 1] ^= gfMul(poly[j], factor);
      }
      poly = next;
    }
    return poly;
  }

  function rsEncode(data, ecCount) {
    const gen = rsGeneratorPoly(ecCount);
    const res = new Array(data.length + ecCount).fill(0);
    for (let i = 0; i < data.length; i++) res[i] = data[i];
    for (let i = 0; i < data.length; i++) {
      const coef = res[i];
      if (coef !== 0) {
        for (let j = 0; j < gen.length; j++) {
          res[i + j] ^= gfMul(gen[j], coef);
        }
      }
    }
    return res.slice(data.length);
  }

  // Version table for ECC Level L: [version, totalCodewords, ecPerBlock, blocksG1, dataPerBlockG1, blocksG2, dataPerBlockG2]
  const VER_L = [
    null,
    [1, 26, 7, 1, 19, 0, 0],
    [2, 44, 10, 1, 34, 0, 0],
    [3, 70, 15, 1, 55, 0, 0],
    [4, 100, 20, 1, 80, 0, 0],
    [5, 134, 26, 1, 108, 0, 0],
    [6, 172, 18, 2, 68, 0, 0],
    [7, 196, 20, 2, 78, 0, 0],
    [8, 242, 24, 2, 97, 0, 0],
    [9, 292, 30, 2, 116, 0, 0],
    [10, 346, 18, 2, 68, 2, 69],
    [11, 404, 20, 4, 81, 0, 0],
    [12, 466, 24, 2, 92, 2, 93],
    [13, 532, 26, 4, 107, 0, 0],
    [14, 581, 30, 3, 115, 1, 116],
    [15, 655, 22, 5, 87, 1, 88],
    [16, 733, 24, 5, 98, 1, 99],
    [17, 815, 28, 1, 107, 5, 108],
    [18, 901, 30, 5, 120, 1, 121],
    [19, 991, 28, 3, 113, 4, 114],
    [20, 1085, 28, 3, 107, 5, 108]
  ];

  const ALIGN_POS = [
    [], [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34],
    [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50], [6, 30, 54],
    [6, 32, 58], [6, 34, 62], [6, 26, 46, 66], [6, 26, 48, 70],
    [6, 26, 50, 74], [6, 30, 54, 78], [6, 30, 56, 82], [6, 30, 58, 86], [6, 34, 62, 90]
  ];

  function toUtf8Bytes(str) {
    const out = [];
    for (let i = 0; i < str.length; i++) {
      let c = str.charCodeAt(i);
      if (c < 0x80) out.push(c);
      else if (c < 0x800) {
        out.push(0xc0 | (c >> 6), 0x80 | (c & 0x3f));
      } else {
        out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
      }
    }
    return out;
  }

  function makeMatrix(text) {
    const bytes = toUtf8Bytes(text);
    let ver = 1;
    let spec = null;
    for (let v = 1; v < VER_L.length; v++) {
      const s = VER_L[v];
      const cap = s[3] * s[4] + s[5] * s[6];
      const headerBits = 4 + (v < 10 ? 8 : 16);
      const neededBytes = Math.ceil((headerBits + bytes.length * 8) / 8);
      if (neededBytes <= cap) {
        ver = v;
        spec = s;
        break;
      }
    }
    if (!spec) throw new Error('Data QR terlalu panjang.');

    const totalData = spec[3] * spec[4] + spec[5] * spec[6];
    const bits = [];
    const pushBits = (val, len) => {
      for (let i = len - 1; i >= 0; i--) bits.push((val >> i) & 1);
    };

    pushBits(0b0100, 4); // Byte mode
    pushBits(bytes.length, ver < 10 ? 8 : 16);
    bytes.forEach((b) => pushBits(b, 8));
    const maxBits = totalData * 8;
    for (let i = 0; i < 4 && bits.length < maxBits; i++) bits.push(0);
    while (bits.length % 8 !== 0) bits.push(0);
    const padBytes = [0xec, 0x11];
    let padIdx = 0;
    while (bits.length < maxBits) {
      pushBits(padBytes[padIdx % 2], 8);
      padIdx++;
    }

    const dataCodewords = [];
    for (let i = 0; i < bits.length; i += 8) {
      let b = 0;
      for (let j = 0; j < 8; j++) b = (b << 1) | bits[i + j];
      dataCodewords.push(b);
    }

    // Split into blocks & compute RS
    const ecPerBlock = spec[2];
    const blocks = [];
    let offset = 0;
    for (let i = 0; i < spec[3]; i++) {
      const d = dataCodewords.slice(offset, offset + spec[4]);
      offset += spec[4];
      blocks.push({ data: d, ec: rsEncode(d, ecPerBlock) });
    }
    for (let i = 0; i < spec[5]; i++) {
      const d = dataCodewords.slice(offset, offset + spec[6]);
      offset += spec[6];
      blocks.push({ data: d, ec: rsEncode(d, ecPerBlock) });
    }

    const finalCodewords = [];
    const maxDataLen = Math.max(spec[4], spec[6]);
    for (let i = 0; i < maxDataLen; i++) {
      for (const blk of blocks) {
        if (i < blk.data.length) finalCodewords.push(blk.data[i]);
      }
    }
    for (let i = 0; i < ecPerBlock; i++) {
      for (const blk of blocks) {
        finalCodewords.push(blk.ec[i]);
      }
    }

    const size = ver * 4 + 17;
    const mat = Array.from({ length: size }, () => new Int8Array(size).fill(-1));
    const isFunc = Array.from({ length: size }, () => new Uint8Array(size));

    const setMod = (r, c, val, fn = true) => {
      if (r < 0 || r >= size || c < 0 || c >= size) return;
      mat[r][c] = val ? 1 : 0;
      if (fn) isFunc[r][c] = 1;
    };

    const drawFinder = (r, c) => {
      for (let dr = -1; dr <= 7; dr++) {
        for (let dc = -1; dc <= 7; dc++) {
          const rr = r + dr;
          const cc = c + dc;
          if (rr < 0 || rr >= size || cc < 0 || cc >= size) continue;
          const inBox = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
          const isDark = inBox && (dr === 0 || dr === 6 || dc === 0 || dc === 6 || (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4));
          setMod(rr, cc, isDark, true);
        }
      }
    };

    drawFinder(0, 0);
    drawFinder(0, size - 7);
    drawFinder(size - 7, 0);

    // Timing patterns
    for (let i = 8; i < size - 8; i++) {
      setMod(6, i, i % 2 === 0, true);
      setMod(i, 6, i % 2 === 0, true);
    }

    // Alignment patterns
    const apos = ALIGN_POS[ver];
    for (const ar of apos) {
      for (const ac of apos) {
        if ((ar === 6 && ac === 6) || (ar === 6 && ac === size - 7) || (ar === size - 7 && ac === 6)) continue;
        for (let dr = -2; dr <= 2; dr++) {
          for (let dc = -2; dc <= 2; dc++) {
            const isDark = Math.abs(dr) === 2 || Math.abs(dc) === 2 || (dr === 0 && dc === 0);
            setMod(ar + dr, ac + dc, isDark, true);
          }
        }
      }
    }

    // Reserve format & version info
    for (let i = 0; i < 9; i++) {
      if (i !== 6) {
        isFunc[8][i] = 1;
        isFunc[i][8] = 1;
      }
    }
    for (let i = 0; i < 8; i++) {
      isFunc[8][size - 1 - i] = 1;
      isFunc[size - 1 - i][8] = 1;
    }
    setMod(size - 8, 8, 1, true); // Dark module

    if (ver >= 7) {
      for (let i = 0; i < 6; i++) {
        for (let j = 0; j < 3; j++) {
          isFunc[i][size - 11 + j] = 1;
          isFunc[size - 11 + j][i] = 1;
        }
      }
    }

    // Place data bits
    const allBits = [];
    finalCodewords.forEach((cw) => {
      for (let i = 7; i >= 0; i--) allBits.push((cw >> i) & 1);
    });
    let bitIdx = 0;
    let up = true;
    for (let right = size - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5;
      for (let vert = 0; vert < size; vert++) {
        const r = up ? size - 1 - vert : vert;
        for (let lr = 0; lr < 2; lr++) {
          const c = right - lr;
          if (!isFunc[r][c]) {
            const bit = bitIdx < allBits.length ? allBits[bitIdx++] : 0;
            mat[r][c] = bit;
          }
        }
      }
      up = !up;
    }

    // Apply mask 0: (r + c) % 2 === 0
    const maskId = 0;
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        if (!isFunc[r][c] && (r + c) % 2 === 0) {
          mat[r][c] ^= 1;
        }
      }
    }

    // Format info for ECC L (01) + mask 0 (000) -> 5-bit data = 01000
    // BCH(15,5) + XOR 101010000010010 -> precomputed for (L, mask 0) = 0x77C4 (111011111000100)
    const fmt = 0x77c4;
    for (let i = 0; i < 15; i++) {
      const bit = (fmt >> (14 - i)) & 1;
      // Copy 1 (top-left)
      if (i < 6) setMod(8, i, bit, true);
      else if (i < 8) setMod(8, i + 1, bit, true);
      else if (i === 8) setMod(7, 8, bit, true);
      else setMod(14 - i, 8, bit, true);

      // Copy 2 (bottom-left & top-right)
      if (i < 7) setMod(size - 1 - i, 8, bit, true);
      else setMod(8, size - 15 + i, bit, true);
    }

    // Version info for ver >= 7
    if (ver >= 7) {
      let rem = ver;
      for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >> 11) * 0x1f25);
      const vbits = (ver << 12) | rem;
      for (let i = 0; i < 18; i++) {
        const bit = (vbits >> i) & 1;
        const a = size - 11 + (i % 3);
        const b = Math.floor(i / 3);
        setMod(a, b, bit, true);
        setMod(b, a, bit, true);
      }
    }

    return mat;
  }

  function toSvg(text, pxSize = 220) {
    const mat = makeMatrix(text);
    const n = mat.length;
    const quiet = 4;
    const total = n + quiet * 2;
    let paths = '';
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        if (mat[r][c] === 1) {
          paths += `<rect x="${c + quiet}" y="${r + quiet}" width="1" height="1"/>`;
        }
      }
    }
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total}" width="${pxSize}" height="${pxSize}" shape-rendering="crispEdges"><rect width="${total}" height="${total}" fill="#ffffff"/><g fill="#000000">${paths}</g></svg>`;
  }

  return {
    crc16ccitt,
    parseQris,
    convertStaticQrisToDynamic,
    toSvg
  };
})();
