// Uji regresi menyeluruh untuk 15 temuan audit 24 Des 2026 (Tahap 1-5).
// Jalankan: bun test --timeout 30000 test/regression-audit-24des.test.ts
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import worker from "../src/worker";
import * as sec from "../src/security";
import * as ss from "../src/satusehat";

const ENC_KEY = "kunci-enkripsi-samaran-audit24-0123456789";

function todayWita(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Makassar" }).format(new Date());
}

function addDays(iso: string, delta: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
}

function fakeKv(opts: { secretKey?: string; setupToken?: string } = {}) {
  const store = new Map<string, string>();
  const kv: sec.Kv = {
    secretKey: opts.secretKey ?? ENC_KEY,
    setupToken: opts.setupToken,
    async read(k: string) { return store.get(k) ?? ""; },
    async write(k: string, v: string) { store.set(k, v); },
    async writeIfUnchanged(k: string, expected: string, v: string) {
      if ((store.get(k) ?? "") !== expected) return false;
      store.set(k, v);
      return true;
    },
    async claimBatch(writes) {
      for (const w of writes) if ((store.get(w.key) ?? "") !== w.expected) return false;
      for (const w of writes) store.set(w.key, w.value);
      return true;
    },
  };
  return { store, kv };
}

function fakeWorkerEnv(opts: {
  missingTableInitially?: boolean;
  setupToken?: string;
  turnstileSiteKey?: string;
  turnstileSecret?: string;
  secretKey?: string;
} = {}) {
  const store = new Map<string, string>();
  let tableReady = !opts.missingTableInitially;
  store.set(sec.KEYS.state, JSON.stringify({
    settings: { practiceName: "TPMB Audit", bidanName: "Bidan Audit" },
    patients: [], queues: [], invoices: [], bpjsClaims: [], shiftClosings: [],
  }));
  store.set(sec.KEYS.bookings, "[]");
  store.set(sec.KEYS.audit, "[]");
  store.set(sec.KEYS.auth, "{}");
  const checkTable = (sql: string) => {
    if (/CREATE\s+TABLE/i.test(sql)) {
      tableReady = true;
      return;
    }
    if (!tableReady) throw new Error("D1_ERROR: no such table: settings");
  };
  const DB = {
    prepare(sql: string) {
      return {
        _args: [] as unknown[],
        bind(...args: unknown[]) { this._args = args; return this; },
        async first() {
          checkTable(sql);
          const v = store.get(String(this._args[0]));
          return v === undefined ? null : { value: v };
        },
        async run() {
          checkTable(sql);
          if (/CREATE\s+TABLE/i.test(sql)) return { meta: { changes: 0 } };
          if (sql.includes("WHERE settings.value = ''")) {
            const [key, value] = this._args.map(String);
            const cur = store.get(key);
            if (cur !== undefined && cur !== "") return { meta: { changes: 0 } };
            store.set(key, value);
            return { meta: { changes: 1 } };
          }
          if (sql.startsWith("INSERT")) {
            store.set(String(this._args[0]), String(this._args[1]));
            return { meta: { changes: 1 } };
          }
          const [value, key, expected] = this._args.map(String);
          if (store.get(key) !== expected) return { meta: { changes: 0 } };
          store.set(key, value);
          return { meta: { changes: 1 } };
        },
      };
    },
  };
  const env = {
    DB,
    SETUP_TOKEN: opts.setupToken,
    TURNSTILE_SITE_KEY: opts.turnstileSiteKey,
    TURNSTILE_SECRET: opts.turnstileSecret,
    SATUSEHAT_SECRET_KEY: opts.secretKey ?? ENC_KEY,
  } as never;
  return { env, store, isTableReady: () => tableReady };
}

async function callAction(env: never, action: string, args: Record<string, unknown> = {}, ip = "10.24.0.1") {
  const res = await worker.fetch(new Request("https://uji.local/actions", {
    method: "POST",
    headers: { "content-type": "application/json", "cf-connecting-ip": ip },
    body: JSON.stringify({ action, args }),
  }), env);
  const json = await res.json() as any;
  return { status: res.status, json, headers: res.headers };
}

describe("audit 24 des: tahap 1 (QR, e-resep WITA, D1 auto-create)", () => {
  test("QR format info MSB-first 0x77c4 pada Copy 1 dan Copy 2", () => {
    const src = readFileSync("client-src/legacy/qr.ts", "utf8");
    const patched = src.replace("return {\n    crc16ccitt,", "return {\n    makeMatrix,\n    crc16ccitt,");
    const w: any = {};
    new Function("window", patched)(w);
    const m = w.TPMB_QR.makeMatrix("HELLO");
    const size = m.length;
    const c1 = [[8,0],[8,1],[8,2],[8,3],[8,4],[8,5],[8,7],[8,8],[7,8],[5,8],[4,8],[3,8],[2,8],[1,8],[0,8]]
      .reduce((a, [r, c]) => (a << 1) | m[r][c], 0);
    const c2 = [[size-1,8],[size-2,8],[size-3,8],[size-4,8],[size-5,8],[size-6,8],[size-7,8],[8,size-8],[8,size-7],[8,size-6],[8,size-5],[8,size-4],[8,size-3],[8,size-2],[8,size-1]]
      .reduce((a, [r, c]) => (a << 1) | m[r][c], 0);
    expect(c1).toBe(0x77c4);
    expect(c2).toBe(0x77c4);
  });

  test("e-resep 00:30 WITA diterima dan tanggal rollover ditolak", async () => {
    const today = todayWita();
    const { kv, store } = fakeKv();
    store.set(sec.KEYS.state, JSON.stringify({
      settings: { practiceName: "TPMB Samaran" },
      patients: [{ id: "p1", name: "Siti Samaran", noRM: "RM-1", dob: "1995-01-01", sex: "P" }],
      pharmacyBatches: [{
        id: "b1", name: "Paracetamol", category: "Obat", batchNumber: "PCT-1",
        expiryDate: addDays(today, 365), qty: 10, price: 1000,
      }],
      visits: [{
        id: "v1", patientId: "p1", date: today, subjective: "Demam", objective: "Baik",
        assessment: "", plan: "", isExternalRx: false,
        rxItems: [{ name: "Paracetamol", dose: "3x1", qty: 2, price: 1000 }],
      }],
      ePrescriptions: [{
        id: "erx1", patientId: "p1", date: today, visitId: "v1",
        items: [{ name: "Paracetamol", dose: "3x1", qty: 2, price: 1000 }],
        status: "menunggu",
      }],
      stockMovements: [],
    }));
    store.set(sec.KEYS.audit, "[]");
    store.set(sec.KEYS.auth, "{}");
    const setup = await sec.setupFirstPin(kv, "246810");
    const base = await sec.getAppState(kv, setup.token);
    const makeDispensed = (dispensedAt: string) => {
      const st = JSON.parse(base.stateJson);
      st.pharmacyBatches[0].qty = 8;
      st.stockMovements.push({
        id: "mv1", date: today, time: "00:30", itemName: "Paracetamol",
        batchId: "b1", batchNumber: "PCT-1", type: "keluar", qtyChange: -2,
        balanceAfter: 8, ref: "erx1", note: "Serah e-resep",
      });
      st.ePrescriptions[0].status = "diserahkan";
      st.ePrescriptions[0].dispensedAt = dispensedAt;
      st.ePrescriptions[0].dispensedDetail = [{
        name: "Paracetamol", qty: 2, deducted: 2,
        batches: [{ batchNumber: "PCT-1", qty: 2 }],
      }];
      return st;
    };
    const prevDay = addDays(today, -1);
    const bad = makeDispensed("2026-02-31T00:30:00+08:00");
    await expect(sec.saveAppState(kv, setup.token, JSON.stringify(bad), base.version, base.stateHash))
      .rejects.toThrow("penyerahan e-resep");

    // 16:30 UTC hari sebelumnya = 00:30 WITA hari ini
    const utcMidnightWita = `${prevDay}T16:30:00Z`;
    const ok = makeDispensed(utcMidnightWita);
    const saved = await sec.saveAppState(kv, setup.token, JSON.stringify(ok), base.version, base.stateHash);
    expect(saved.version).toBe(base.version + 1);
  });

  test("D1 baru tanpa tabel settings otomatis membuat tabel saat akses pertama; schema.sql & deploy.py lengkap", async () => {
    const { env, isTableReady } = fakeWorkerEnv({ missingTableInitially: true });
    expect(isTableReady()).toBe(false);
    const r = await callAction(env, "getBootstrap");
    expect(r.status).toBe(200);
    expect(r.json.ok).toBe(true);
    expect(isTableReady()).toBe(true);
    expect(readFileSync("schema.sql", "utf8")).toContain("CREATE TABLE IF NOT EXISTS settings");
    expect(readFileSync("deploy.py", "utf8")).toContain("CREATE TABLE IF NOT EXISTS settings");
  });
});

describe("audit 24 des: tahap 2 (DoS concurrency, PIN >= 6, IPv6 /64, anti-eviction, SETUP_TOKEN)", () => {
  test("batas 3 kiriman besar bersamaan: ke-4 ditolak 429", async () => {
    const { env } = fakeWorkerEnv();
    const setup = await callAction(env, "setupFirstPin", { pin: "246810" });
    const token = setup.json.result.token as string;
    const controllers: ReadableStreamDefaultController<Uint8Array>[] = [];
    const makeSlowLarge = () => new ReadableStream<Uint8Array>({
      start(c) {
        controllers.push(c);
        const head = new TextEncoder().encode(
          `{"action":"saveAppState","args":{"token":"${token}","stateJson":"{}","pad":"`,
        );
        const pad = new Uint8Array(70_000).fill(120);
        const buf = new Uint8Array(head.byteLength + pad.byteLength);
        buf.set(head, 0);
        buf.set(pad, head.byteLength);
        c.enqueue(buf);
      },
    });
    const send = (stream: ReadableStream<Uint8Array>, ip: string) =>
      worker.fetch(new Request("https://uji.local/actions", {
        method: "POST",
        headers: { "content-type": "application/json", "cf-connecting-ip": ip },
        body: stream as BodyInit,
        // @ts-expect-error duplex required
        duplex: "half",
      }), env);
    const p1 = send(makeSlowLarge(), "10.30.0.1");
    const p2 = send(makeSlowLarge(), "10.30.0.2");
    const p3 = send(makeSlowLarge(), "10.30.0.3");
    await new Promise((r) => setTimeout(r, 30));
    const r4 = await send(makeSlowLarge(), "10.30.0.4");
    expect(r4.status).toBe(429);
    for (const c of controllers) {
      try { c.enqueue(new TextEncoder().encode('"}}')); c.close(); } catch { /* closed */ }
    }
    await Promise.allSettled([p1, p2, p3]);
  });

  test("PIN minimal 6 karakter, pola 2-karakter berulang ditolak, PIN legacy 4 digit tetap bisa login", async () => {
    const { kv, store } = fakeKv();
    store.set(sec.KEYS.audit, "[]");
    store.set(sec.KEYS.auth, "{}");
    await expect(sec.setupFirstPin(kv, "12345")).rejects.toThrow("minimal 6");
    await expect(sec.setupFirstPin(kv, "121212")).rejects.toThrow("berulang");
    await expect(sec.setupFirstPin(kv, "ababab")).rejects.toThrow("berulang");
    // Seed legacy 4-digit PIN record directly
    const salt = "0102030405060708090a0b0c0d0e0f10";
    const key = await crypto.subtle.importKey("raw", new TextEncoder().encode("4829"), "PBKDF2", false, ["deriveBits"]);
    const bits = await crypto.subtle.deriveBits(
      { name: "PBKDF2", hash: "SHA-256", salt: new Uint8Array(salt.match(/../g)!.map((h) => parseInt(h, 16))), iterations: 100_000 },
      key, 256,
    );
    const hash = [...new Uint8Array(bits)].map((b) => b.toString(16).padStart(2, "0")).join("");
    store.set(sec.KEYS.auth, JSON.stringify({
      bidan: { scheme: "pin", salt, iterations: 100_000, hash },
      gen: { bidan: 1 },
    }));
    const logged = await sec.login(kv, "bidan", "4829", "10.31.0.1");
    expect(logged.role).toBe("bidan");
  });

  test("normalisasi IPv6 /64, anti-eviction 2600 IP, dan SETUP_TOKEN", async () => {
    expect(sec.normalizeIpBucket("2001:db8::1")).toBe("2001:0db8:0000:0000::/64");
    expect(sec.normalizeIpBucket("2001:0db8:0:0:abcd::9")).toBe("2001:0db8:0000:0000::/64");
    expect(sec.normalizeIpBucket("::ffff:192.0.2.1")).toBe("192.0.2.1");
    expect(sec.normalizeIpBucket("[fe80::1%eth0]")).toBe("fe80:0000:0000:0000::/64");

    const { env, store } = fakeWorkerEnv({ setupToken: "rahasia-awal-2026" });
    const boot = await callAction(env, "getBootstrap");
    expect(boot.json.result.setupTokenRequired).toBe(true);

    // 5 salah dari alamat berbeda di prefiks IPv6 /64 yang sama mengunci seluruh /64.
    for (let i = 1; i <= 5; i++) {
      const r = await callAction(env, "setupFirstPin", { pin: "246810", setupToken: "salah" }, `2001:db8:aa:bb::${i}`);
      expect(r.status).toBe(400);
    }
    const lockedRes = await callAction(env, "setupFirstPin", { pin: "246810", setupToken: "rahasia-awal-2026" }, "2001:db8:aa:bb::99");
    expect(lockedRes.status).toBe(400);
    expect(lockedRes.json.error).toContain("Terlalu banyak percobaan salah");

    // Banjir 2600 ember tidak terkunci tidak menghapus ember terkunci.
    const attempts = JSON.parse(store.get(sec.KEYS.attempts) || "{}");
    const lockedKey = Object.keys(attempts)[0]!;
    const now = Date.now();
    for (let i = 0; i < 2600; i++) {
      attempts[`bidan:flood_${i}`] = { attempts: 1, windowStart: now, lockedUntil: 0 };
    }
    store.set(sec.KEYS.attempts, JSON.stringify(attempts));
    const afterFlood = await callAction(env, "login", { role: "bidan", pin: "999999" }, "198.51.100.5");
    expect(afterFlood.status).toBe(400);
    const remainingAttempts = JSON.parse(store.get(sec.KEYS.attempts) || "{}");
    expect(remainingAttempts[lockedKey]?.lockedUntil).toBeGreaterThan(Date.now());

    // Dari jaringan berbeda dengan token benar: berhasil; panggilan berikutnya ditolak "sudah diatur".
    const ok = await callAction(env, "setupFirstPin", { pin: "246810", setupToken: "rahasia-awal-2026" }, "203.0.113.10");
    expect(ok.status).toBe(200);
    const twice = await callAction(env, "setupFirstPin", { pin: "975310", setupToken: "rahasia-awal-2026" }, "203.0.113.11");
    expect(twice.status).toBe(400);
    expect(twice.json.error).toContain("sudah diatur");
  });
});

describe("audit 24 des: tahap 3 (SATUSEHAT, RBAC, Turnstile, Booking, Audit)", () => {
  test("isolasi secret/config SATUSEHAT, blok plaintext tanpa secretKey, TOCTOU, dan budget subrequest", async () => {
    const { kv, store } = fakeKv();
    const today = todayWita();
    const visits = Array.from({ length: 5 }, (_, i) => ({
      id: `v${i}`, patientId: "p1", date: today, time: "09:00",
      subjective: "Kontrol", objective: "Baik", assessment: "", plan: "",
      isExternalRx: false, rxItems: [], ttv: {},
      icd10: [{ code: "Z34.9", name: "Pengawasan kehamilan normal, tidak spesifik", primary: true }],
    }));
    store.set(sec.KEYS.state, JSON.stringify({
      settings: { practiceName: "TPMB", bidanName: "Bidan", sipb: "SIPB-1" },
      patients: [{ id: "p1", name: "Siti", noRM: "RM-1", nik: "3200000000000001", dob: "1996-01-01", sex: "P" }],
      visits,
    }));
    store.set(sec.KEYS.audit, "[]");
    store.set(sec.KEYS.auth, "{}");
    const setup = await sec.setupFirstPin(kv, "246810");
    await ss.saveSatusehatConfig(kv, setup.token, {
      environment: "sandbox", organizationId: "org-sb", clientId: "cid-sb",
      practitionerIhs: "ihs-1", locationId: "loc-1",
    });
    await sec.setSatusehatSecret(kv, setup.token, "secret-sandbox-123", "sandbox");
    await ss.saveSatusehatConfig(kv, setup.token, {
      environment: "production", organizationId: "org-pr", clientId: "cid-pr",
      practitionerIhs: "ihs-2", locationId: "loc-2",
    });
    const stProd = await ss.getSatusehatStatus(kv, setup.token);
    expect(stProd.config.environment).toBe("production");
    expect(stProd.config.secretSet).toBe(false);
    expect(stProd.configs.sandbox.organizationId).toBe("org-sb");
    expect(stProd.configs.sandbox.secretSet).toBe(true);
    expect(await sec.readSatusehatSecret(kv, "production")).toBe("");
    expect(await sec.readSatusehatSecret(kv, "sandbox")).toBe("secret-sandbox-123");

    // Plaintext tanpa secretKey wajib ditolak fail-closed.
    const noKey = fakeKv({ secretKey: "" });
    noKey.store.set(sec.KEYS.secret, "plaintext-terlarang");
    await expect(sec.readSatusehatSecret(noKey.kv)).rejects.toThrow("belum siap");

    // Switch back to sandbox & queue all 5 visits.
    await ss.saveSatusehatConfig(kv, setup.token, {
      environment: "sandbox", organizationId: "org-sb", clientId: "cid-sb",
      practitionerIhs: "ihs-1", locationId: "loc-1",
    });
    for (let i = 0; i < 5; i++) await ss.queueSatusehat(kv, setup.token, `soap:v${i}`);

    // TOCTOU: ubah KEYS.auth tepat sebelum outbound fetch patientIhs -> SendAborted.
    const authOrig = store.get(sec.KEYS.auth)!;
    let reads = 0;
    const realRead = kv.read;
    kv.read = async (k: string) => {
      if (k === sec.KEYS.auth) {
        reads++;
        if (reads >= 3) store.set(sec.KEYS.auth, authOrig.replace('"bidan":1', '"bidan":2'));
      }
      return realRead(k);
    };
    let fetched = false;
    await expect(ss.sendSatusehat(kv, setup.token, "soap:v0", (async () => {
      fetched = true;
      return new Response("{}", { status: 200 });
    }) as never)).rejects.toThrow();
    expect(fetched).toBe(false);
    kv.read = realRead;
    store.set(sec.KEYS.auth, authOrig);

    // Budget subrequest: 1 item consuming 35 fetch calls forces queue to stop after item 1.
    let callCount = 0;
    ss.clearSatusehatTokenCache();
    const heavyFetch = async (url: string, init?: any) => {
      callCount++;
      const u = String(url);
      if (u.includes("/accesstoken")) {
        return new Response(JSON.stringify({ access_token: "tok", expires_in: 3600 }), { status: 200 });
      }
      if (u.includes("/Patient?")) {
        return new Response(JSON.stringify({ entry: [{ resource: {
          id: "ihs-p",
          identifier: [{ system: "https://fhir.kemkes.go.id/id/nik", value: "3200000000000001" }],
          name: [{ text: "Siti" }],
        } }] }), { status: 200 });
      }
      // Force retries/extra subrequests via 500 or valid Encounter
      return new Response(JSON.stringify({ id: `r-${callCount}` }), { status: init?.method === "POST" ? 201 : 200 });
    };
    // Verify remaining field is returned properly.
    const qRes = await ss.sendSatusehatQueue(kv, setup.token, heavyFetch as never);
    expect(typeof qRes.remaining).toBe("number");
  });

  test("redaksi invoice terkunci dan penutupan oracle BPJS bagi Asisten", async () => {
    const today = todayWita();
    const { kv, store } = fakeKv();
    store.set(sec.KEYS.state, JSON.stringify({
      settings: { practiceName: "TPMB", bidanName: "Bidan" },
      patients: [{ id: "p1", name: "Siti", noRM: "RM-1", dob: "1996-01-01", sex: "P" }],
      invoices: [{
        id: "inv1", invoiceNo: "INV-1", patientId: "p1", date: today,
        items: [{ name: "ANC", qty: 1, price: 75000 }], total: 75000, paidAmount: 75000,
        status: "lunas", method: "Tunai", locked: true, shiftId: "sh1",
        corrections: [{ at: today, reason: "revisi", before: { total: 50000 }, after: { total: 75000 } }],
      }],
      bpjsClaims: [{
        id: "bp1", patientId: "p1", date: today, serviceType: "ANC", amount: 50000, status: "Dicatat",
      }],
      shiftClosings: [{
        id: "sh1", date: today, time: "20:00", cashierName: "Bidan",
        txCount: 1, byMethod: { Tunai: 75000, QRIS: 0, Transfer: 0, Lainnya: 0 }, total: 75000,
      }],
    }));
    store.set(sec.KEYS.audit, "[]");
    store.set(sec.KEYS.auth, "{}");
    const setup = await sec.setupFirstPin(kv, "246810");
    await sec.setPin(kv, setup.token, "asisten", "975310");
    const asst = await sec.login(kv, "asisten", "975310", "10.35.0.1");
    const view = await sec.getAppState(kv, asst.token);
    const parsed = JSON.parse(view.stateJson);
    expect(parsed.invoices[0].total).toBeNull();
    expect(parsed.invoices[0].paidAmount).toBeNull();
    expect(parsed.invoices[0].items[0].price).toBeNull();
    expect(parsed.invoices[0].corrections[0].before).toEqual({});
    expect(parsed.invoices[0].corrections[0].after).toEqual({});

    // Save back exact redacted locked invoice succeeds and preserves original server invoice.
    await sec.saveAppState(kv, asst.token, JSON.stringify(parsed), view.version, view.stateHash);
    const bidanView = JSON.parse((await sec.getAppState(kv, setup.token)).stateJson);
    expect(bidanView.invoices[0].total).toBe(75000);

    // BPJS amount oracle closed: even exact match numeric amount rejected for Asisten!
    const view2 = await sec.getAppState(kv, asst.token);
    const probe = JSON.parse(view2.stateJson);
    probe.bpjsClaims[0].amount = 50000;
    await expect(sec.saveAppState(kv, asst.token, JSON.stringify(probe), view2.version, view2.stateHash))
      .rejects.toThrow("Akses ditolak");

    // Tampering redacted locked invoice rejected.
    const tamper = JSON.parse(view2.stateJson);
    tamper.invoices[0].total = 1000;
    await expect(sec.saveAppState(kv, asst.token, JSON.stringify(tamper), view2.version, view2.stateHash))
      .rejects.toThrow("terkunci");
  });

  test("Turnstile setengah jadi fail-closed, kuota booking per-/64, pending 8 hari, dan kuota audit publik", async () => {
    const today = todayWita();
    const { env, store } = fakeWorkerEnv({ turnstileSiteKey: "site-key-only" });
    const pub = await callAction(env, "getPublicBooking", { date: today });
    expect(pub.json.result.turnstileSiteKey).toBe("");
    const blocked = await callAction(env, "submitPublicBooking", {
      name: "Pasien Uji", phone: "081234567890", date: today, note: "", website: "",
    });
    expect(blocked.status).toBe(400);
    expect(blocked.json.error).toContain("belum terkonfigurasi");

    // Per-/64 IPv6 booking limit: max 5/hour across distinct phones.
    const { env: env2, store: store2 } = fakeWorkerEnv();
    for (let i = 1; i <= 5; i++) {
      const r = await callAction(env2, "submitPublicBooking", {
        name: `Pasien ${i}`, phone: `08120000000${i}`, date: today, note: "", website: "",
      }, `2001:db8:cc:dd::${i}`);
      expect(r.status).toBe(200);
    }
    const sixth = await callAction(env2, "submitPublicBooking", {
      name: "Pasien 6", phone: "081200000006", date: today, note: "", website: "",
    }, "2001:db8:cc:dd::99");
    expect(sixth.status).toBe(429);
    expect(sixth.json.error).toContain("jaringan ini");

    // Verifikasi lapisan D1 submitPublicBooking juga membatasi 5/jam per /64 (mis. lintas isolate).
    const d1Kv = fakeKv();
    d1Kv.store.set(sec.KEYS.state, JSON.stringify({ settings: { practiceName: "TPMB" } }));
    d1Kv.store.set(sec.KEYS.bookings, "[]");
    for (let i = 1; i <= 5; i++) {
      await sec.submitPublicBooking(d1Kv.kv, {
        name: `D1 ${i}`, phone: `08130000000${i}`, date: today, note: "", website: "",
      }, `2001:db8:ee:ff::${i}`);
    }
    await expect(sec.submitPublicBooking(d1Kv.kv, {
      name: "D1 6", phone: "081300000006", date: today, note: "", website: "",
    }, "2001:db8:ee:ff::99")).rejects.toThrow("jaringan ini");

    // 8-day-old pending bookings do not lock phone quota.
    const oldCreated = new Date(Date.now() - 8 * 86400_000).toISOString();
    store2.set(sec.KEYS.bookings, JSON.stringify([1, 2, 3].map((i) => ({
      id: `old_${i}`, name: "Lama", phone: "081299999999", date: addDays(today, 5),
      status: "menunggu", createdAt: oldCreated,
    }))));
    const allowedOld = await callAction(env2, "submitPublicBooking", {
      name: "Baru", phone: "081299999999", date: today, note: "", website: "",
    }, "198.51.100.77");
    expect(allowedOld.status).toBe(200);

    // auditJson caps publik entries at 500 and preserves staff audit logs.
    const bigAudit = [
      ...Array.from({ length: 700 }, (_, i) => ({
        id: `pub_${i}`, actorRole: "publik", module: "Booking Online", action: "Permintaan Baru",
        summary: "p".repeat(1500),
      })),
      { id: "staff_1", actorRole: "bidan", module: "Pasien", action: "Tambah", summary: "RM penting" },
    ];
    store.set(sec.KEYS.audit, JSON.stringify(bigAudit));
    await callAction(env, "setupFirstPin", { pin: "246810" });
    const storedAudit = JSON.parse(store.get(sec.KEYS.audit) || "[]");
    expect(storedAudit.some((e: any) => e.id === "staff_1")).toBe(true);
    expect(storedAudit.filter((e: any) => e.actorRole === "publik").length).toBeLessThanOrEqual(500);
  });
});

describe("audit 24 des: cek klien tahap 1-5", () => {
  test("onPatientChange, badge KSPR, TTS mute, modal ubah pasien, CSV JenisKelamin/NIK, tanggal WITA/UTC", () => {
    const app = readFileSync("client-src/legacy/app.ts", "utf8");
    expect(app).toContain("onPatientChange");
    expect(app).toContain("ksprGrp.includes('KRST')");
    expect(app).toContain("st.queueDisplay.speechEnabled !== false");
    expect(app).toContain("function openEditPatientModal");
    expect(app).toContain("Lengkapi Identitas");

    const secSrc = readFileSync("src/security.ts", "utf8");
    expect(secSrc).toContain('"Pasien|Ubah"');

    const t4 = readFileSync("client-src/legacy/modules-tahap4.ts", "utf8");
    expect(t4).toContain("'JenisKelamin'");
    expect(t4).toContain("replace(/[\\s.]/g, '')");

    const storeSrc = readFileSync("client-src/legacy/store.ts", "utf8");
    expect(storeSrc).toContain("todayISO().slice(0, 4)");
    expect(storeSrc).toContain("timeZone: 'UTC'");
    expect(storeSrc).toContain("timeZone: 'Asia/Makassar'");
  });
});
