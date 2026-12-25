"""Deploy TPMB ke Cloudflare Workers lewat chunks D1 (hemat kartu konektor).

Integritas (temuan audit 6+16):
- keep_bindings=["secret_text", "plain_text"]: PUT tidak menghapus binding yang
  sudah dipasang (secret_text mis. TURNSTILE_SECRET/kunci SATUSEHAT;
  plain_text TURNSTILE_SITE_KEY terverifikasi plain_text 23 Des 2026).
- Tiap chunk + keseluruhan worker.js di-hash SHA-256; manifest hash
  ditanam di D1 (idx=-2) dan diverifikasi ulang di sisi execute SEBELUM
  PUT. Hash salah = PUT tidak jalan.
- Satu deploy sekali jalan: kunci lokal flock + baris kunci D1 idx=-1
  (kedaluwarsa 30 menit). Chunks berawalan deploy_id unik, jadi deploy
  lain tidak bisa mencampur isinya; pembersihan hanya baris sendiri.
- Berkas basi ditolak: dist/source-hashes.json (ditulis build.mjs) harus
  cocok hash sumber saat ini, dist/worker.js tidak lebih tua dari sumber,
  dan ASSET_VERSIONS tertanam harus cocok public/assets saat ini.
  Urutan bangun yang sah: bun build.mjs && python3 embed.py && bun build.mjs
- Preview mati sebelum PUT: POST subdomain previews_enabled=false di
  panggilan pertama (sebelum chunks), metadata PUT membawa
  preview_urls=false, dan POST subdomain diulang sesudah PUT.
- Observability dipertahankan: Logs+Issues aktif, Traces mati.

Uji kering tanpa API Cloudflare: python3 deploy.py --dry-run
"""
import argparse
import base64
import contextlib
import fcntl
import gzip
import hashlib
import json
import os
import pathlib
import re
import subprocess
import sys
import time
import uuid

ROOT = pathlib.Path(__file__).resolve().parent
ACCOUNT_ID = os.environ.get("CLOUDFLARE_ACCOUNT_ID", "")
DB_ID = os.environ.get("TPMB_D1_DATABASE_ID", "")
SCRIPT = os.environ.get("TPMB_WORKER_NAME", "tpmb-bidan")
CHUNK_SIZE = 124000
LOCK_TTL_SECONDS = 1800


def validate_config(db_id=None, script=None, allow_empty_db=False):
    """Tolak DB_ID/SCRIPT tak sah sebelum disisipkan ke kode JS."""
    db_id = DB_ID if db_id is None else db_id
    script = SCRIPT if script is None else script
    if not (allow_empty_db and db_id == ""):
        try:
            uuid.UUID(str(db_id))
        except (ValueError, AttributeError, TypeError):
            raise SystemExit("DITOLAK: DB_ID bukan UUID yang sah (set TPMB_D1_DATABASE_ID)")
    if not re.fullmatch(r"[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?", str(script)):
        raise SystemExit("DITOLAK: SCRIPT bukan nama Worker yang sah")


def sha256_hex(data):
    if isinstance(data, str):
        data = data.encode()
    return hashlib.sha256(data).hexdigest()


def source_files(root):
    files = []
    for pattern in ("src/*.ts", "client-src/**/*"):
        files += [p for p in sorted(root.glob(pattern)) if p.is_file()]
    for name in ("public/index.html", "build.mjs", "embed.py",
                 "package.json", "bun.lock"):
        p = root / name
        if p.is_file():
            files.append(p)
    return files


def check_fresh(root):
    """Tolak deploy bila dist bukan hasil bangun sumber saat ini."""
    root = pathlib.Path(root)
    worker = root / "dist" / "worker.js"
    manifest_path = root / "dist" / "source-hashes.json"
    if not worker.is_file():
        raise SystemExit("DITOLAK: dist/worker.js tidak ada — bangun dulu: "
                         "bun build.mjs && python3 embed.py && bun build.mjs")
    if not manifest_path.is_file():
        raise SystemExit("DITOLAK: dist/source-hashes.json tidak ada (build lama) — "
                         "bangun ulang: bun build.mjs && python3 embed.py && bun build.mjs")
    recorded = json.loads(manifest_path.read_text())
    current = {str(p.relative_to(root)): sha256_hex(p.read_bytes())
               for p in source_files(root)}
    if recorded != current:
        changed = sorted(k for k in set(recorded) | set(current)
                         if recorded.get(k) != current.get(k))
        raise SystemExit("DITOLAK: build basi, sumber berubah sesudah build: "
                         + ", ".join(changed)
                         + " — bangun ulang: bun build.mjs && python3 embed.py && bun build.mjs")
    newest_source = max(p.stat().st_mtime for p in source_files(root))
    if worker.stat().st_mtime < newest_source:
        raise SystemExit("DITOLAK: dist/worker.js lebih tua dari sumber — bangun ulang: "
                         "bun build.mjs && python3 embed.py && bun build.mjs")
    # Aset tertanam harus dari public/assets saat ini (embed.py terakhir
    # jalan sesudah build client, sebelum build worker).
    embedded = root / "src" / "assets-embedded.ts"
    if embedded.is_file():
        m = re.search(r"ASSET_VERSIONS[^=]*=\s*(\{[^}]*\})", embedded.read_text())
        versions = json.loads(m.group(1)) if m else {}
        for key, ver in versions.items():
            asset = root / "public" / key.lstrip("/")
            if not asset.is_file() or sha256_hex(asset.read_bytes())[:8] != ver:
                raise SystemExit(f"DITOLAK: aset tertanam basi untuk {key} — jalankan "
                                 "bun build.mjs && python3 embed.py && bun build.mjs")
    return worker


def make_manifest(data, deploy_id):
    b64 = base64.b64encode(gzip.compress(data, 9, mtime=0)).decode()
    chunks = [b64[i:i + CHUNK_SIZE] for i in range(0, len(b64), CHUNK_SIZE)]
    return {
        "deploy_id": deploy_id,
        "chunks": chunks,
        "chunk_hashes": [sha256_hex(c) for c in chunks],
        "b64_hash": sha256_hex(b64),
        "worker_hash": sha256_hex(data),
        "worker_bytes": len(data),
    }


def verify_rows(rows, manifest):
    """Cermin lokal verifikasi execute: rows = data chunks dari D1."""
    prefix = manifest["deploy_id"] + ":"
    chunks = []
    for row in rows:
        if not row.startswith(prefix):
            raise ValueError("chunk deploy lain tercampur")
        chunks.append(row[len(prefix):])
    if len(chunks) != len(manifest["chunk_hashes"]):
        raise ValueError("jumlah chunk tidak cocok")
    for chunk, expected in zip(chunks, manifest["chunk_hashes"]):
        if sha256_hex(chunk) != expected:
            raise ValueError("hash chunk tidak cocok")
    b64 = "".join(chunks)
    if sha256_hex(b64) != manifest["b64_hash"]:
        raise ValueError("hash keseluruhan b64 tidak cocok")
    data = gzip.decompress(base64.b64decode(b64))
    if sha256_hex(data) != manifest["worker_hash"]:
        raise ValueError("hash worker.js tidak cocok")
    return data


def metadata():
    return {
        "main_module": "worker.js",
        "compatibility_date": "2026-12-20",
        # Temuan 6+4: pertahankan secret_text + plain_text terpasang
        # (TURNSTILE_SITE_KEY plain_text, TURNSTILE_SECRET secret_text).
        "keep_bindings": ["secret_text", "plain_text"],
        # Temuan 16: preview mati sejak PUT pertama (gerbang API-nya
        # previews_enabled di POST subdomain, dijalankan sebelum PUT).
        "preview_urls": False,
        "observability": {
            "enabled": True,
            "redact_query_string": True,
            "logs": {"enabled": True, "head_sampling_rate": 1,
                     "invocation_logs": True},
            "issues": {"enabled": True},
            "traces": {"enabled": False},
        },
        "bindings": [{"type": "d1", "name": "DB", "id": DB_ID}],
    }


@contextlib.contextmanager
def local_lock(root):
    """Satu deploy.py sekali jalan di mesin ini; yang kedua ditolak."""
    handle = open(pathlib.Path(root) / ".deploy.lock", "a+")
    try:
        try:
            fcntl.flock(handle, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            raise SystemExit("DITOLAK: deploy lain sedang jalan (kunci lokal)")
        yield
    finally:
        handle.close()


def run_execute(code, label, expect_marker):
    r = subprocess.run(
        [os.environ.get("CLOUDFLARE_EXECUTE_CLI", "cloudflare"), "execute", "--arguments-json",
         json.dumps({"account_id": ACCOUNT_ID, "code": code})],
        capture_output=True, text=True, timeout=600)
    print(label, "rc", r.returncode, r.stdout[-600:], flush=True)
    if r.returncode or "isError" in r.stdout or expect_marker not in r.stdout:
        print("STDERR", r.stderr[-500:])
        raise SystemExit(f"GAGAL di {label}: penanda {expect_marker} tidak ada")


def _db_js():
    return ("const db='/accounts/'+accountId+'/d1/database/'"
            f"+{json.dumps(DB_ID)}+'/query';")


def build_first_chunk_code(manifest, lock_data):
    """Klaim kunci D1 + preview mati + manifest + chunk 0, satu kartu."""
    deploy_id = manifest["deploy_id"]
    stored_manifest = {k: manifest[k] for k in
                       ("chunk_hashes", "b64_hash", "worker_hash", "worker_bytes")}
    return f"""async () => {{
  {_db_js()}
  const q = (sql, params) => cloudflare.request({{method:'POST',path:db,body:{{sql,params:params||[]}}}});
  const deployId = {json.dumps(deploy_id)};
  const lockData = {json.dumps(lock_data)};
  const now = Math.floor(Date.now()/1000);
  await q('CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT)');
  await q('CREATE TABLE IF NOT EXISTS deploy_chunks (idx INTEGER, data TEXT)');
  const locks = (await q('SELECT data FROM deploy_chunks WHERE idx=-1')).result[0].results;
  for (const row of locks) {{
    const exp = Number(String(row.data).split(':').pop());
    if (exp > now) return {{marker:'DEPLOY_LOCKED', lock:row.data}};
    await q('DELETE FROM deploy_chunks WHERE idx=-1 AND data=?', [row.data]);
  }}
  await q('INSERT INTO deploy_chunks (idx, data) SELECT -1, ? ' +
          'WHERE NOT EXISTS (SELECT 1 FROM deploy_chunks WHERE idx=-1)', [lockData]);
  const mine = (await q('SELECT data FROM deploy_chunks WHERE idx=-1')).result[0].results;
  if (mine.length !== 1 || mine[0].data !== lockData) {{
    await q('DELETE FROM deploy_chunks WHERE idx=-1 AND data=?', [lockData]);
    return {{marker:'DEPLOY_LOCKED', lock:mine.map(r=>r.data).join(',')}};
  }}
  // Preview mati SEBELUM PUT pertama.
  await cloudflare.request({{method:'POST',
    path:'/accounts/'+accountId+'/workers/scripts/'+{json.dumps(SCRIPT)}+'/subdomain',
    body:{{enabled:true,previews_enabled:false}}}});
  await q('INSERT INTO deploy_chunks (idx, data) VALUES (-2, ?)',
          [deployId + ':manifest:' + {json.dumps(json.dumps(stored_manifest))}]);
  await q('INSERT INTO deploy_chunks (idx, data) VALUES (0, ?)',
          [deployId + ':' + {json.dumps(manifest["chunks"][0])}]);
  return {{marker:'LOCK_OK', deployId}};
}}"""


def build_chunk_code(manifest, index):
    return f"""async () => {{
  {_db_js()}
  await cloudflare.request({{method:'POST',path:db,body:{{
    sql:'INSERT INTO deploy_chunks (idx, data) VALUES (?, ?)',
    params:[{index}, {json.dumps(manifest["deploy_id"] + ":" + manifest["chunks"][index])}]}}}});
  return {{marker:'CHUNK_OK', idx:{index}}};
}}"""


def build_final_code(manifest, lock_data):
    """Verifikasi hash semua chunk + keseluruhan, baru PUT."""
    expected = {k: manifest[k] for k in
                ("chunk_hashes", "b64_hash", "worker_hash", "worker_bytes")}
    return f"""async () => {{
  {_db_js()}
  const q = (sql, params) => cloudflare.request({{method:'POST',path:db,body:{{sql,params:params||[]}}}});
  const deployId = {json.dumps(manifest["deploy_id"])};
  const lockData = {json.dumps(lock_data)};
  const expected = {json.dumps(expected)};
  const cleanup = async () => {{
    await q('DELETE FROM deploy_chunks WHERE substr(data,1,?) = ?',
            [deployId.length + 1, deployId + ':']);
    await q('DELETE FROM deploy_chunks WHERE idx=-1 AND data=?', [lockData]);
  }};
  const sha256 = async (bytes) => {{
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    return [...new Uint8Array(digest)].map(b=>b.toString(16).padStart(2,'0')).join('');
  }};
  try {{
    const rows = (await q(
      'SELECT idx, data FROM deploy_chunks WHERE substr(data,1,?) = ? ORDER BY idx',
      [deployId.length + 1, deployId + ':'])).result[0].results;
    const manifestRow = rows.find(r => r.idx === -2);
    if (!manifestRow) throw new Error('manifest deploy tidak ada di D1');
    const stored = JSON.parse(manifestRow.data.slice(deployId.length + 10));
    if (JSON.stringify(stored) !== JSON.stringify(expected))
      throw new Error('manifest D1 tidak cocok dengan manifest lokal');
    const chunks = rows.filter(r => r.idx >= 0)
      .map(r => r.data.slice(deployId.length + 1));
    if (chunks.length !== expected.chunk_hashes.length)
      throw new Error('jumlah chunk tidak cocok: ' + chunks.length);
    for (let i = 0; i < chunks.length; i++) {{
      if (await sha256(new TextEncoder().encode(chunks[i])) !== expected.chunk_hashes[i])
        throw new Error('hash chunk ' + i + ' tidak cocok');
    }}
    const b64 = chunks.join('');
    if (await sha256(new TextEncoder().encode(b64)) !== expected.b64_hash)
      throw new Error('hash keseluruhan b64 tidak cocok');
    const bin = atob(b64);
    const gz = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) gz[i] = bin.charCodeAt(i);
    const stream = new Blob([gz]).stream().pipeThrough(new DecompressionStream('gzip'));
    const codeBytes = new Uint8Array(await new Response(stream).arrayBuffer());
    if (codeBytes.length !== expected.worker_bytes ||
        await sha256(codeBytes) !== expected.worker_hash)
      throw new Error('hash worker.js tidak cocok');
    const codeText = new TextDecoder().decode(codeBytes);
    const metadata = {json.dumps(metadata())};
    const form = new FormData();
    form.append('metadata', new Blob([JSON.stringify(metadata)],{{type:'application/json'}}));
    form.append('worker.js', new Blob([codeText],{{type:'application/javascript+module'}}),'worker.js');
    const put = await cloudflare.request({{method:'PUT',
      path:'/accounts/'+accountId+'/workers/scripts/'+{json.dumps(SCRIPT)}, body:form}});
    await cloudflare.request({{method:'POST',
      path:'/accounts/'+accountId+'/workers/scripts/'+{json.dumps(SCRIPT)}+'/subdomain',
      body:{{enabled:true,previews_enabled:false}}}});
    await cleanup();
    return {{marker:'DEPLOY_OK', chunks:chunks.length, bytes:codeText.length,
             worker_hash:expected.worker_hash, id:put.result?.id}};
  }} catch (e) {{
    await cleanup();
    return {{marker:'DEPLOY_FAIL', error:String(e && e.message || e)}};
  }}
}}"""


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dry-run", action="store_true",
                        help="cek segar + hash + metadata saja, tanpa API Cloudflare")
    parser.add_argument("--root", default=str(ROOT), help="folder proyek (uji)")
    args = parser.parse_args(argv)
    validate_config(allow_empty_db=args.dry_run)
    root = pathlib.Path(args.root)
    worker = check_fresh(root)
    data = worker.read_bytes()
    deploy_id = uuid.uuid4().hex
    manifest = make_manifest(data, deploy_id)
    lock_data = f"LOCK:{deploy_id}:{int(time.time()) + LOCK_TTL_SECONDS}"
    with local_lock(root):
        if args.dry_run:
            rows = [deploy_id + ":" + c for c in manifest["chunks"]]
            verify_rows(rows, manifest)
            print(json.dumps({
                "marker": "DEPLOY_DRY_RUN_OK",
                "deploy_id": deploy_id,
                "worker_bytes": manifest["worker_bytes"],
                "worker_hash": manifest["worker_hash"],
                "chunks": len(manifest["chunks"]),
                "chunk_hashes": manifest["chunk_hashes"],
                "metadata": metadata(),
                "first_call_preview_off_before_put":
                    "previews_enabled:false" in build_first_chunk_code(manifest, lock_data),
            }, indent=2))
            return 0
        print("worker", len(data), "chunks", len(manifest["chunks"]),
              "sha256", manifest["worker_hash"], "deploy_id", deploy_id, flush=True)
        run_execute(build_first_chunk_code(manifest, lock_data), "lock+chunk0", "LOCK_OK")
        for i in range(1, len(manifest["chunks"])):
            run_execute(build_chunk_code(manifest, i), f"chunk{i}", "CHUNK_OK")
        run_execute(build_final_code(manifest, lock_data), "deploy", "DEPLOY_OK")
    return 0


if __name__ == "__main__":
    sys.exit(main())
