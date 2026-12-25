// Uji regresi audit 21 Des 2026 nomor 12-13 SAJA (tahap terakhir).
// Jalankan: bun test test/regression-audit-12-13.test.ts
// Kelas yang dijaga (checklist local-bug-hunt): tls-network (http
// dialihkan ke https tanpa loop di balik proxy lokal) dan
// exceptional-conditions/api-misconfig (batas kiriman 22MB berbasis
// aliran, bukan hanya header Content-Length).
// Semua data samaran, Worker asli + D1 tiruan.
import { describe, expect, test } from "bun:test";
import worker from "../src/worker";

const LIMIT = 22_000_000;

function fakeEnv() {
  const store = new Map<string, string>();
  store.set("tpmb_pribadi_state_v1", JSON.stringify({
    settings: { practiceName: "TPMB Samaran", bidanName: "Bidan Samaran" },
    queues: [], patients: [],
  }));
  store.set("tpmb_bookings", "[]");
  store.set("tpmb_audit_logs", "[]");
  store.set("tpmb_auth_pins", "{}");
  const DB = {
    prepare(sql: string) {
      return {
        _args: [] as unknown[],
        bind(...args: unknown[]) { this._args = args; return this; },
        async first() {
          const v = store.get(String(this._args[0]));
          return v === undefined ? null : { value: v };
        },
        async run() {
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
  return { env: { DB } as never, store };
}

let ipSeq = 0;
function req(url: string, init: RequestInit = {}) {
  return new Request(url, {
    ...init,
    headers: { "cf-connecting-ip": `10.9.0.${++ipSeq}`, ...(init.headers as object) },
  });
}

async function post(env: never, url: string, body: unknown, headers: Record<string, string> = {}) {
  const res = await worker.fetch(req(url, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: body as BodyInit,
    // @ts-expect-error duplex wajib untuk badan aliran di runtime ini
    duplex: "half",
  }), env);
  return { status: res.status, text: await res.text(), headers: res.headers };
}

describe("audit #12 http dialihkan ke https", () => {
  test("workers.dev dan domain sendiri: 308, path+query utuh, port 80 dibuang", async () => {
    const { env } = fakeEnv();
    for (const [from, to] of [
      ["http://tpmb-bidan.contoh.workers.dev/", "https://tpmb-bidan.contoh.workers.dev/"],
      ["http://tpmb-bidan.contoh.workers.dev/assets/app.js?v=abc123&x=1%202",
       "https://tpmb-bidan.contoh.workers.dev/assets/app.js?v=abc123&x=1%202"],
      ["http://bidan.contoh.id:80/jalur?booking=1", "https://bidan.contoh.id/jalur?booking=1"],
      ["http://bidan.contoh.id/tidak-ada?y=2", "https://bidan.contoh.id/tidak-ada?y=2"],
    ]) {
      const res = await worker.fetch(req(from), env);
      expect(res.status).toBe(308);
      expect(res.headers.get("location")).toBe(to);
    }
  });

  test("POST /actions lewat http: 308 (metode dipertahankan, bukan 301)", async () => {
    const { env } = fakeEnv();
    const r = await post(env, "http://tpmb-bidan.contoh.workers.dev/actions?z=9",
      JSON.stringify({ action: "getBootstrap", args: {} }));
    expect(r.status).toBe(308);
    expect(r.headers.get("location")).toBe(
      "https://tpmb-bidan.contoh.workers.dev/actions?z=9");
  });

  test("https normal: halaman dan aksi jalan seperti sebelumnya", async () => {
    const { env } = fakeEnv();
    const page = await worker.fetch(req("https://tpmb-bidan.contoh.workers.dev/"), env);
    expect(page.status).toBe(200);
    expect(page.headers.get("location")).toBeNull();
    const r = await post(env, "https://tpmb-bidan.contoh.workers.dev/actions",
      JSON.stringify({ action: "getBootstrap", args: {} }));
    expect(r.status).toBe(200);
    expect(r.text).toContain('"ok":true');
  });

  test("uji lokal http tidak dialihkan (anti-loop proxy lokal)", async () => {
    const { env } = fakeEnv();
    for (const url of ["http://localhost:8787/", "http://127.0.0.1:8787/", "http://[::1]:8787/"]) {
      const res = await worker.fetch(new Request(url), env);
      expect(res.status).toBe(200);
      expect(res.headers.get("location")).toBeNull();
    }
  });

  test("di balik proxy pengakhir TLS tidak loop; x-forwarded-proto palsu dari Cloudflare tetap dialihkan", async () => {
    const { env } = fakeEnv();
    // cf-visitor dipasang Cloudflare: skema asal https, jangan alihkan.
    const viaCf = await worker.fetch(req("http://bidan.contoh.id/", {
      headers: { "cf-visitor": JSON.stringify({ scheme: "https" }) },
    }), env);
    expect(viaCf.status).toBe(200);
    // Proxy lokal (tanpa cf-connecting-ip) menyatakan asal https.
    const viaLocalProxy = await worker.fetch(new Request("http://bidan.contoh.id/", {
      headers: { "x-forwarded-proto": "https" },
    }), env);
    expect(viaLocalProxy.status).toBe(200);
    // Pengunjung Cloudflare (cf-connecting-ip hadir, tanpa cf-visitor
    // https) memalsukan x-forwarded-proto: tetap dialihkan.
    const spoof = await worker.fetch(req("http://bidan.contoh.id/", {
      headers: { "x-forwarded-proto": "https" },
    }), env);
    expect(spoof.status).toBe(308);
    expect(spoof.headers.get("location")).toBe("https://bidan.contoh.id/");
  });
});

function paddedJson(totalBytes: number): string {
  const prefix = '{"action":"getBootstrap","args":{"pad":"';
  const suffix = '"}}';
  return prefix + "x".repeat(totalBytes - prefix.length - suffix.length) + suffix;
}

function paddedSaveJson(
  token: string,
  stateJson: string,
  baseVersion: number,
  baseHash: string,
  totalBytes: number,
): string {
  const prefix =
    `{"action":"saveAppState","args":{"token":${JSON.stringify(token)},` +
    `"stateJson":${JSON.stringify(stateJson)},"baseVersion":${baseVersion},` +
    `"baseHash":${JSON.stringify(baseHash)},"pad":"`;
  const suffix = '"}}';
  const padLen = totalBytes - new TextEncoder().encode(prefix + suffix).byteLength;
  if (padLen < 0) throw new Error("totalBytes too small");
  return prefix + "x".repeat(padLen) + suffix;
}

describe("audit #13 batas kiriman 22MB berbasis aliran", () => {
  test("aliran tanpa Content-Length melewati batas: 413 dan pembacaan berhenti", async () => {
    const { env } = fakeEnv();
    let enqueued = 0;
    let cancelled = false;
    const chunk = new Uint8Array(1_000_000).fill(120);
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        enqueued++;
        controller.enqueue(chunk);
      },
      cancel() { cancelled = true; },
    });
    const r = await post(env, "https://uji.local/actions", stream);
    expect(r.status).toBe(413);
    expect(r.text).toContain("Kiriman terlalu besar");
    // Berhenti segera setelah melewati batas 64KB aksi kecil.
    expect(enqueued).toBeLessThanOrEqual(2);
    expect(cancelled).toBe(true);
  });

  test("Content-Length berbohong kecil tetapi badan aliran besar: 413", async () => {
    const { env } = fakeEnv();
    const big = paddedJson(LIMIT + 1);
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        const bytes = new TextEncoder().encode(big);
        for (let i = 0; i < bytes.length; i += 1_000_000)
          controller.enqueue(bytes.subarray(i, i + 1_000_000));
        controller.close();
      },
    });
    const r = await post(env, "https://uji.local/actions", stream,
      { "content-length": "10" });
    expect(r.status).toBe(413);
  });

  test("Content-Length jujur melewati batas: 413 tanpa membaca badan", async () => {
    const { env } = fakeEnv();
    const r = await post(env, "https://uji.local/actions",
      JSON.stringify({ action: "getBootstrap", args: {} }),
      { "content-length": String(LIMIT + 1) });
    expect(r.status).toBe(413);
  });

  test("aksi kecil publik >64KB ditolak 413 dan saveAppState token palsu >64KB ditolak 400 serta aliran dibatalkan dini", async () => {
    const { env } = fakeEnv();
    const bootBig = await post(env, "https://uji.local/actions", paddedJson(70_000));
    expect(bootBig.status).toBe(413);

    let enqueued = 0;
    let cancelled = false;
    const fakeToken = "a".repeat(64);
    const head = new TextEncoder().encode(
      `{"action":"saveAppState","args":{"token":"${fakeToken}","stateJson":"{}","pad":"`,
    );
    const filler = new Uint8Array(70_000).fill(120);
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        enqueued++;
        if (enqueued === 1) {
          const first = new Uint8Array(head.byteLength + filler.byteLength);
          first.set(head, 0);
          first.set(filler, head.byteLength);
          controller.enqueue(first);
        } else {
          controller.enqueue(filler);
        }
      },
      cancel() { cancelled = true; },
    });
    const fakeRes = await post(env, "https://uji.local/actions", stream);
    expect(fakeRes.status).toBe(400);
    expect(enqueued).toBeLessThanOrEqual(2);
    expect(cancelled).toBe(true);
  });

  test("kiriman sah besar saveAppState di bawah batas dan tepat pada batas tetap jalan", async () => {
    const { env } = fakeEnv();
    const setupRes = await post(env, "https://uji.local/actions",
      JSON.stringify({ action: "setupFirstPin", args: { pin: "246810" } }));
    expect(setupRes.status).toBe(200);
    const token = JSON.parse(setupRes.text).result.token as string;
    const get1 = await post(env, "https://uji.local/actions",
      JSON.stringify({ action: "getAppState", args: { token } }));
    const base1 = JSON.parse(get1.text).result;

    const besar = await post(env, "https://uji.local/actions",
      paddedSaveJson(token, base1.stateJson, base1.version, base1.stateHash, 5_000_000));
    expect(besar.status).toBe(200);
    expect(besar.text).toContain('"ok":true');

    const get2 = await post(env, "https://uji.local/actions",
      JSON.stringify({ action: "getAppState", args: { token } }));
    const base2 = JSON.parse(get2.text).result;
    const tepat = await post(env, "https://uji.local/actions",
      paddedSaveJson(token, base2.stateJson, base2.version, base2.stateHash, LIMIT));
    expect(tepat.status).toBe(200);
    expect(tepat.text).toContain('"ok":true');

    const get3 = await post(env, "https://uji.local/actions",
      JSON.stringify({ action: "getAppState", args: { token } }));
    const base3 = JSON.parse(get3.text).result;
    const lewatSatu = await post(env, "https://uji.local/actions",
      paddedSaveJson(token, base3.stateJson, base3.version, base3.stateHash, LIMIT + 1));
    expect(lewatSatu.status).toBe(413);
  });

  test("JSON rusak dan badan kosong tetap 400 generik", async () => {
    const { env } = fakeEnv();
    for (const raw of ["{bukan json", "", "null", "[]"]) {
      const r = await post(env, "https://uji.local/actions", raw);
      expect(r.status).toBe(400);
      expect(r.text).toContain("Kiriman tidak valid");
      expect(r.text).not.toContain("SyntaxError");
    }
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('{"action":'));
        controller.enqueue(new TextEncoder().encode("rusak}"));
        controller.close();
      },
    });
    const r = await post(env, "https://uji.local/actions", stream);
    expect(r.status).toBe(400);
    expect(r.text).toContain("Kiriman tidak valid");
  });

  test("karakter multibyte terbelah antar potongan aliran tetap terbaca", async () => {
    const { env } = fakeEnv();
    const bytes = new TextEncoder().encode(
      JSON.stringify({ action: "getBootstrap", args: { note: "sehat éè" } }));
    const cut = bytes.indexOf(0xc3) + 1; // belah di tengah urutan UTF-8
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(bytes.subarray(0, cut));
        controller.enqueue(bytes.subarray(cut));
        controller.close();
      },
    });
    const r = await post(env, "https://uji.local/actions", stream);
    expect(r.status).toBe(200);
    expect(r.text).toContain('"ok":true');
  });
});
