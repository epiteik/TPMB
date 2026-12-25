// Contoh angka dummy di field = strip "-", nilai bawaan dikosongkan
// (perintah pemilik 23 Des 2026). Petunjuk format (08xxx HP, 16 digit NIK,
// PIN minimal 4, dosis 3x1) dan rentang rujukan lab tetap.
import { describe, expect, test } from "bun:test";
import { readFileSync, readdirSync } from "node:fs";

const root = new URL("../client-src/", import.meta.url);
const files = ["App.tsx", ...readdirSync(new URL("legacy/", root)).filter((f) => f.endsWith(".ts")).map((f) => `legacy/${f}`)];
const all = files.map((f) => readFileSync(new URL(f, root), "utf8")).join("\n");

describe("strip dummy", () => {
  test("tidak ada placeholder contoh nilai angka", () => {
    const bad = [...all.matchAll(/placeholder="([^"]*)"/g)]
      .map((m) => m[1])
      .filter((p) => /^(\d[\d.,/ ]*|Misal: \d)/.test(p) && p !== "08xxxxxxxxxx" && !p.startsWith("Misal: 3x1") && !p.startsWith("2 jari"));
    expect(bad).toEqual([]);
    expect(all).not.toContain("placeholder: 'Misal:");
  });

  test("nilai bawaan angka dummy kosong + strip", () => {
    for (const id of ["bp-amt", "b-qty", "b-price", "b-min", "inv-qty", "qa-price", "wl-dur", "rx-qty"]) {
      expect(all).toMatch(new RegExp(`id="${id}"[^>]*value="" placeholder="-"`));
    }
    expect(all).toContain('id="anc-fe" min="0" value="" placeholder="-"');
    expect(all).not.toMatch(/value="(10|30|45|5000|50000)"/);
    expect(all).not.toContain(": 50000}"); expect(all).not.toContain(": 5000}"); expect(all).not.toContain("|| 100000}");
  });

  test("kosong wajib ditolak, tidak jadi dummy/0 diam-diam", () => {
    for (const msg of ["Nominal klaim wajib diisi.", "Harga jual wajib diisi.", "Tarif wajib diisi.",
      "Harga jual default wajib diisi.", "Harga layanan wajib diisi.", "Durasi wajib diisi, minimal 5 menit."]) {
      expect(all).toContain(msg);
    }
    expect(all).not.toContain("b-min').value || 5");
    expect(all).not.toContain("wl-dur').value || 30");
  });

  test("petunjuk format & rujukan lab utuh", () => {
    expect(all).toContain('placeholder="08xxxxxxxxxx"');
    expect(all).toContain("ref: '>= 11.0 g/dL");
    expect(all).toContain('<option value="80" selected>80mm (Standar)</option>');
  });
});
